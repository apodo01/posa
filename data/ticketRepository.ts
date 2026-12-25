import AsyncStorage from '@react-native-async-storage/async-storage';
import * as SQLite from 'expo-sqlite';
import { Ticket, isValidTicket, ticketCoversDate } from '../models/Ticket';
import { authStore } from '../services/auth/store';
import { CloudSync } from '../services/cloudSync';
import { SyncQueue } from './syncQueue';

const db = SQLite.openDatabaseSync('tickets.db');

// Event types for ticket repository
export type TicketEventType = 'create' | 'update' | 'delete' | 'load';

// Previous location of a ticket before an update (needed to know which
// date/code distributions were affected — see docs/TICKET_DATA_FLOW.md §2.5.2)
export interface TicketPreviousLocation {
  date?: string;
  dateTo?: string;
  code?: string | null;
}

export interface TicketHistoryCursor {
  timestamp: number;
  ticketId: string;
}

// Event listener type
export type TicketEventListener = (
  eventType: TicketEventType,
  ticket?: Ticket,
  previous?: TicketPreviousLocation,
) => void;

// Keep the cloud's number/price arrays consistent with the item representation.
function normalizeTicketItems(ticket: Ticket): Ticket {
  if (!ticket.items?.length) return ticket;
  return {
    ...ticket,
    numbers: ticket.items.map(item => item.number),
    prices: ticket.items.map(item => String(item.price)),
  };
}

class TicketRepository {
  private syncQueue: SyncQueue<Ticket>;
  private eventListeners: TicketEventListener[] = [];
  private isInitialized = false;
  private databaseReady: Promise<void>;
  private localWork: Promise<void> = Promise.resolve();
  private syncRun: Promise<void> | null = null;
  private queueRecovered = false;
  private syncInterval: ReturnType<typeof setInterval> | null = null;

  // Serialize local mutations, merges and acknowledgments.
  private withLocalWork<T>(work: () => Promise<T>): Promise<T> {
    const result = this.localWork.then(work);
    this.localWork = result.then(() => undefined, () => undefined);
    return result;
  }

  private requestSync(): void {
    const running = this.syncRun;
    if (running) {
      void running.then(() => this.syncWithCloud());
    } else {
      void this.syncWithCloud();
    }
  }

  constructor() {
    this.syncQueue = new SyncQueue<Ticket>('tickets_sync_queue');
    this.databaseReady = this.initializeDatabase();
  }

  private async initializeDatabase(): Promise<void> {
    try {
      await db.execAsync(`
        CREATE TABLE IF NOT EXISTS tickets (
          ticket_id TEXT PRIMARY KEY,
          date TEXT NOT NULL,
          time TEXT NOT NULL,
          user_name TEXT,
          code TEXT,
          phone TEXT,
          numbers TEXT,
          prices TEXT,
          total TEXT NOT NULL,
          timestamp INTEGER,
          qr_data TEXT,
          items TEXT,
          dirty_type TEXT NOT NULL DEFAULT 'create',
          synced INTEGER NOT NULL DEFAULT 0
        );
      `);
      // Migration for databases created before the synced column existed
      try {
        await db.execAsync(`ALTER TABLE tickets ADD COLUMN synced INTEGER NOT NULL DEFAULT 0;`);
      } catch {
        // Column already exists
      }
      // Migration for tirage (date-range) tickets
      try {
        await db.execAsync(`ALTER TABLE tickets ADD COLUMN date_to TEXT;`);
      } catch {
        // Column already exists
      }
      for (const column of ["items TEXT", "dirty_type TEXT NOT NULL DEFAULT 'create'"]) {
        try { await db.execAsync(`ALTER TABLE tickets ADD COLUMN ${column};`); } catch { /* Already present */ }
      }
      await db.execAsync(`CREATE TABLE IF NOT EXISTS ticket_deletions (
        ticket_id TEXT PRIMARY KEY, data TEXT NOT NULL, synced INTEGER NOT NULL DEFAULT 0
      );`);
      await db.execAsync(`CREATE INDEX IF NOT EXISTS idx_tickets_ticket_id ON tickets (ticket_id);`);
      await db.execAsync(`CREATE INDEX IF NOT EXISTS idx_tickets_timestamp ON tickets (timestamp);`);
      await db.execAsync(`CREATE INDEX IF NOT EXISTS idx_tickets_code ON tickets (code);`);
      await db.execAsync(`CREATE INDEX IF NOT EXISTS idx_tickets_date ON tickets (date);`);
      await db.execAsync(`CREATE INDEX IF NOT EXISTS idx_tickets_history ON tickets (timestamp DESC, ticket_id DESC);`);
      await db.execAsync(`CREATE INDEX IF NOT EXISTS idx_tickets_code_history ON tickets (code, timestamp DESC, ticket_id DESC);`);
      await db.execAsync(`CREATE INDEX IF NOT EXISTS idx_tickets_code_date ON tickets (code, date);`);
      await db.execAsync(`CREATE INDEX IF NOT EXISTS idx_tickets_date_to ON tickets (date_to);`);
      this.isInitialized = true;
      void this.initializeSync();
    } catch (error) {
      console.error('Failed to initialize database:', error);
    }
  }

