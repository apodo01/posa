import { Ticket } from '../models/Ticket';

// ---------------------------------------------------------------------------
// Mocks: in-memory SQLite, AsyncStorage, auth session, CloudSync
// ---------------------------------------------------------------------------

interface FakeRow {
  ticket_id: string;
  date: string;
  date_to?: string | null;
  time: string;
  user_name: string | null;
  code: string | null;
  phone: string | null;
  numbers: string | null;
  prices: string | null;
  total: string | null;
  timestamp: number | null;
  qr_data: string | null;
  synced: number;
  items?: string | null;
  dirty_type?: string;
}

const mockDbRows: FakeRow[] = [];
const mockDeletions: Array<{ ticket_id: string; data: string; synced: number }> = [];

jest.mock('expo-sqlite', () => ({
  openDatabaseSync: () => ({
    execAsync: jest.fn(async () => {}),
    withTransactionAsync: jest.fn(async (task: () => Promise<void>) => task()),
    getAllAsync: jest.fn(async (sql: string, params: unknown[] = []) => {
      if (sql.includes('FROM ticket_deletions')) {
        return sql.includes('WHERE synced = 0') ? mockDeletions.filter(r => r.synced === 0) : [...mockDeletions];
      }
      if (sql.includes('SELECT ticket_id FROM tickets')) {
        return mockDbRows.map(row => ({ ticket_id: row.ticket_id }));
      }
      if (sql.includes('NOT GLOB')) {
        const code = params[0] as string;
        const iso = params[1] as string;
        const dmyPadded = params[2] as string;
        const dmyUnpadded = params[3] as string;
        const isIso = (v: string) => /^\d{4}-\d{2}-\d{2}$/.test(v);
        const isDmy = (v: string) => /^\d{2}\/\d{2}\/\d{4}$/.test(v);
        return mockDbRows
          .filter(row => row.code === code && (
            row.date === iso ||
            row.date === dmyPadded ||
            row.date === dmyUnpadded ||
            (row.date_to != null && row.date_to !== '') ||
            (!isIso(row.date) && !isDmy(row.date))
          ))
          .sort((a, b) => (b.timestamp ?? 0) - (a.timestamp ?? 0) || b.ticket_id.localeCompare(a.ticket_id));
      }
      if (sql.includes('timestamp < ?')) {
        const scoped = sql.includes('WHERE code = ?');
        const ts = Number(params[scoped ? 1 : 0]);
        const id = String(params[scoped ? 3 : 2]);
        const limit = Number(params[scoped ? 4 : 3]);
        return mockDbRows
          .filter(row => (!scoped || row.code === params[0]) && (
            (row.timestamp ?? 0) < ts || ((row.timestamp ?? 0) === ts && row.ticket_id < id)
          ))
          .sort((a, b) => (b.timestamp ?? 0) - (a.timestamp ?? 0) || b.ticket_id.localeCompare(a.ticket_id))
          .slice(0, limit);
      }
      if (sql.includes('LIKE ?')) {
        const scoped = sql.includes('WHERE code = ?');
        const pattern = String(params[scoped ? 1 : 0]).replace(/%/g, '');
        const limit = Number(params[scoped ? 3 : 3]);
        return mockDbRows
          .filter(row => (!scoped || row.code === params[0]) && (
            row.ticket_id.includes(pattern) ||
            (row.code ?? '').includes(pattern) ||
            row.date.includes(pattern)
          ))
          .sort((a, b) => (b.timestamp ?? 0) - (a.timestamp ?? 0) || b.ticket_id.localeCompare(a.ticket_id))
          .slice(0, limit);
      }
      if (sql.includes('LIMIT ? OFFSET ?')) {
        const scoped = sql.includes('WHERE code = ?');
        const rows = mockDbRows.filter(row => !scoped || row.code === params[0])
          .sort((a, b) => (b.timestamp ?? 0) - (a.timestamp ?? 0) || b.ticket_id.localeCompare(a.ticket_id));
        const limit = Number(params[scoped ? 1 : 0]);
        const offset = Number(params[scoped ? 2 : 1]);
        return rows.slice(offset, offset + limit);
      }
      if (sql.includes('WHERE synced = 0')) {
        return mockDbRows.filter(r => r.synced === 0);
      }
      if (sql.includes('WHERE code = ?')) {
        return mockDbRows
          .filter(r => r.code === params[0])
          .sort((a, b) => (b.timestamp ?? 0) - (a.timestamp ?? 0));
      }
      return [...mockDbRows].sort((a, b) => (b.timestamp ?? 0) - (a.timestamp ?? 0));
    }),
    getFirstAsync: jest.fn(async (sql: string, params: unknown[] = []) => {
      if (sql.includes('FROM ticket_deletions')) return mockDeletions.find(r => r.ticket_id === params[0]) ?? null;
      if (sql.includes('AND code = ?')) {
        return mockDbRows.find(r => r.ticket_id === params[0] && r.code === params[1]) ?? null;
      }
      return mockDbRows.find(r => r.ticket_id === params[0]) ?? null;
    }),
    runAsync: jest.fn(async (sql: string, params: unknown[] = []) => {
      if (sql.includes('INTO ticket_deletions')) {
        const idx = mockDeletions.findIndex(r => r.ticket_id === params[0]);
        const row = { ticket_id: params[0] as string, data: params[1] as string, synced: 0 };
        if (idx >= 0) mockDeletions[idx] = row; else mockDeletions.push(row);
        return { changes: 1 };
      }
      if (sql.startsWith('UPDATE ticket_deletions SET synced')) {
        const row = mockDeletions.find(r => r.ticket_id === params[0]);
        if (row) row.synced = 1;
        return { changes: 1 };
      }
      if (sql.startsWith('DELETE FROM ticket_deletions')) {
        const idx = mockDeletions.findIndex(r => r.ticket_id === params[0]);
        if (idx >= 0) mockDeletions.splice(idx, 1);
        return { changes: 1 };
      }
      if (sql.startsWith('UPDATE tickets SET dirty_type')) {
        const row = mockDbRows.find(r => r.ticket_id === params[0]);
        if (row) row.dirty_type = 'update';
        return { changes: 1 };
      }
      if (sql.startsWith('INSERT')) {
        const synced = sql.includes('synced') ? 1 : 0;
        const row: FakeRow = {
          ticket_id: params[0] as string,
          date: params[1] as string,
          date_to: params[2] as string | null,
          time: params[3] as string,
          user_name: params[4] as string | null,
          code: params[5] as string | null,
          phone: params[6] as string | null,
          numbers: params[7] as string | null,
          prices: params[8] as string | null,
          total: params[9] as string | null,
          timestamp: params[10] as number | null,
          qr_data: params[11] as string | null,
          synced,
          items: params[12] as string | null,
          dirty_type: 'create',
        };
        const idx = mockDbRows.findIndex(r => r.ticket_id === row.ticket_id);
        if (idx >= 0) mockDbRows[idx] = row; else mockDbRows.push(row);
        return { lastInsertRowId: 0, changes: 1 };
      }
      if (sql.startsWith('UPDATE tickets SET synced = 1')) {
        const row = mockDbRows.find(r => r.ticket_id === params[0]);
        if (row) row.synced = 1;
        return { lastInsertRowId: 0, changes: row ? 1 : 0 };
      }
      if (sql.startsWith('UPDATE tickets SET')) {
        const row = mockDbRows.find(r => r.ticket_id === params[12]);
        if (row) {
          row.date = params[0] as string;
          row.date_to = params[1] as string | null;
          row.time = params[2] as string;
          row.user_name = params[3] as string | null;
          row.code = params[4] as string | null;
          row.phone = params[5] as string | null;
          row.numbers = params[6] as string | null;
          row.prices = params[7] as string | null;
          row.total = params[8] as string | null;
          row.timestamp = params[9] as number | null;
          row.qr_data = params[10] as string | null;
          row.items = params[11] as string | null;
          row.dirty_type = row.synced === 0 && row.dirty_type === 'create' ? 'create' : 'update';
          row.synced = 0;
        }
        return { lastInsertRowId: 0, changes: row ? 1 : 0 };
      }
      if (sql.startsWith('DELETE FROM tickets')) {
        const idx = mockDbRows.findIndex(r => r.ticket_id === params[0]);
        if (idx >= 0) mockDbRows.splice(idx, 1);
        return { lastInsertRowId: 0, changes: idx >= 0 ? 1 : 0 };
      }
      return { lastInsertRowId: 0, changes: 0 };
    }),
  }),
}));

