import { SupabaseSync } from '../services/supabaseSync_new';

const mockSupabaseFrom = jest.fn();

jest.mock('../utils/supabase', () => ({
  supabase: {
    from: (...args: unknown[]) => mockSupabaseFrom(...args),
  },
}));

jest.mock('@react-native-community/netinfo', () => ({
  __esModule: true,
  default: { fetch: jest.fn() },
}));

jest.mock('expo-crypto', () => ({}));
jest.mock('expo-secure-store', () => ({}));

describe('ticket cloud ownership filters', () => {
  it('requires both owner fields to match the regular user', async () => {
    const filterCalls: [string, string][] = [];
    let query: {
      select: jest.Mock;
      order: jest.Mock;
      range: jest.Mock;
      eq: jest.Mock;
      then: (resolve: (value: { data: never[]; error: null }) => unknown) => Promise<unknown>;
    };

    query = {
      select: jest.fn(() => query),
      order: jest.fn(() => query),
      range: jest.fn(() => query),
      eq: jest.fn((column: string, value: string) => {
        filterCalls.push([column, value]);
        return query;
      }),
      then: resolve => Promise.resolve({ data: [], error: null }).then(resolve),
    };
    mockSupabaseFrom.mockReturnValue(query);

    await SupabaseSync.getTicketsFromCloud('002', undefined, { date: '2026-12-03' });

    expect(filterCalls).toContainEqual(['user_code', '002']);
    expect(filterCalls).toContainEqual(['code', '002']);
    expect(filterCalls).toContainEqual(['date', '2026-12-03']);
  });
});
