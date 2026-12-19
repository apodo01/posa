import { Ticket } from "@/models/Ticket";
import { supabase } from "@/utils/supabase";
import NetInfo from "@react-native-community/netinfo";
import * as SecureStore from 'expo-secure-store';

function getErrorMessage(error: unknown): string {
  if (error instanceof Error) return error.message;
  if (typeof error === 'object' && error !== null && 'message' in error) {
    const message = (error as { message?: unknown }).message;
    if (typeof message === 'string') return message;
  }
  try {
    return JSON.stringify(error) || String(error);
  } catch {
    return String(error);
  }
}

export type SyncCredentials = { code: string; pin?: string };

type CloudUserRow = {
  code: string;
  user_name: string | null;
  phone: string | null;
  is_active: boolean;
  sync_version: number | null;
};

type CloudTicketRow = {
  ticket_id: string;
  user_code: string | null;
  date: string;
  date_to?: string | null;
  time: string | null;
  code: string | null;
  user_name: string | null;
  phone: string | null;
  numbers: string[] | null;
  prices: string[] | null;
  total: number | null;
  timestamp: number | null;
  qr_data: string | null;
};

function isValidCode(value: unknown): value is string {
  return typeof value === 'string' && /^(001|00[2-9]|0[1-9][0-9])$/.test(value);
}

function isValidDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const parsed = new Date(`${value}T00:00:00.000Z`);
  return Number.isFinite(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
}

function normalizeTicketDate(value: string): string {
  if (isValidDate(value)) return value;
  const dayFirst = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(value);
  if (dayFirst) {
    const normalized = `${dayFirst[3]}-${dayFirst[2].padStart(2, '0')}-${dayFirst[1].padStart(2, '0')}`;
    if (isValidDate(normalized)) return normalized;
  }
  const parsed = new Date(value);
  if (!Number.isNaN(parsed.getTime())) {
    return [
      parsed.getFullYear(),
      String(parsed.getMonth() + 1).padStart(2, '0'),
      String(parsed.getDate()).padStart(2, '0'),
    ].join('-');
  }
  const now = new Date();
  return [
    now.getFullYear(),
    String(now.getMonth() + 1).padStart(2, '0'),
    String(now.getDate()).padStart(2, '0'),
  ].join('-');
}

async function invokeSyncFunction<T>(body: Record<string, unknown>): Promise<T> {
  const { data, error } = await supabase.functions.invoke('sync-tickets', { body });
  if (error) {
    const context = (error as { context?: { json?: () => Promise<unknown>; text?: () => Promise<string> } }).context;
    if (context && typeof context.json === 'function') {
      try {
        const parsed = await context.json();
        if (parsed && typeof parsed === 'object' && 'error' in parsed && (parsed as { error?: unknown }).error) {
          throw new Error(String((parsed as { error: unknown }).error));
        }
      } catch (parseErr) {
        if (parseErr instanceof Error && parseErr.message && parseErr.message !== 'Unexpected end of JSON input') {
          throw parseErr;
        }
      }
    }
    throw new Error(getErrorMessage(error));
  }
  if (data && typeof data === 'object' && 'error' in data && data.error) {
    throw new Error(String((data as { error: unknown }).error));
  }
  return data as T;
}

class SupabaseSyncService {
  private isInitialized = false;
  private isInitialSyncCompleted = false;
  private readonly USERS_STORAGE_KEY = 'auth.users';
  private readonly INITIAL_SYNC_COMPLETED_KEY = 'auth.initialSyncCompleted';

  // Initialize sync service and sync users immediately (best-effort)
  async initialize(credentials: SyncCredentials) {
    console.log("[SupabaseSync] Initializing Edge Function sync service...");

    const initialSyncCompleted = await this.checkInitialSyncCompleted();

    if (!initialSyncCompleted) {
      console.log("[SupabaseSync] Initial sync not completed, attempting first sync...");
      await this.performInitialSync(credentials);
    } else {
      console.log("[SupabaseSync] Initial sync already completed, syncing latest users...");
      await this.syncUsersFromCloud(credentials);
    }

    this.isInitialized = true;
    console.log("[SupabaseSync] ✅ Sync service initialized");
  }