jest.mock('@react-native-async-storage/async-storage', () => ({
  __esModule: true,
  default: {
    getItem: jest.fn(async () => null),
    setItem: jest.fn(async () => {}),
    removeItem: jest.fn(async () => {}),
  },
}));

jest.mock('../services/auth/store', () => ({
  authStore: {
    getSession: jest.fn(() => ({
      role: 'admin',
      code: '001',
      expiresAt: null,
      locked: false,
      failCount: 0,
      adminElevated: true,
      deviceId: 'test-device',
    })),
    getTicketSyncCredentials: jest.fn(async () => ({ code: '001', pin: '12345678' })),
  },
}));

jest.mock('../services/cloudSync', () => ({
  CloudSync: {
    isOnline: jest.fn(async () => true),
    createTicketInCloud: jest.fn(async () => {}),
    updateTicketInCloud: jest.fn(async () => {}),
    deleteTicketInCloud: jest.fn(async () => {}),
    getTicketsByCodeAndDate: jest.fn(async () => []),
    getAllTicketsFromCloud: jest.fn(async () => []),
  },
}));

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

import { ticketRepository } from '../data/ticketRepository';
import { CloudSync } from '../services/cloudSync';

// The mocked CloudSync methods are jest.fn()s created inside the factory above
const mockCloud = CloudSync as unknown as {
  isOnline: jest.Mock;
  createTicketInCloud: jest.Mock;
  updateTicketInCloud: jest.Mock;
  deleteTicketInCloud: jest.Mock;
  getTicketsByCodeAndDate: jest.Mock;
  getAllTicketsFromCloud: jest.Mock;
};