  private async initializeSync(): Promise<void> {
    try {
      await this.migrateTickets();
      await this.syncWithCloud();
      if (!this.syncInterval) {
        this.syncInterval = setInterval(() => {
          void this.syncWithCloud();
        }, 5 * 60 * 1000);
      }
    } catch (error) {
      console.error('Failed to initialize ticket sync:', error);
    }
  }

  /**
   * Subscribe to ticket events
   * @param listener Function to call when events occur
   * @returns Function to unsubscribe
   */
  subscribe(listener: TicketEventListener): () => void {
    this.eventListeners.push(listener);
    return () => {
      this.eventListeners = this.eventListeners.filter(l => l !== listener);
    };
  }

  /**
   * Emit an event to all subscribers.
   * NOTE: 'update' events include `previous` ({ date, code }) so listeners can
   * tell which date/code distributions the ticket moved away from. Listeners
   * must not assume previous state is unavailable.
   * @param eventType Type of event
   * @param ticket Optional ticket related to the event
   * @param previous Optional pre-update location for 'update' events
   */
  private emitEvent(eventType: TicketEventType, ticket?: Ticket, previous?: TicketPreviousLocation): void {
    this.eventListeners.forEach(listener => {
      try {
        listener(eventType, ticket, previous);
      } catch (error) {
        console.error('Error in ticket event listener:', error);
      }
    });
  }

  /**
   * Get all tickets from SQLite
   */
  async getAllTickets(): Promise<Ticket[]> {
    await this.databaseReady;
    if (!this.isInitialized) return [];

    try {
      const session = authStore.getSession();
      if (!session.code) return [];

      const result = session.role === 'admin'
        ? await db.getAllAsync('SELECT * FROM tickets ORDER BY timestamp DESC, ticket_id DESC')
        : await db.getAllAsync(
          'SELECT * FROM tickets WHERE code = ? ORDER BY timestamp DESC, ticket_id DESC',
          [session.code],
        );
      return result.map(row => this.rowToTicket(row));
    } catch (error) {
      console.error('Failed to get tickets:', error);
      return [];
    }
  }

  /**
   * Read a bounded page for history, ordered consistently across pages.
   * Supports optional keyset cursor pagination to prevent skipped rows when
   * tickets are inserted concurrently.
   */
  async getTicketsPage(limit: number, offset: number, cursor?: TicketHistoryCursor): Promise<Ticket[]> {
    await this.databaseReady;
    if (!this.isInitialized) return [];
    const session = authStore.getSession();
    if (!session.code) return [];
    const count = Math.max(1, Math.floor(limit));
    if (cursor) {
      const rows = session.role === 'admin'
        ? await db.getAllAsync(
          'SELECT * FROM tickets WHERE (timestamp < ? OR (timestamp = ? AND ticket_id < ?)) ORDER BY timestamp DESC, ticket_id DESC LIMIT ?',
          [cursor.timestamp, cursor.timestamp, cursor.ticketId, count],
        )
        : await db.getAllAsync(
          'SELECT * FROM tickets WHERE code = ? AND (timestamp < ? OR (timestamp = ? AND ticket_id < ?)) ORDER BY timestamp DESC, ticket_id DESC LIMIT ?',
          [session.code, cursor.timestamp, cursor.timestamp, cursor.ticketId, count],
        );
      return rows.map(row => this.rowToTicket(row));
    }
    const start = Math.max(0, Math.floor(offset));
    const rows = session.role === 'admin'
      ? await db.getAllAsync('SELECT * FROM tickets ORDER BY timestamp DESC, ticket_id DESC LIMIT ? OFFSET ?', [count, start])
      : await db.getAllAsync('SELECT * FROM tickets WHERE code = ? ORDER BY timestamp DESC, ticket_id DESC LIMIT ? OFFSET ?', [session.code, count, start]);
    return rows.map(row => this.rowToTicket(row));
  }