  private async checkInitialSyncCompleted(): Promise<boolean> {
    try {
      const completed = await SecureStore.getItemAsync(this.INITIAL_SYNC_COMPLETED_KEY);
      return completed === 'true';
    } catch (error) {
      console.warn("[SupabaseSync] Error checking initial sync status:", error);
      return false;
    }
  }

  private async markInitialSyncCompleted(): Promise<void> {
    try {
      await SecureStore.setItemAsync(this.INITIAL_SYNC_COMPLETED_KEY, 'true');
      this.isInitialSyncCompleted = true;
      console.log("[SupabaseSync] ✅ Initial sync marked as completed");
    } catch (error) {
      console.error("[SupabaseSync] Error marking initial sync as completed:", error);
      throw error;
    }
  }

  private async performInitialSync(credentials: SyncCredentials): Promise<void> {
    console.log("[SupabaseSync] Starting initial sync...");

    const isOnline = await this.isOnline();
    if (!isOnline) {
      try {
        await this.attemptSupabaseConnection();
      } catch {
        throw new Error("Internet connection is required for initial sync.");
      }
    }

    try {
      await this.syncUsersFromCloud(credentials);
      await this.markInitialSyncCompleted();
      console.log("[SupabaseSync] ✅ Initial sync completed successfully");
    } catch (error) {
      const message = getErrorMessage(error);
      throw new Error(`Initial sync failed: ${message}`);
    }
  }

  private async attemptSupabaseConnection(): Promise<void> {
    const { error } = await supabase.from('agenda_settings').select('id').limit(1);
    if (error) {
      console.error("[SupabaseSync] Supabase connection test failed:", error);
      throw error;
    }
    console.log("[SupabaseSync] Supabase connection test successful");
  }

  async isInitialSyncRequired(): Promise<boolean> {
    return !await this.checkInitialSyncCompleted();
  }

  async resetInitialSync(): Promise<void> {
    try {
      await SecureStore.deleteItemAsync(this.INITIAL_SYNC_COMPLETED_KEY);
      this.isInitialSyncCompleted = false;
      console.log("[SupabaseSync] Initial sync status reset");
    } catch (error) {
      console.error("[SupabaseSync] Error resetting initial sync:", error);
    }
  }

  async forceCompleteInitialSync(): Promise<void> {
    try {
      await SecureStore.setItemAsync(this.INITIAL_SYNC_COMPLETED_KEY, 'true');
      await SecureStore.setItemAsync(this.USERS_STORAGE_KEY, JSON.stringify([]));
      this.isInitialSyncCompleted = true;
    } catch (error) {
      console.error("[SupabaseSync] Error force completing initial sync:", error);
    }
  }

  async testInitialSync(
    _credentials?: SyncCredentials,
  ): Promise<{ success: boolean; error?: string; networkState?: unknown; supabaseConnected?: boolean }> {
    try {
      const networkState = await NetInfo.fetch();
      let supabaseConnected = false;
      try {
        await this.attemptSupabaseConnection();
        supabaseConnected = true;
      } catch {
        supabaseConnected = false;
      }
      return { success: true, networkState, supabaseConnected };
    } catch (error) {
      return {
        success: false,
        error: error instanceof Error ? error.message : 'Unknown error',
      };
    }
  }

  async isReady(): Promise<boolean> {
    if (!this.isInitialized) return false;
    return this.isOnline();
  }

  private async isOnline(): Promise<boolean> {
    try {
      const state = await NetInfo.fetch();
      return state.isConnected === true && state.isInternetReachable !== false;
    } catch (error) {
      console.error("[SupabaseSync] Error checking network state:", error);
      return false;
    }
  }

