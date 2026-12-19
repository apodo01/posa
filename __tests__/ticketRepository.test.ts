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
}

const mockDbRows: FakeRow[] = [];

jest.mock('expo-sqlite', () => ({
  openDatabaseSync: () => ({
    execAsync: jest.fn(async () => {}),
    withTransactionAsync: jest.fn(async (task: () => Promise<void>) => task()),
    getAllAsync: jest.fn(async (sql: string, params: unknown[] = []) => {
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
      if (sql.includes('AND code = ?')) {
        return mockDbRows.find(r => r.ticket_id === params[0] && r.code === params[1]) ?? null;
      }
      return mockDbRows.find(r => r.ticket_id === params[0]) ?? null;
    }),
    runAsync: jest.fn(async (sql: string, params: unknown[] = []) => {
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
        const row = mockDbRows.find(r => r.ticket_id === params[11]);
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
});
