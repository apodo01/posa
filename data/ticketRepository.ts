import AsyncStorage from '@react-native-async-storage/async-storage';
import * as SQLite from 'expo-sqlite';
import { Ticket, isValidTicket } from '../models/Ticket';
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
  code?: string | null;
}

// Event listener type
export type TicketEventListener = (
  eventType: TicketEventType,
  ticket?: Ticket,
  previous?: TicketPreviousLocation,
) => void;

class TicketRepository {
  private syncQueue: SyncQueue<Ticket>;
  private eventListeners: TicketEventListener[] = [];
  private isInitialized = false;

  constructor() {
    this.syncQueue = new SyncQueue<Ticket>('tickets_sync_queue');
    this.initializeDatabase();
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
      await db.execAsync(`CREATE INDEX IF NOT EXISTS idx_tickets_ticket_id ON tickets (ticket_id);`);
      await db.execAsync(`CREATE INDEX IF NOT EXISTS idx_tickets_timestamp ON tickets (timestamp);`);
      await db.execAsync(`CREATE INDEX IF NOT EXISTS idx_tickets_code ON tickets (code);`);
      await db.execAsync(`CREATE INDEX IF NOT EXISTS idx_tickets_date ON tickets (date);`);
      this.isInitialized = true;
      await this.initializeSync();
    } catch (error) {
      console.error('Failed to initialize database:', error);
    }
  }

  private async initializeSync(): Promise<void> {
    try {
      await this.migrateTickets();
      await this.syncWithCloud();
      setInterval(() => {
        this.syncWithCloud();
      }, 5 * 60 * 1000);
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
    if (!this.isInitialized) return [];

    try {
      const session = authStore.getSession();
      if (!session.code) return [];

      const result = session.role === 'admin'
        ? await db.getAllAsync('SELECT * FROM tickets ORDER BY timestamp DESC')
        : await db.getAllAsync(
          'SELECT * FROM tickets WHERE code = ? ORDER BY timestamp DESC',
          [session.code],
        );
      return result.map(row => this.rowToTicket(row));
    } catch (error) {
      console.error('Failed to get tickets:', error);
      return [];
    }
  }

  /**
   * Get a ticket by ID
   */
  async getTicketById(ticketId: string): Promise<Ticket | null> {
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
        ...ticket,
        code: session.code || ticket.code || '' // Use session code, fallback to existing code, then empty string
      };

      // Check if ticket with this ID already exists
      const existingTicket = await this.getTicketById(ticket.ticketId);
      if (existingTicket) {
        throw new Error(`Ticket with ID ${ticket.ticketId} already exists`);
      }

      // Insert into SQLite
      await db.runAsync(
        `INSERT INTO tickets (ticket_id, date, date_to, time, user_name, code, phone, numbers, prices, total, timestamp, qr_data)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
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
          ticketWithUserCode.qrData || null
        ]
      );

      // Emit create event
      this.emitEvent('create', ticketWithUserCode);

      // Always add to queue for safety
      await this.syncQueue.addToQueue('create', ticket.ticketId, ticketWithUserCode);

      // Try immediate sync if online, without blocking the UI
      CloudSync.isOnline().then(async (online) => {
        if (online) {
          try {
            await CloudSync.createTicketInCloud(ticketWithUserCode);
            // If successful, remove from queue
            await this.syncQueue.removeFromQueue(ticket.ticketId, 'create');
            await this.markTicketSynced(ticket.ticketId);
          } catch (error) {
            console.error('Immediate cloud sync failed, will retry later:', error);
          }
        }
      }).catch(() => {});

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
        ...ticket,
        code: ticket.code || existingTicket.code || session.code || '' // Preserve existing code, fallback to session
      };

      // Update in SQLite (synced = 0 marks it dirty until the cloud push succeeds)
      await db.runAsync(
        `UPDATE tickets SET
         date = ?, date_to = ?, time = ?, user_name = ?, code = ?, phone = ?, numbers = ?, prices = ?, total = ?, timestamp = ?, qr_data = ?, synced = 0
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
          ticketWithUserCode.ticketId
        ]
      );

      // Emit update event with the ticket's previous location so listeners
      // know which date/code distributions were affected (spec §2.5.2)
      this.emitEvent('update', ticketWithUserCode, {
        date: existingTicket.date,
        code: existingTicket.code ?? null,
      });

      // Always add to queue for safety
      await this.syncQueue.addToQueue('update', ticket.ticketId, ticketWithUserCode);

      // Try immediate sync if online, without blocking the UI
      CloudSync.isOnline().then(async (online) => {
        if (online) {
          try {
            await CloudSync.updateTicketInCloud(ticketWithUserCode);
            // If successful, remove from queue
            await this.syncQueue.removeFromQueue(ticket.ticketId, 'update');
            await this.markTicketSynced(ticket.ticketId);
          } catch (error) {
            console.error('Immediate cloud sync failed, will retry later:', error);
          }
        }
      }).catch(() => {});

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
      await db.runAsync('DELETE FROM tickets WHERE ticket_id = ?', [ticketId]);

      // Emit delete event
      this.emitEvent('delete', existingTicket);

      // Always add to queue for safety
      await this.syncQueue.addToQueue('delete', ticketId, existingTicket);

      // Try immediate sync if online, without blocking the UI
      CloudSync.isOnline().then(async (online) => {
        if (online) {
          try {
            await CloudSync.deleteTicketInCloud(ticketId);
            // If successful, remove from queue
            await this.syncQueue.removeFromQueue(ticketId, 'delete');
          } catch (error) {
            console.error('Immediate cloud sync failed, will retry later:', error);
          }
        }
      }).catch(() => {});
    } catch (error) {
      console.error('Failed to delete ticket:', error);
      throw error;
    }
  }

  /**
   * Mark a ticket as acknowledged by the cloud
   */
  private async markTicketSynced(ticketId: string): Promise<void> {
    try {
      await db.runAsync('UPDATE tickets SET synced = 1 WHERE ticket_id = ?', [ticketId]);
    } catch (error) {
      console.error(`Failed to mark ticket ${ticketId} as synced:`, error);
    }
  }

  /**
   * Synchronize with cloud
   */
  async syncWithCloud(): Promise<void> {
    try {
      await this.syncQueue.waitUntilLoaded();

      // Check if user is logged in
      const session = authStore.getSession();
      if (!session.code) {
        console.log('User not logged in, skipping cloud sync');
        return;
      }

      // Enqueue only local tickets the cloud has never acknowledged.
      // Tickets already queued keep their pending operation; synced tickets are skipped entirely.
      const dirtyRows = await db.getAllAsync('SELECT * FROM tickets WHERE synced = 0');
      const queuedOperations = this.syncQueue.getQueue();
      for (const row of dirtyRows) {
        const ticket = this.rowToTicket(row);
        if (!queuedOperations.some(operation => operation.id === ticket.ticketId)) {
          await this.syncQueue.addToQueue('create', ticket.ticketId, ticket);
        }
      }

      // Update sync status
      await this.updateSyncStatus(false);

      // Single connectivity check per cycle instead of one per operation
      if (!(await CloudSync.isOnline())) {
        console.log('[TicketSync] Offline, leaving queue pending');
        return;
      }

      // Process queue with bounded concurrency
      const queue = this.syncQueue.getQueue();
      const MAX_CONCURRENT_SYNCS = 3;
      let nextIndex = 0;

      const worker = async () => {
        while (nextIndex < queue.length) {
          const op = queue[nextIndex++];
          if (session.role !== 'admin' && op.data?.code !== session.code) {
            console.warn(
              `[TicketSync] Leaving ${op.type} operation for ${op.id} queued until its owner signs in`,
            );
            continue;
          }

          try {
            if (!op.data && op.type !== 'delete') {
              console.error(`Operation ${op.type} for ${op.id} has no data, skipping`);
              await this.syncQueue.removeFromQueue(op.id, op.type);
              continue;
            }
            switch (op.type) {
              case 'create':
                await CloudSync.createTicketInCloud(op.data as Ticket);
                break;
              case 'update':
                await CloudSync.updateTicketInCloud(op.data as Ticket);
                break;
              case 'delete':
                await CloudSync.deleteTicketInCloud(op.id);
                break;
            }
            await this.syncQueue.removeFromQueue(op.id, op.type);
            if (op.type !== 'delete') {
              await this.markTicketSynced(op.id);
            }
          } catch (error) {
            console.error(`Failed to sync operation ${op.type} for ${op.id}:`, error);
          }
        }
      };

      await Promise.all(
        Array.from({ length: Math.min(MAX_CONCURRENT_SYNCS, queue.length) }, () => worker()),
      );
      await this.syncQueue.flushQueue();

      // Update sync status
      const isQueueEmpty = this.syncQueue.getQueue().length === 0;
      await this.updateSyncStatus(isQueueEmpty);
    } catch (error) {
      console.error('Failed to sync with cloud:', error);
      await this.updateSyncStatus(false);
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
    };
  }

  /**
   * Add tickets to local storage only if they don't already exist
   */
  async addTicketsIfNotExist(tickets: Ticket[]): Promise<number> {
    if (!this.isInitialized) {
      throw new Error('TicketRepository not initialized');
    }

    let added = 0;
    for (const ticket of tickets) {
      const existing = await this.getTicketById(ticket.ticketId);
      if (!existing) {
        await this.createTicket(ticket);
        added++;
      }
    }
    return added;
  }

  /**
   * Bulk-upsert tickets that originated from the cloud.
   * - Single SQLite transaction, one 'load' event at the end.
   * - Marked synced = 1 so the sync loop never pushes them back.
   * - Local tickets with synced = 0 (unsynced edits) are preserved —
   *   the cloud copy must not clobber a pending local change.
   */
  async upsertTicketsFromCloud(tickets: Ticket[]): Promise<number> {
    if (!this.isInitialized) {
      throw new Error('TicketRepository not initialized');
    }
    if (tickets.length === 0) return 0;

    try {
      const dirtyRows = await db.getAllAsync('SELECT ticket_id FROM tickets WHERE synced = 0');
      const dirtyIds = new Set(dirtyRows.map((row: any) => row.ticket_id as string));

      let stored = 0;
      await db.withTransactionAsync(async () => {
        for (const ticket of tickets) {
          if (dirtyIds.has(ticket.ticketId)) continue;
          await db.runAsync(
            `INSERT OR REPLACE INTO tickets
             (ticket_id, date, date_to, time, user_name, code, phone, numbers, prices, total, timestamp, qr_data, synced)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1)`,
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
            await db.runAsync(
              `INSERT OR REPLACE INTO tickets (ticket_id, date, date_to, time, user_name, code, phone, numbers, prices, total, timestamp, qr_data)
               VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
              [
                t.ticketId,
                t.date || getLocalDateString(new Date()),
                t.dateTo || null,
                t.time || new Date().toLocaleTimeString(),
                t.userName || '',
                t.code || null,
                t.phone || null,
                JSON.stringify(t.numbers || []),
                JSON.stringify(t.prices || []),
                t.total || '0.00',
                t.timestamp || Date.now(),
                t.qrData || null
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