  // Sync non-secret user profiles from Edge Function `sync-tickets` to local SecureStore
  async syncUsersFromCloud(credentials: SyncCredentials): Promise<void> {
    if (!await this.isOnline()) {
      throw new Error("No internet connection available for user sync");
    }
    if (!isValidCode(credentials.code) || !credentials.pin) {
      throw new Error('Authenticated user credentials are required for user sync');
    }

    console.log("[SupabaseSync] Syncing users via sync-tickets Edge Function...");

    const response = await invokeSyncFunction<{ users?: CloudUserRow[] }>({
      action: 'sync-users',
      code: credentials.code,
      pin: credentials.pin,
    });

    const users = response?.users ?? [];
    const localUsersRaw = await SecureStore.getItemAsync(this.USERS_STORAGE_KEY);
    let localUsers: Array<{
      code: string;
      salt?: string;
      hash?: string;
      userName?: string;
      phone?: string;
      permissions?: string[];
      syncVersion?: number;
    }> = [];

    if (localUsersRaw) {
      try {
        localUsers = JSON.parse(localUsersRaw);
      } catch (parseError) {
        console.error("[SupabaseSync] Failed to parse local users:", parseError);
        throw new Error("Unable to read locally cached users");
      }
    }

    if (users.length === 0) {
      console.log("[SupabaseSync] No users returned by cloud sync; preserving local users");
      return;
    }

    const deactivatedCodes = new Set<string>();
    for (const cloudUser of users) {
      if (!isValidCode(cloudUser.code)) continue;
      if (cloudUser.is_active === false) {
        deactivatedCodes.add(cloudUser.code);
        continue;
      }

      const existingIndex = localUsers.findIndex(user => user.code === cloudUser.code);
      const existingUser = existingIndex >= 0 ? localUsers[existingIndex] : undefined;
      const mergedUser = {
        ...existingUser,
        code: cloudUser.code,
        userName: cloudUser.user_name ?? existingUser?.userName,
        phone: cloudUser.phone ?? existingUser?.phone,
        permissions: existingUser?.permissions ?? [],
        syncVersion: cloudUser.sync_version ?? 1,
      };

      if (existingIndex >= 0) {
        localUsers[existingIndex] = mergedUser;
      } else {
        localUsers.push(mergedUser);
      }
    }

    const filteredUsers = localUsers.filter(user => !deactivatedCodes.has(user.code));
    await SecureStore.setItemAsync(this.USERS_STORAGE_KEY, JSON.stringify(filteredUsers));
    console.log(`[SupabaseSync] ✅ Synced ${users.length} user records from Supabase`);
  }

  async syncTicketOperation(request: {
    operation: 'create' | 'update' | 'delete';
    code: string;
    pin?: string;
    ownerCode?: string;
    ticket?: Ticket;
    ticketId?: string;
  }): Promise<void> {
    if (!isValidCode(request.code)) {
      throw new Error('Invalid user code');
    }
    if (!request.pin) {
      throw new Error('Active PIN is required to sync tickets');
    }

    if (request.operation === 'delete') {
      if (!request.ticketId) {
        throw new Error('Missing ticket ID for delete');
      }
      await invokeSyncFunction({
        action: 'delete-ticket',
        code: request.code,
        pin: request.pin,
        ticketId: request.ticketId,
      });
      return;
    }

    const ticket = request.ticket;
    if (!ticket) {
      throw new Error('Missing ticket payload');
    }

    const ownerCode = request.ownerCode && isValidCode(request.ownerCode)
      ? request.ownerCode
      : request.code;

    if (request.code !== '001' && ownerCode !== request.code) {
      throw new Error('Not authorized for this ticket owner');
    }

    const payload = {
      ticket_id: ticket.ticketId,
      user_code: ownerCode,
      date: normalizeTicketDate(ticket.date),
      date_to: ticket.dateTo ? normalizeTicketDate(ticket.dateTo) : null,
      time: ticket.time ?? null,
      user_name: ticket.userName || null,
      code: ticket.code || ownerCode,
      phone: ticket.phone || null,
      numbers: ticket.numbers ?? [],
      prices: ticket.prices ?? [],
      total: Number(ticket.total) || 0,
      timestamp: ticket.timestamp ?? Date.now(),
      qr_data: ticket.qrData ?? null,
    };

    await invokeSyncFunction({
      action: request.operation === 'create' ? 'create-ticket' : 'update-ticket',
      code: request.code,
      pin: request.pin,
      ownerCode,
      ticket: payload,
    });
  }