  /**
   * Query tickets covering a specific local date (YYYY-MM-DD) for the active code.
   * Handles both YYYY-MM-DD and DD/MM/YYYY formats, multi-day tirage ranges
   * (date_to), and any non-standard legacy date strings so no ticket is dropped.
   */
  async getTicketsForDate(targetDateYMD: string, code?: string): Promise<Ticket[]> {
    await this.databaseReady;
    if (!this.isInitialized) return [];
    const session = authStore.getSession();
    const targetCode = code ?? session.code;
    if (!session.code || !targetCode) return [];
    if (session.role !== 'admin' && targetCode !== session.code) return [];

    const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(targetDateYMD);
    if (!match) return [];
    const [, year, month, day] = match;
    const dmyPadded = `${day}/${month}/${year}`;
    const dmyUnpadded = `${Number(day)}/${Number(month)}/${year}`;

    const rows = await db.getAllAsync(
      `SELECT * FROM tickets
       WHERE code = ?
         AND (
           date = ?
           OR date = ?
           OR date = ?
           OR (date_to IS NOT NULL AND date_to != '')
           OR (
             date NOT GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]'
             AND date NOT GLOB '[0-9][0-9]/[0-9][0-9]/[0-9][0-9][0-9][0-9]'
           )
         )
       ORDER BY timestamp DESC, ticket_id DESC`,
      [targetCode, targetDateYMD, dmyPadded, dmyUnpadded],
    );
    return rows
      .map(row => this.rowToTicket(row))
      .filter(ticket => ticketCoversDate(ticket, targetDateYMD));
  }

  /**
   * Search tickets by ID or user code directly in SQLite.
   */
  async searchTickets(query: string, limit = 100): Promise<Ticket[]> {
    await this.databaseReady;
    if (!this.isInitialized) return [];
    const session = authStore.getSession();
    if (!session.code) return [];
    const trimmed = query.trim();
    if (!trimmed) return this.getTicketsPage(limit, 0);
    const pattern = `%${trimmed}%`;
    const count = Math.max(1, Math.floor(limit));
    const rows = session.role === 'admin'
      ? await db.getAllAsync(
        'SELECT * FROM tickets WHERE (ticket_id LIKE ? OR code LIKE ? OR date LIKE ?) ORDER BY timestamp DESC, ticket_id DESC LIMIT ?',
        [pattern, pattern, pattern, count],
      )
      : await db.getAllAsync(
        'SELECT * FROM tickets WHERE code = ? AND (ticket_id LIKE ? OR date LIKE ?) ORDER BY timestamp DESC, ticket_id DESC LIMIT ?',
        [session.code, pattern, pattern, count],
      );
    return rows.map(row => this.rowToTicket(row));
  }

  /**
   * Get a ticket by ID
   */
  async getTicketById(ticketId: string): Promise<Ticket | null> {
    await this.databaseReady;
    if (!this.isInitialized) return null;

    try {
      const session = authStore.getSession();
      if (!session.code) return null;

      const result = session.role === 'admin'
        ? await db.getFirstAsync('SELECT * FROM tickets WHERE ticket_id = ?', [ticketId])
        : await db.getFirstAsync(
          'SELECT * FROM tickets WHERE ticket_id = ? AND code = ?',
          [ticketId, session.code],
        );
      return result ? this.rowToTicket(result) : null;
    } catch (error) {
      console.error(`Failed to get ticket with ID ${ticketId}:`, error);
      return null;
    }
  }

  /**
   * Create a new ticket
   */
  async createTicket(ticket: Ticket): Promise<Ticket> {
    const result = await this.withLocalWork(() => this.createTicketLocal(ticket));
    this.requestSync();
    return result;
  }

