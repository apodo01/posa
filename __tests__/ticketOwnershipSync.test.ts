import { SupabaseSync } from '../services/supabaseSync_new';
import { Ticket } from '../models/Ticket';

const mockInvoke = jest.fn();

jest.mock('../utils/supabase', () => ({
  supabase: {
    functions: {
      invoke: (...args: unknown[]) => mockInvoke(...args),
    },
  },
}));

jest.mock('@react-native-community/netinfo', () => ({
  __esModule: true,
  default: { fetch: jest.fn() },
}));

jest.mock('expo-secure-store', () => ({}));

describe('ticket cloud ownership & cross-user sync isolation', () => {
  beforeEach(() => {
    mockInvoke.mockReset();
  });

  it('routes getTicketsFromCloud through sync-tickets with PIN credentials', async () => {
    mockInvoke.mockResolvedValue({ data: { tickets: [] }, error: null });

    await SupabaseSync.getTicketsFromCloud('002', '1234', { date: '2026-12-03' });

    expect(mockInvoke).toHaveBeenCalledWith('sync-tickets', {
      body: {
        action: 'get-tickets',
        code: '002',
        pin: '1234',
        filters: {
          ticketCode: undefined,
          ticketId: undefined,
          date: '2026-12-03',
          limit: 1000,
          offset: 0,
        },
      },
    });
  });

  it('rejects ticket fetches and writes without an active PIN', async () => {
    await expect(SupabaseSync.getTicketsFromCloud('002')).rejects.toThrow(
      'Active PIN is required to fetch tickets',
    );
    await expect(
      SupabaseSync.syncTicketOperation({
        operation: 'delete',
        code: '002',
        ticketId: 't-1',
      }),
    ).rejects.toThrow('Active PIN is required to sync tickets');
    expect(mockInvoke).not.toHaveBeenCalled();
  });

  it('prevents a regular user from creating or updating a ticket for another user', async () => {
    const sampleTicket: Ticket = {
      ticketId: 't-100',
      date: '2026-12-03',
      time: '12:00:00',
      userName: 'Alice',
      code: '003',
      numbers: ['12'],
      prices: ['10'],
      total: '10',
      timestamp: 1700000000000,
    };

    await expect(
      SupabaseSync.syncTicketOperation({
        operation: 'create',
        code: '002',
        pin: '1234',
        ownerCode: '003',
        ticket: sampleTicket,
      }),
    ).rejects.toThrow('Not authorized for this ticket owner');
    expect(mockInvoke).not.toHaveBeenCalled();
  });

  it('prevents non-admin users from calling user or agenda admin sync operations', async () => {
    await expect(
      SupabaseSync.addOrUpdateLocalUser('003', 'salt', 'hash', 'Bob', '123', {
        code: '002',
        pin: '1234',
      }),
    ).rejects.toThrow('Only the authenticated admin can sync users');

    await expect(
      SupabaseSync.saveAgendaNumbers({ code: '002', pin: '1234' }, [{ date: '2026-12-03', number: '123' }]),
    ).rejects.toThrow('Only the authenticated admin can save agenda numbers');
    expect(mockInvoke).not.toHaveBeenCalled();
  });
});