const flush = async (times = 5) => {
  for (let i = 0; i < times; i++) {
    await new Promise(resolve => setImmediate(resolve));
  }
};

const makeTicket = (ticketId: string, overrides: Partial<Ticket> = {}): Ticket => ({
  ticketId,
  date: '2026-12-17',
  time: '10:00:00',
  userName: 'Test User',
  code: '001',
  numbers: ['12'],
  prices: ['5'],
  total: '5',
  timestamp: 1700000000000,
  ...overrides,
});

describe('ticketRepository sync & event semantics', () => {
  beforeAll(async () => {
    // Let the singleton finish initializeDatabase + initializeSync
    await flush(20);
  });

  beforeEach(() => {
    jest.clearAllMocks();
    mockDbRows.length = 0;
    mockDeletions.length = 0;
    mockCloud.isOnline.mockResolvedValue(true);
  });

  it('emits previous date/code on update events (spec §2.5.2)', async () => {
    const events: Array<{ type: string; previous?: { date?: string; code?: string | null } }> = [];
    const unsubscribe = ticketRepository.subscribe((type, _ticket, previous) => {
      events.push({ type, previous });
    });

    const ticket = makeTicket('t-prev-1');
    await ticketRepository.createTicket(ticket);
    await flush();

    const edited = { ...ticket, date: '2026-12-18', numbers: ['99'], prices: ['5'], total: '5' };
    await ticketRepository.updateTicket(edited);

    const updateEvent = events.find(e => e.type === 'update');
    expect(updateEvent).toBeDefined();
    expect(updateEvent!.previous).toEqual({ date: '2026-12-17', code: '001' });
    unsubscribe();
  });

  it('performs zero cloud calls on a sync cycle when all tickets are synced (spec §2.3)', async () => {
    await ticketRepository.createTicket(makeTicket('t-clean-1'));
    await flush(10); // let the immediate cloud sync mark it synced

    expect(mockCloud.createTicketInCloud).toHaveBeenCalledTimes(1);
    mockCloud.createTicketInCloud.mockClear();
    mockCloud.updateTicketInCloud.mockClear();
    mockCloud.deleteTicketInCloud.mockClear();

    await ticketRepository.syncWithCloud();

    expect(mockCloud.createTicketInCloud).not.toHaveBeenCalled();
    expect(mockCloud.updateTicketInCloud).not.toHaveBeenCalled();
    expect(mockCloud.deleteTicketInCloud).not.toHaveBeenCalled();
  });

  it('preserves unsynced local edits during cloud upsert (dirty guard)', async () => {
    const ticket = makeTicket('t-dirty-1');
    await ticketRepository.createTicket(ticket);
    await flush(10); // synced = 1

    // Make the local edit fail to reach the cloud → ticket stays synced = 0
    mockCloud.updateTicketInCloud.mockRejectedValueOnce(new Error('network down'));
    const edited = { ...ticket, numbers: ['7'], prices: ['3'], total: '3' };
    await ticketRepository.updateTicket(edited);
    await flush(10);

    // Cloud sends back an older copy of the same ticket
    const stored = await ticketRepository.upsertTicketsFromCloud([
      { ...edited, numbers: ['999'], prices: ['1'], total: '1' },
    ]);

    expect(stored).toBe(0);
    const local = await ticketRepository.getTicketById('t-dirty-1');
    expect(local?.numbers).toEqual(['7']); // local dirty version preserved
  });

  it('marks cloud-upserted tickets as synced so they are never re-pushed', async () => {
    const stored = await ticketRepository.upsertTicketsFromCloud([makeTicket('t-cloud-1')]);
    expect(stored).toBe(1);

    mockCloud.createTicketInCloud.mockClear();
    await ticketRepository.syncWithCloud();
    expect(mockCloud.createTicketInCloud).not.toHaveBeenCalled();
  });
  it('does not restore a pending deletion from an older cloud response', async () => {
    mockCloud.isOnline.mockResolvedValue(false);
    const ticket = makeTicket('t-delete-1');
    await ticketRepository.createTicket(ticket);
    await ticketRepository.deleteTicket(ticket.ticketId);
    expect(await ticketRepository.upsertTicketsFromCloud([ticket])).toBe(0);
    expect(await ticketRepository.getTicketById(ticket.ticketId)).toBeNull();
    await flush();
    mockCloud.isOnline.mockResolvedValue(true);
    await ticketRepository.syncWithCloud();
    expect(mockDeletions[0]?.synced).toBe(1);
    expect(await ticketRepository.upsertTicketsFromCloud([ticket])).toBe(0);
  });

  it('preserves items and their legacy arrays across a local reload', async () => {
    mockCloud.isOnline.mockResolvedValue(false);
    const ticket = makeTicket('t-items-1', {
      items: [{ number: '12', price: 5 }, { number: '12', price: 3 }],
      numbers: [], prices: [], total: '8',
    });
    await ticketRepository.createTicket(ticket);
    const local = await ticketRepository.getTicketById(ticket.ticketId);
    expect(local?.items).toEqual(ticket.items);
    expect(local?.numbers).toEqual(['12', '12']);
    expect(local?.prices).toEqual(['5', '3']);
    await flush();
  });

  it('keeps a newer edit pending when an older update is acknowledged', async () => {
    const ticket = makeTicket('t-race-1');
    await ticketRepository.createTicket(ticket);
    await flush(15);
    let finishOld!: () => void;
    const oldRequest = new Promise<void>(resolve => { finishOld = resolve; });
    mockCloud.updateTicketInCloud.mockImplementationOnce(() => oldRequest);
    await ticketRepository.updateTicket({ ...ticket, numbers: ['11'] });
    await flush();
    expect(mockCloud.updateTicketInCloud).toHaveBeenCalledTimes(1);
    await ticketRepository.updateTicket({ ...ticket, numbers: ['22'] });
    finishOld();
    await flush(25);
    expect(mockCloud.updateTicketInCloud).toHaveBeenLastCalledWith(
      expect.objectContaining({ numbers: ['22'] }),
    );
    expect((await ticketRepository.getTicketById(ticket.ticketId))?.numbers).toEqual(['22']);
    expect((await ticketRepository.getSyncStatus()).pendingOperations).toBe(0);
  });

  it('reads history in stable bounded pages', async () => {
    await ticketRepository.upsertTicketsFromCloud(
      ['page-a', 'page-b', 'page-c'].map(id => makeTicket(id)),
    );
    const first = await ticketRepository.getTicketsPage(2, 0);
    const second = await ticketRepository.getTicketsPage(2, 2);
    expect(first.map(ticket => ticket.ticketId)).toEqual(['page-c', 'page-b']);
    expect(second.map(ticket => ticket.ticketId)).toEqual(['page-a']);
  });

  it('paginates with a cursor without skipping rows after concurrent inserts', async () => {
    await ticketRepository.upsertTicketsFromCloud([
      makeTicket('c-1', { timestamp: 100 }),
      makeTicket('c-2', { timestamp: 200 }),
      makeTicket('c-3', { timestamp: 300 }),
    ]);
    const first = await ticketRepository.getTicketsPage(2, 0);
    expect(first.map(t => t.ticketId)).toEqual(['c-3', 'c-2']);

    // Simulate a new ticket arriving before the user scrolls to page 2.
    await ticketRepository.upsertTicketsFromCloud([makeTicket('c-4', { timestamp: 400 })]);

    const last = first[first.length - 1];
    const second = await ticketRepository.getTicketsPage(2, first.length, {
      timestamp: last.timestamp!,
      ticketId: last.ticketId,
    });
    expect(second.map(t => t.ticketId)).toEqual(['c-1']);
  });

  it('queries all ticket date formats and tirage ranges for a date without missing edits', async () => {
    const iso = makeTicket('d-iso', { date: '2026-12-23' });
    const dmy = makeTicket('d-dmy', { date: '23/12/2026' });
    const tirage = makeTicket('d-tirage', { date: '22/12/2026', dateTo: '24/12/2026' });
    const otherDay = makeTicket('d-other', { date: '22/12/2026' });
    const otherUser = makeTicket('d-user2', { date: '23/12/2026', code: '002' });
    await ticketRepository.upsertTicketsFromCloud([iso, dmy, tirage, otherDay, otherUser]);

    const initial = await ticketRepository.getTicketsForDate('2026-12-23', '001');
    expect(initial.map(t => t.ticketId).sort()).toEqual(['d-dmy', 'd-iso', 'd-tirage']);

    // Edit a ticket to move it off 2026-12-23 and verify it disappears from 23 and appears on 24.
    mockCloud.isOnline.mockResolvedValue(false);
    await ticketRepository.updateTicket({ ...dmy, date: '24/12/2026' });
    const after23 = await ticketRepository.getTicketsForDate('2026-12-23', '001');
    const after24 = await ticketRepository.getTicketsForDate('2026-12-24', '001');
    expect(after23.map(t => t.ticketId).sort()).toEqual(['d-iso', 'd-tirage']);
    expect(after24.map(t => t.ticketId).sort()).toEqual(['d-dmy', 'd-tirage']);
  });

  it('adds missing cloud tickets in one batch marked synced with a single load event', async () => {
    await ticketRepository.upsertTicketsFromCloud([makeTicket('bulk-existing')]);
    mockCloud.isOnline.mockResolvedValue(true);
    await ticketRepository.createTicket(makeTicket('bulk-deleted'));
    await flush(10);
    await ticketRepository.deleteTicket('bulk-deleted');
    await flush(10);

    const events: string[] = [];
    const unsubscribe = ticketRepository.subscribe(type => events.push(type));
    const added = await ticketRepository.addTicketsIfNotExist([
      makeTicket('bulk-existing'),
      makeTicket('bulk-deleted'),
      makeTicket('bulk-new-1'),
      makeTicket('bulk-new-2'),
    ]);
    unsubscribe();

    expect(added).toBe(2);
    expect(events).toEqual(['load']);
    mockCloud.createTicketInCloud.mockClear();
    await ticketRepository.syncWithCloud();
    expect(mockCloud.createTicketInCloud).not.toHaveBeenCalled();
  });

});