  private async createTicketLocal(ticket: Ticket): Promise<Ticket> {
    if (!this.isInitialized) {
      throw new Error('TicketRepository not initialized');
    }

    try {
      if (!isValidTicket(ticket)) {
        throw new Error('Invalid ticket data');
      }

      // Get current user code from auth store and add it to the ticket
      const session = authStore.getSession();
      const ticketWithUserCode = {
        ...normalizeTicketItems(ticket),
        code: session.code || ticket.code || '' // Use session code, fallback to existing code, then empty string
      };

      const deletion = await db.getFirstAsync('SELECT ticket_id FROM ticket_deletions WHERE ticket_id = ?', [ticket.ticketId]);
      if (deletion) throw new Error('Ticket deletion is still pending');

      // Check if ticket with this ID already exists
      const existingTicket = await this.getTicketById(ticket.ticketId);
      if (existingTicket) {
        throw new Error(`Ticket with ID ${ticket.ticketId} already exists`);
      }

      // Insert into SQLite
      await db.runAsync(
        `INSERT INTO tickets (ticket_id, date, date_to, time, user_name, code, phone, numbers, prices, total, timestamp, qr_data, items)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          ticketWithUserCode.ticketId,
          ticketWithUserCode.date,
          ticketWithUserCode.dateTo || null,
          ticketWithUserCode.time,
          ticketWithUserCode.userName,
          ticketWithUserCode.code || null,
          ticketWithUserCode.phone || null,
          JSON.stringify(ticketWithUserCode.numbers),
          JSON.stringify(ticketWithUserCode.prices),
          ticketWithUserCode.total,
          ticketWithUserCode.timestamp || Date.now(),
          ticketWithUserCode.qrData || null,
          ticketWithUserCode.items ? JSON.stringify(ticketWithUserCode.items) : null
        ]
      );

      // Emit create event
      this.emitEvent('create', ticketWithUserCode);

      // Always add to queue for safety
      await this.syncQueue.addToQueue('create', ticket.ticketId, ticketWithUserCode);


      return ticketWithUserCode;
    } catch (error) {
      console.error('Failed to create ticket:', error);
      throw error;
    }
  }

  /**
   * Update an existing ticket
   */
  async updateTicket(ticket: Ticket): Promise<Ticket> {
    const result = await this.withLocalWork(() => this.updateTicketLocal(ticket));
    this.requestSync();
    return result;
  }

  private async updateTicketLocal(ticket: Ticket): Promise<Ticket> {
    if (!this.isInitialized) {
      throw new Error('TicketRepository not initialized');
    }

    try {
      if (!isValidTicket(ticket)) {
        throw new Error('Invalid ticket data');
      }

      // Check if ticket exists
      const existingTicket = await this.getTicketById(ticket.ticketId);
      if (!existingTicket) {
        throw new Error(`Ticket with ID ${ticket.ticketId} not found`);
      }

      // Ensure the ticket has the correct user code (preserve from existing or use session)
      const session = authStore.getSession();
      const ticketWithUserCode = {
        ...normalizeTicketItems(ticket),
        code: ticket.code || existingTicket.code || session.code || '' // Preserve existing code, fallback to session
      };

      // Update in SQLite (synced = 0 marks it dirty until the cloud push succeeds)
      await db.runAsync(
        `UPDATE tickets SET
         date = ?, date_to = ?, time = ?, user_name = ?, code = ?, phone = ?, numbers = ?, prices = ?, total = ?, timestamp = ?, qr_data = ?, items = ?, dirty_type = CASE WHEN synced = 0 AND dirty_type = 'create' THEN 'create' ELSE 'update' END, synced = 0
         WHERE ticket_id = ?`,
        [
          ticketWithUserCode.date,
          ticketWithUserCode.dateTo || null,
          ticketWithUserCode.time,
          ticketWithUserCode.userName,
          ticketWithUserCode.code || null,
          ticketWithUserCode.phone || null,
          JSON.stringify(ticketWithUserCode.numbers),
          JSON.stringify(ticketWithUserCode.prices),
          ticketWithUserCode.total,
          ticketWithUserCode.timestamp || Date.now(),
          ticketWithUserCode.qrData || null,
          ticketWithUserCode.items ? JSON.stringify(ticketWithUserCode.items) : null,
          ticketWithUserCode.ticketId
        ]
      );

      // Emit update event with the ticket's previous location so listeners
      // know which date/code distributions were affected (spec §2.5.2)
      this.emitEvent('update', ticketWithUserCode, {
        date: existingTicket.date,
        ...(existingTicket.dateTo ? { dateTo: existingTicket.dateTo } : {}),
        code: existingTicket.code ?? null,
      });

      // Always add to queue for safety
      await this.syncQueue.addToQueue('update', ticket.ticketId, ticketWithUserCode);


      return ticketWithUserCode;
    } catch (error) {
      console.error('Failed to update ticket:', error);
      throw error;
    }
  }

  /**
   * Delete a ticket
   */
  async deleteTicket(ticketId: string): Promise<void> {
    await this.withLocalWork(() => this.deleteTicketLocal(ticketId));
    this.requestSync();
  }

  private async deleteTicketLocal(ticketId: string): Promise<void> {
    if (!this.isInitialized) {
      throw new Error('TicketRepository not initialized');
    }

    try {
      // Check if ticket exists
      const existingTicket = await this.getTicketById(ticketId);
      if (!existingTicket) {
        throw new Error(`Ticket with ID ${ticketId} not found`);
      }

      // Delete from SQLite
      await db.withTransactionAsync(async () => {
        await db.runAsync('INSERT OR REPLACE INTO ticket_deletions (ticket_id, data) VALUES (?, ?)',
          [ticketId, JSON.stringify(existingTicket)]);
        await db.runAsync('DELETE FROM tickets WHERE ticket_id = ?', [ticketId]);
      });

      // Emit delete event
      this.emitEvent('delete', existingTicket);

      // Always add to queue for safety
      await this.syncQueue.addToQueue('delete', ticketId, existingTicket);

    } catch (error) {
      console.error('Failed to delete ticket:', error);
      throw error;
    }
  }

  /**
   * Mark a ticket as acknowledged by the cloud
   */
  private async markTicketSynced(ticketId: string): Promise<void> {
    await db.runAsync('UPDATE tickets SET synced = 1 WHERE ticket_id = ?', [ticketId]);
  }

  async syncWithCloud(): Promise<void> {
    if (this.syncRun) return this.syncRun;
    const run = this.performSync();
    this.syncRun = run;
    try { await run; } finally {
      if (this.syncRun === run) this.syncRun = null;
    }
  }

  private async performSync(): Promise<void> {
    try {
      await this.syncQueue.waitUntilLoaded();
      const session = authStore.getSession();
      if (!session.code) return;

      await this.withLocalWork(async () => {
        if (!this.queueRecovered) {
          // A previous run may have committed its acknowledgment before the
          // debounced queue snapshot reached storage.
          for (const op of this.syncQueue.getQueue()) {
            const deletion = await db.getFirstAsync<{ synced: number }>(
              'SELECT synced FROM ticket_deletions WHERE ticket_id = ?', [op.id]);
            const ticket = await db.getFirstAsync<{ synced: number }>(
              'SELECT synced FROM tickets WHERE ticket_id = ?', [op.id]);
            if (deletion?.synced === 1 || (!deletion && ticket?.synced === 1)) {
              await this.syncQueue.removeIfCurrent(op);
            }
          }
          this.queueRecovered = true;
        }
        const dirtyRows = await db.getAllAsync<any>('SELECT * FROM tickets WHERE synced = 0');
        const deletions = await db.getAllAsync<any>('SELECT * FROM ticket_deletions WHERE synced = 0');
        const queueByTicketId = new Map<string, { id: string; type: string; data?: Ticket }[]>();
        for (const op of this.syncQueue.getQueueSnapshot()) {
          let list = queueByTicketId.get(op.id);
          if (!list) {
            list = [];
            queueByTicketId.set(op.id, list);
          }
          list.push(op);
        }
        for (const row of deletions) {
          const existingOps = queueByTicketId.get(row.ticket_id);
          if (!existingOps?.some(op => op.type === 'delete')) {
            const parsed = JSON.parse(row.data) as Ticket;
            await this.syncQueue.addToQueue('delete', row.ticket_id, parsed);
            const list = existingOps ?? [];
            list.push({ id: row.ticket_id, type: 'delete', data: parsed });
            queueByTicketId.set(row.ticket_id, list);
          }
        }
        const fingerprint = (t: Ticket) => JSON.stringify([
          t.date, t.dateTo || null, t.time, t.userName, t.code || null, t.phone || null,
          t.numbers, t.prices, t.items || null, t.total, t.qrData || null,
        ]);
        for (const row of dirtyRows) {
          const ticket = this.rowToTicket(row);
          const pending = queueByTicketId.get(row.ticket_id) ?? [];
          const last = pending[pending.length - 1];
          if (!last || (last.type !== 'delete' && last.data && fingerprint(last.data) !== fingerprint(ticket))) {
            const type = pending.some(op => op.type === 'create') ? 'update'
              : row.dirty_type === 'update' ? 'update' : 'create';
            await this.syncQueue.addToQueue(type, row.ticket_id, ticket);
          }
        }
      });
      if (!(await CloudSync.isOnline())) return;

      const opsById = new Map<string, ReturnType<typeof this.syncQueue.getQueue>>();
      for (const op of this.syncQueue.getQueueSnapshot()) {
        let list = opsById.get(op.id);
        if (!list) {
          list = [];
          opsById.set(op.id, list);
        }
        list.push(op);
      }
      const ids = Array.from(opsById.keys());
      let nextIndex = 0;
      const worker = async () => {
        while (nextIndex < ids.length) {
          const id = ids[nextIndex++];
          for (const op of opsById.get(id) ?? []) {
            if (!this.syncQueue.isCurrent(op)) continue;
            if (session.role !== 'admin' && op.data?.code !== session.code) continue;
            try {
              if (op.type === 'create') await CloudSync.createTicketInCloud(op.data as Ticket);
              else if (op.type === 'update') await CloudSync.updateTicketInCloud(op.data as Ticket);
              else await CloudSync.deleteTicketInCloud(id);

              await this.withLocalWork(async () => {
                if (!(await this.syncQueue.removeIfCurrent(op))) return;
                const hasPending = this.syncQueue.getQueueSnapshot().some(item => item.id === id);
                if (op.type === 'create' && hasPending) {
                  await db.runAsync("UPDATE tickets SET dirty_type = 'update' WHERE ticket_id = ?", [id]);
                }
                if (!hasPending) {
                  if (op.type === 'delete') {
                    // Keep the marker so a cloud fetch started before deletion
                    // cannot restore an older copy after the acknowledgment.
                    await db.runAsync('UPDATE ticket_deletions SET synced = 1 WHERE ticket_id = ?', [id]);
                  } else {
                    await this.markTicketSynced(id);
                  }
                }
              });
            } catch (error) {
              console.error(`Failed to sync ${op.type} for ${id}:`, error);
              // Preserve ordering for this ticket until the next attempt.
              break;
            }
          }
        }
      };
      await Promise.all(Array.from({ length: Math.min(3, ids.length) }, () => worker()));
      await this.syncQueue.flushQueue();
      await this.updateSyncStatus(this.syncQueue.getQueue().length === 0);
    } catch (error) {
      console.error('Failed to sync with cloud:', error);
    }
  }

  /**
   * Update sync status
   */
  private async updateSyncStatus(isSynced: boolean): Promise<void> {
    try {
      const status = {
        isSynced,
        pendingOperations: this.syncQueue.getQueue().length,
        lastSyncAttempt: Date.now(),
      };
      // Removed AsyncStorage usage, implement SQLite based sync status storage if needed
      // For now, just log sync status update
      console.log('Sync status updated:', status);
    } catch (error) {
      console.error('Failed to update sync status:', error);
    }
  }

  /**
   * Get sync status
   */
  async getSyncStatus(): Promise<{
    isSynced: boolean;
    pendingOperations: number;
    lastSyncAttempt: number;
  }> {
    try {
      // Removed AsyncStorage usage, implement SQLite based sync status retrieval if needed
      // For now, return sync status from queue
      return {
        isSynced: this.syncQueue.getQueue().length === 0,
        pendingOperations: this.syncQueue.getQueue().length,
        lastSyncAttempt: 0,
      };
    } catch (error) {
      console.error('Failed to get sync status:', error);
      return {
        isSynced: false,
        pendingOperations: 0,
        lastSyncAttempt: 0,
      };
    }
  }

  /**
   * Fetches all tickets from the cloud and merges them with local data.
   * This is useful for initial setup or restoring data on a new device.
   */
  async syncAllTicketsFromCloud(): Promise<void> {
    if (!this.isInitialized) return;

    try {
      if (!(await CloudSync.isOnline())) {
        console.log('Cannot sync all tickets, device is offline.');
        return;
      }

      console.log('Starting full sync from cloud...');
      const cloudTickets = await CloudSync.getAllTicketsFromCloud();
      // Defensive: if cloud returns zero, do NOT clobber local storage
      if (!Array.isArray(cloudTickets) || cloudTickets.length === 0) {
        console.log('[CloudSync] Cloud returned 0 tickets; preserving local tickets.');
        this.emitEvent('load');
        return;
      }

      const session = authStore.getSession();
      const isAdmin = session.role === 'admin';

      let filteredCloudTickets = cloudTickets;
      if (isAdmin) {
        // Admins see all tickets in cloud but do NOT sync all to local storage
        // So we keep local tickets as is, do not overwrite local storage with all cloud tickets
        console.log('[CloudSync] Admin user detected - skipping full ticket sync to local storage.');
        this.emitEvent('load');
        return;
      } else {
        // For normal users, sync only their own tickets
        filteredCloudTickets = cloudTickets.filter(t => t.code === session.code);
      }

      // Insert or replace cloud tickets in SQLite (single transaction, synced = 1)
      const stored = await this.upsertTicketsFromCloud(filteredCloudTickets);

      console.log(`Full sync complete. Synced ${stored} tickets from cloud`);
    } catch (error) {
      console.error('Failed to perform full sync from cloud:', error);
    }
  }

  /**
   * Convert database row to Ticket object
   */
  private rowToTicket(row: any): Ticket {
    return {
      ticketId: row.ticket_id,
      date: row.date,
      dateTo: row.date_to || undefined,
      time: row.time,
      userName: row.user_name || '',
      code: row.code || undefined,
      phone: row.phone || undefined,
      numbers: JSON.parse(row.numbers || '[]'),
      prices: JSON.parse(row.prices || '[]'),
      total: row.total,
      timestamp: row.timestamp,
      qrData: row.qr_data || undefined,
      items: row.items ? JSON.parse(row.items) : undefined,
    };
  }

  /**
   * Add cloud tickets to local storage only if they don't already exist
   * (single SQLite transaction, marked synced = 1, single 'load' event).
   */
  async addTicketsIfNotExist(tickets: Ticket[]): Promise<number> {
    return this.withLocalWork(async () => {
      await this.databaseReady;
      if (!this.isInitialized) {
        throw new Error('TicketRepository not initialized');
      }
      if (tickets.length === 0) return 0;

      const existingRows = await db.getAllAsync<{ ticket_id: string }>('SELECT ticket_id FROM tickets');
      const existingIds = new Set(existingRows.map(row => row.ticket_id));
      const deletedRows = await db.getAllAsync<{ ticket_id: string }>('SELECT ticket_id FROM ticket_deletions');
      for (const row of deletedRows) existingIds.add(row.ticket_id);

      let added = 0;
      await db.withTransactionAsync(async () => {
        for (const source of tickets) {
          if (!source?.ticketId || existingIds.has(source.ticketId)) continue;
          const ticket = normalizeTicketItems(source);
          await db.runAsync(
            `INSERT INTO tickets
             (ticket_id, date, date_to, time, user_name, code, phone, numbers, prices, total, timestamp, qr_data, items, synced)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1)`,
            [
              ticket.ticketId,
              ticket.date || '',
              ticket.dateTo || null,
              ticket.time || '',
              ticket.userName || '',
              ticket.code || null,
              ticket.phone || null,
              JSON.stringify(ticket.numbers || []),
              JSON.stringify(ticket.prices || []),
              ticket.total || '0.00',
              ticket.timestamp || Date.now(),
              ticket.qrData || null,
              ticket.items ? JSON.stringify(ticket.items) : null,
            ],
          );
          existingIds.add(ticket.ticketId);
          added++;
        }
      });

      if (added > 0) this.emitEvent('load');
      return added;
    });
  }

  /**
   * Bulk-upsert tickets that originated from the cloud.
   * - Single SQLite transaction, one 'load' event at the end.
   * - Marked synced = 1 so the sync loop never pushes them back.
   * - Local tickets with synced = 0 (unsynced edits) are preserved —
   *   the cloud copy must not clobber a pending local change.
   */
  async upsertTicketsFromCloud(tickets: Ticket[]): Promise<number> {
    return this.withLocalWork(() => this.upsertTicketsFromCloudLocal(tickets));
  }

  private async upsertTicketsFromCloudLocal(tickets: Ticket[]): Promise<number> {
    if (!this.isInitialized) {
      throw new Error('TicketRepository not initialized');
    }
    if (tickets.length === 0) return 0;

    try {
      const dirtyRows = await db.getAllAsync('SELECT ticket_id FROM tickets WHERE synced = 0');
      const dirtyIds = new Set(dirtyRows.map((row: any) => row.ticket_id as string));
      const deletedRows = await db.getAllAsync<any>('SELECT ticket_id FROM ticket_deletions');
      for (const row of deletedRows) dirtyIds.add(row.ticket_id);

      let stored = 0;
      await db.withTransactionAsync(async () => {
        for (const source of tickets) {
          const ticket = normalizeTicketItems(source);
          if (dirtyIds.has(ticket.ticketId)) continue;
          await db.runAsync(
            `INSERT OR REPLACE INTO tickets
             (ticket_id, date, date_to, time, user_name, code, phone, numbers, prices, total, timestamp, qr_data, items, synced)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1)`,
            [
              ticket.ticketId,
              ticket.date || '',
              ticket.dateTo || null,
              ticket.time || '',
              ticket.userName || '',
              ticket.code || null,
              ticket.phone || null,
              JSON.stringify(ticket.numbers || []),
              JSON.stringify(ticket.prices || []),
              ticket.total || '0.00',
              ticket.timestamp || Date.now(),
              ticket.qrData || null,
              ticket.items ? JSON.stringify(ticket.items) : null,
            ]
          );
          stored++;
        }
      });

      this.emitEvent('load');
      return stored;
    } catch (error) {
      console.error('Failed to upsert cloud tickets:', error);
      throw error;
    }
  }

  /**
   * Fetch tickets from Supabase by code and current day, then store them locally
   */
  async fetchAndStoreTicketsByCode(
    code: string,
    date: Date,
  ): Promise<{ fetched: number; stored: number }> {
    if (!this.isInitialized) {
      throw new Error('TicketRepository not initialized');
    }

    try {
      const session = authStore.getSession();
      if (!session.code || (session.code !== '001' && code !== session.code)) {
        throw new Error('Not authorized to fetch tickets for another user');
      }

      console.log(
        `[TicketRepository] Fetching tickets for code ${code} on ${date.toLocaleDateString()} from Supabase...`,
      );

      // Import CloudSync here to avoid circular dependencies
      const { CloudSync } = await import('../services/cloudSync');

      // Fetch tickets from Supabase
      const fetchedTickets = await CloudSync.getTicketsByCodeAndDate(code, date);

      if (fetchedTickets.length === 0) {
        console.log(`[TicketRepository] No tickets found for code ${code} on the selected date`);
        return { fetched: 0, stored: 0 };
      }

      const stored = await this.upsertTicketsFromCloud(fetchedTickets);
      console.log(`[TicketRepository] Fetched ${fetchedTickets.length} tickets, stored ${stored} locally`);
      return { fetched: fetchedTickets.length, stored };
    } catch (error) {
      console.error(`[TicketRepository] Error fetching and storing tickets for code ${code}:`, error);
      throw error;
    }
  }

  /**
   * One-time migration from AsyncStorage to SQLite
   */
  async migrateTickets(): Promise<{ migrated: number; total: number }> {
    try {
      // Check if migration already done
      const migrationKey = 'tickets_migration_done';
      const migrationDone = await AsyncStorage.getItem(migrationKey);
      if (migrationDone) return { migrated: 0, total: 0 };

      const raw = await AsyncStorage.getItem('tickets');
      if (!raw) {
        await AsyncStorage.setItem(migrationKey, 'true');
        return { migrated: 0, total: 0 };
      }

      let list: any[] = [];
      try { list = JSON.parse(raw); } catch { list = []; }
      if (!Array.isArray(list)) {
        await AsyncStorage.setItem(migrationKey, 'true');
        return { migrated: 0, total: 0 };
      }

      // Helper to get local date string YYYY-MM-DD from a Date object
      const getLocalDateString = (date: Date): string => {
        const year = date.getFullYear();
        const month = (date.getMonth() + 1).toString().padStart(2, '0');
        const day = date.getDate().toString().padStart(2, '0');
        return `${year}-${month}-${day}`;
      };

      let migrated = 0;
      for (const t of list) {
        if (t && typeof t === 'object' && typeof t.ticketId === 'string') {
          try {
            const ticket = normalizeTicketItems(t as Ticket);
            await db.runAsync(
              `INSERT OR REPLACE INTO tickets (ticket_id, date, date_to, time, user_name, code, phone, numbers, prices, total, timestamp, qr_data, items)
               VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
              [
                t.ticketId,
                t.date || getLocalDateString(new Date()),
                t.dateTo || null,
                t.time || new Date().toLocaleTimeString(),
                t.userName || '',
                t.code || null,
                t.phone || null,
                JSON.stringify(ticket.numbers || []),
                JSON.stringify(ticket.prices || []),
                t.total || '0.00',
                t.timestamp || Date.now(),
                t.qrData || null,
                ticket.items ? JSON.stringify(ticket.items) : null
              ]
            );
            migrated++;
          } catch (error) {
            console.error('Failed to migrate ticket:', t.ticketId, error);
          }
        }
      }

      await AsyncStorage.setItem(migrationKey, 'true');
      this.emitEvent('load');
      return { migrated, total: migrated };
    } catch (e) {
      console.error('Failed to migrate tickets:', e);
      return { migrated: 0, total: 0 };
    }
  }
}

// Create a singleton instance
export const ticketRepository = new TicketRepository();