  // Get tickets via Edge Function, scoped on the server so regular users only see their own tickets
  async getTicketsFromCloud(
    userCode: string,
    pin?: string,
    filters?: {
      ticketCode?: string;
      ticketId?: string;
      date?: string;
      limit?: number;
      offset?: number;
    },
  ): Promise<Ticket[]> {
    if (!isValidCode(userCode)) {
      throw new Error('Invalid user code');
    }
    if (!pin) {
      throw new Error('Active PIN is required to fetch tickets');
    }

    const response = await invokeSyncFunction<{ tickets?: CloudTicketRow[] }>({
      action: 'get-tickets',
      code: userCode,
      pin,
      filters: {
        ticketCode: filters?.ticketCode,
        ticketId: filters?.ticketId,
        date: filters?.date ? normalizeTicketDate(filters.date) : undefined,
        limit: typeof filters?.limit === 'number' ? filters.limit : 1000,
        offset: typeof filters?.offset === 'number' ? filters.offset : 0,
      },
    });

    return (response?.tickets ?? []).map(item => {
      const timestamp = item.timestamp ?? Date.now();
      return {
        ticketId: item.ticket_id,
        date: item.date,
        dateTo: item.date_to ?? undefined,
        code: item.user_code ?? item.code ?? undefined,
        numbers: item.numbers ?? [],
        prices: item.prices ?? [],
        total: String(item.total ?? 0),
        timestamp,
        time: item.time ?? new Date(timestamp).toLocaleTimeString(),
        userName: item.user_name ?? '',
        phone: item.phone ?? '',
        qrData: item.qr_data ?? undefined,
      };
    });
  }

  // Add or update a user via Edge Function (admin 001 only)
  async addOrUpdateLocalUser(
    userCode: string,
    salt: string,
    hash: string,
    userName: string | undefined,
    phone: string | undefined,
    credentials: SyncCredentials,
  ): Promise<void> {
    if (credentials.code !== '001' || !credentials.pin) {
      throw new Error('Only the authenticated admin can sync users');
    }

    await invokeSyncFunction({
      action: 'upsert-user',
      code: credentials.code,
      pin: credentials.pin,
      userCode,
      salt,
      hash,
      userName: userName ?? null,
      phone: phone ?? null,
    });
    console.log(`[SupabaseSync] ✅ Added/updated user ${userCode} in Supabase`);
  }

  // Deactivate a user via Edge Function (admin 001 only)
  async removeLocalUser(userCode: string, credentials: SyncCredentials): Promise<void> {
    if (credentials.code !== '001' || !credentials.pin) {
      throw new Error('Only the authenticated admin can remove users');
    }

    await invokeSyncFunction({
      action: 'deactivate-user',
      code: credentials.code,
      pin: credentials.pin,
      userCode,
    });
    console.log(`[SupabaseSync] ✅ Deactivated user ${userCode} in Supabase`);
  }

  // Verify a user PIN server-side via Edge Function (never returns pin_salt or pin_hash)
  async fetchUserCredentials(code: string, pin: string): Promise<{
    success: boolean;
    user?: {
      code: string;
      user_name?: string | null;
      phone?: string | null;
      is_active: boolean;
    };
    error?: string;
  }> {
    try {
      const response = await invokeSyncFunction<{
        success?: boolean;
        user?: {
          code: string;
          user_name?: string | null;
          phone?: string | null;
          is_active: boolean;
        };
      }>({
        action: 'verify-user',
        code,
        pin,
      });

      if (!response?.success || !response.user) {
        return { success: false, error: 'User not found or invalid PIN' };
      }

      return {
        success: true,
        user: response.user,
      };
    } catch (error) {
      console.error("[SupabaseSync] Remote PIN verification failed:", error);
      return {
        success: false,
        error: error instanceof Error ? error.message : 'Unknown error occurred',
      };
    }
  }

  async updateAgendaSettings(credentials: SyncCredentials, settings: unknown): Promise<void> {
    if (credentials.code !== '001' || !credentials.pin) {
      throw new Error('Only the authenticated admin can update agenda settings');
    }
    await invokeSyncFunction({
      action: 'update-agenda-settings',
      code: credentials.code,
      pin: credentials.pin,
      settings,
    });
  }

  async saveAgendaNumbers(
    credentials: SyncCredentials,
    rows: Array<{ date: string; number: string }>,
  ): Promise<void> {
    if (credentials.code !== '001' || !credentials.pin) {
      throw new Error('Only the authenticated admin can save agenda numbers');
    }
    await invokeSyncFunction({
      action: 'save-agenda-numbers',
      code: credentials.code,
      pin: credentials.pin,
      rows,
    });
  }
}

export const SupabaseSync = new SupabaseSyncService();
