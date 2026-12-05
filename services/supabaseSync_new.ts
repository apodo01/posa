import { Ticket } from "@/models/Ticket";
import { supabase } from "@/utils/supabase";
import NetInfo from "@react-native-community/netinfo";
import * as Crypto from 'expo-crypto';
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
  pin_salt: string;
  pin_hash: string;
  user_name: string | null;
  phone: string | null;
  is_active: boolean;
  sync_version: number | null;
};

type CloudTicketRow = {
  ticket_id: string;
  user_code: string | null;
  date: string;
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

function constantTimeEqual(left: string, right: string): boolean {
  if (left.length !== right.length) return false;
  let difference = 0;
  for (let index = 0; index < left.length; index += 1) {
    difference |= left.charCodeAt(index) ^ right.charCodeAt(index);
  }
  return difference === 0;
}

async function hashPin(pin: string, salt: string): Promise<string> {
  return Crypto.digestStringAsync(Crypto.CryptoDigestAlgorithm.SHA256, `${salt}:${pin}`);
}

class SupabaseSyncService {
  private isInitialized = false;
  private isInitialSyncCompleted = false;
  private readonly USERS_STORAGE_KEY = 'auth.users';
  private readonly INITIAL_SYNC_COMPLETED_KEY = 'auth.initialSyncCompleted';

  // Initialize sync service and sync users immediately (best-effort)
  async initialize(credentials: SyncCredentials) {
    if (this.isInitialized) return;
    console.log("[SupabaseSync] Initializing direct Supabase sync service...");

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
    const { error } = await supabase.from('tickets').select('ticket_id').limit(1);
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

  // Sync users from Supabase `public.users` directly to local SecureStore
  async syncUsersFromCloud(credentials: SyncCredentials): Promise<void> {
    if (!await this.isOnline()) {
      throw new Error("No internet connection available for user sync");
    }

    console.log("[SupabaseSync] Syncing users directly from Supabase...");

    let query = supabase
      .from('users')
      .select('code, pin_salt, pin_hash, user_name, phone, is_active, sync_version')
      .order('updated_at', { ascending: false });

    if (credentials.code === '001') {
      query = query.neq('code', '001');
    } else {
      query = query.eq('code', credentials.code);
    }

    const { data, error } = await query;
    if (error) {
      throw new Error(`Failed to fetch users from Supabase: ${error.message}`);
    }

    const users = (data ?? []) as CloudUserRow[];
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
        salt: cloudUser.pin_salt || existingUser?.salt,
        hash: cloudUser.pin_hash || existingUser?.hash,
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

    if (request.operation === 'delete') {
      if (!request.ticketId) {
        throw new Error('Missing ticket ID for delete');
      }
      let deleteQuery = supabase.from('tickets').delete().eq('ticket_id', request.ticketId);
      if (request.code !== '001') {
        deleteQuery = deleteQuery
          .eq('user_code', request.code)
          .eq('code', request.code);
      }
      const { error } = await deleteQuery;
      if (error) {
        throw new Error(`Ticket delete failed: ${error.message}`);
      }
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

    if (request.operation === 'create') {
      const { error } = await supabase
        .from('tickets')
        .upsert(payload, { onConflict: 'ticket_id', ignoreDuplicates: true });
      if (error) {
        throw new Error(`Ticket create failed: ${error.message}`);
      }
      return;
    }

    let updateQuery = supabase
      .from('tickets')
      .update(payload)
      .eq('ticket_id', payload.ticket_id);
    if (request.code !== '001') {
      updateQuery = updateQuery
        .eq('user_code', request.code)
        .eq('code', request.code);
    }
    const { data, error } = await updateQuery
      .select('ticket_id')
      .maybeSingle();
    if (error) {
      throw new Error(`Ticket update failed: ${error.message}`);
    }
    if (!data) {
      throw new Error('Ticket update failed: ticket not found for this user');
    }
  }

  // Get tickets directly from Supabase, scoped so regular users only see their own tickets
  async getTicketsFromCloud(
    userCode: string,
    _pin?: string,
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

    const limit = typeof filters?.limit === 'number' ? filters.limit : 1000;
    const offset = typeof filters?.offset === 'number' ? filters.offset : 0;

    let query = supabase
      .from('tickets')
      .select('ticket_id, user_code, date, time, code, user_name, phone, numbers, prices, total, timestamp, qr_data')
      .order('timestamp', { ascending: false })
      .range(offset, offset + limit - 1);

    if (userCode !== '001') {
      query = query
        .eq('user_code', userCode)
        .eq('code', userCode);
    }
    if (filters?.ticketCode) {
      query = query.eq('code', filters.ticketCode);
    }
    if (filters?.ticketId) {
      query = query.eq('ticket_id', filters.ticketId);
    }
    if (filters?.date) {
      query = query.eq('date', normalizeTicketDate(filters.date));
    }

    const { data, error } = await query;
    if (error) {
      throw new Error(`Tickets could not be fetched: ${error.message}`);
    }

    return ((data ?? []) as CloudTicketRow[]).map(item => {
      const timestamp = item.timestamp ?? Date.now();
      return {
        ticketId: item.ticket_id,
        date: item.date,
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

  // Add or update a user directly in Supabase `public.users`
  async addOrUpdateLocalUser(
    userCode: string,
    salt: string,
    hash: string,
    userName: string | undefined,
    phone: string | undefined,
    credentials: SyncCredentials,
  ): Promise<void> {
    if (credentials.code !== '001') {
      throw new Error('Only the admin can sync users');
    }

    const { error } = await supabase.from('users').upsert(
      {
        code: userCode,
        pin_salt: salt,
        pin_hash: hash,
        user_name: userName ?? null,
        phone: phone ?? null,
        is_active: true,
        sync_version: Math.floor(Date.now() / 1000),
      },
      { onConflict: 'code' },
    );
    if (error) {
      throw new Error(`User could not be saved to Supabase: ${error.message}`);
    }
    console.log(`[SupabaseSync] ✅ Added/updated user ${userCode} in Supabase`);
  }

  // Deactivate a user directly in Supabase `public.users`
  async removeLocalUser(userCode: string, credentials: SyncCredentials): Promise<void> {
    if (credentials.code !== '001') {
      throw new Error('Only the admin can remove users');
    }

    const { error } = await supabase
      .from('users')
      .update({ is_active: false })
      .eq('code', userCode);
    if (error) {
      throw new Error(`User could not be removed from Supabase: ${error.message}`);
    }
    console.log(`[SupabaseSync] ✅ Deactivated user ${userCode} in Supabase`);
  }

  // Verify a user PIN directly against `public.users` when not cached locally
  async fetchUserCredentials(code: string, pin: string): Promise<{
    success: boolean;
    user?: {
      code: string;
      pin_salt: string;
      pin_hash: string;
      user_name?: string | null;
      phone?: string | null;
      is_active: boolean;
    };
    error?: string;
  }> {
    try {
      const { data: user, error } = await supabase
        .from('users')
        .select('code, pin_salt, pin_hash, user_name, phone, is_active')
        .eq('code', code)
        .eq('is_active', true)
        .maybeSingle();

      if (error) {
        throw new Error(error.message);
      }

      if (!user || !user.pin_salt || !user.pin_hash) {
        return { success: false, error: 'User not found in remote database' };
      }

      const computedHash = await hashPin(pin, user.pin_salt);
      if (!constantTimeEqual(computedHash.toLowerCase(), user.pin_hash.toLowerCase())) {
        return { success: false, error: 'Invalid PIN' };
      }

      return {
        success: true,
        user: {
          code: user.code,
          pin_salt: user.pin_salt,
          pin_hash: computedHash,
          user_name: user.user_name,
          phone: user.phone,
          is_active: true,
        },
      };
    } catch (error) {
      console.error("[SupabaseSync] Remote PIN verification failed:", error);
      return {
        success: false,
        error: error instanceof Error ? error.message : 'Unknown error occurred',
      };
    }
  }
}

export const SupabaseSync = new SupabaseSyncService();
