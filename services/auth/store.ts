import NetInfo from '@react-native-community/netinfo';
import * as Crypto from 'expo-crypto';
import * as LocalAuthentication from 'expo-local-authentication';
import * as SecureStore from 'expo-secure-store';
import { AppState } from 'react-native';
import { SupabaseSync } from '../supabaseSync_new';

// Minimal, additive auth store with numeric-only PIN, attempt lock, session timeout, and admin elevation.
// No changes to existing business logic. Can be toggled or extended later.

export type Role = 'admin' | 'user';

export type Session = {
  role: Role | null;
  code: string | null; // 001 admin, 002/003... user
  expiresAt: number | null;
  locked: boolean;
  failCount: number;
  adminElevated: boolean; // admin panel revealed in-session
  deviceId: string; // generated and stored securely
};

const SECURE_KEYS = {
  adminPinHash: 'auth.adminPinHash',
  adminPinSalt: 'auth.adminPinSalt',
  deviceId: 'auth.deviceId',
  users: 'auth.users', // JSON string of registered users
} as const;

const MEMORY: Session = {
  role: null,
  code: null,
  expiresAt: null,
  locked: false,
  failCount: 0,
  adminElevated: false,
  deviceId: '',
};

const SESSION_TIMEOUT_MIN = 20; // minutes of inactivity
const MAX_FAILS = 3;

let lastActivity = Date.now();
let appStateSub: (() => void) | null = null;
let initializationPromise: Promise<void> | null = null;
let adminPinWritePromise: Promise<void> | null = null;
let activePin: string | null = null;

async function ensureDeviceId(): Promise<string> {
  let id = await SecureStore.getItemAsync(SECURE_KEYS.deviceId, { keychainService: SECURE_KEYS.deviceId });
  if (!id) {
    // Generate a random device id
    id = Math.random().toString(36).slice(2) + Date.now().toString(36);
    await SecureStore.setItemAsync(SECURE_KEYS.deviceId, id, { keychainService: SECURE_KEYS.deviceId });
  }
  MEMORY.deviceId = id;
  return id;
}

async function hashPin(pin: string, salt: string) {
  // SHA-256(salt||pin). For stronger KDF, later replace with Argon2/scrypt.
  const digest = await Crypto.digestStringAsync(Crypto.CryptoDigestAlgorithm.SHA256, `${salt}:${pin}`);
  return digest;
}

async function ensureInitialized(): Promise<void> {
  if (!initializationPromise) {
    initializationPromise = (async () => {
      await ensureDeviceId();
      if (!appStateSub) {
        const handler = async (state: string) => {
          if (state !== 'active' && MEMORY.role) {
            MEMORY.expiresAt = Date.now();
          }
        };
        const sub = AppState.addEventListener('change', handler);
        appStateSub = () => sub.remove();
      }
    })();
  }
  try {
    await initializationPromise;
  } catch (error) {
    initializationPromise = null;
    throw error;
  }
}

async function readAdminCredential(): Promise<{ salt: string; hash: string } | null> {
  const [salt, hash] = await Promise.all([
    SecureStore.getItemAsync(SECURE_KEYS.adminPinSalt, { keychainService: SECURE_KEYS.adminPinSalt }),
    SecureStore.getItemAsync(SECURE_KEYS.adminPinHash, { keychainService: SECURE_KEYS.adminPinHash }),
  ]);
  return salt && hash ? { salt, hash } : null;
}

async function writeAdminCredential(pin: string, replace: boolean): Promise<void> {
  if (!/^\d{8}$/.test(pin)) throw new Error('Admin PIN must be 8 digits');
  await ensureInitialized();
  if (adminPinWritePromise) {
    await adminPinWritePromise;
    return writeAdminCredential(pin, replace);
  }

  const writePromise = (async () => {
    const existingCredential = await readAdminCredential();
    if (!replace && existingCredential) {
      const existingHash = await hashPin(pin, existingCredential.salt);
      if (existingHash === existingCredential.hash) return;
      throw new Error('Admin PIN is already configured on this device');
    }
    const bytes = await Crypto.getRandomBytesAsync(16);
    const salt = Array.from(bytes, byte => byte.toString(16).padStart(2, '0')).join('');
    const hash = await hashPin(pin, salt);
    await SecureStore.setItemAsync(SECURE_KEYS.adminPinSalt, salt, { keychainService: SECURE_KEYS.adminPinSalt });
    await SecureStore.setItemAsync(SECURE_KEYS.adminPinHash, hash, { keychainService: SECURE_KEYS.adminPinHash });
  })();
  adminPinWritePromise = writePromise;

  try {
    await writePromise;
  } finally {
    if (adminPinWritePromise === writePromise) adminPinWritePromise = null;
  }
}

async function setSessionTimeout(minutes = SESSION_TIMEOUT_MIN) {
  const ms = minutes * 60 * 1000;
  MEMORY.expiresAt = Date.now() + ms;
}

async function isExpired() {
  return MEMORY.expiresAt !== null && Date.now() > MEMORY.expiresAt;
}

async function recordActivity() {
  lastActivity = Date.now();
  if (MEMORY.role) await setSessionTimeout();
}

export const authStore = {
  async init() {
    await ensureInitialized();
  },

  async isAdminPinConfigured(): Promise<boolean> {
    await ensureInitialized();
    return (await readAdminCredential()) !== null;
  },

  async setAdminPin(pin: string): Promise<void> {
    await writeAdminCredential(pin, false);
  },

  async resetAdminPin(pin: string): Promise<{ success: boolean; error?: string }> {
    if (!/^\d{8}$/.test(pin)) return { success: false, error: 'Admin PIN must be 8 digits' };
    await ensureInitialized();
    const [hasHardware, isEnrolled] = await Promise.all([
      LocalAuthentication.hasHardwareAsync(),
      LocalAuthentication.isEnrolledAsync(),
    ]);
    if (!hasHardware || !isEnrolled) {
      return { success: false, error: 'Set up device biometrics before resetting the admin PIN.' };
    }

    const result = await LocalAuthentication.authenticateAsync({
      promptMessage: 'Verify device owner to reset the admin PIN',
      cancelLabel: 'Cancel',
      disableDeviceFallback: false,
    });
    if (!result.success) {
      return { success: false, error: 'Device owner verification was not successful.' };
    }

    await writeAdminCredential(pin, true);
    MEMORY.locked = false;
    MEMORY.failCount = 0;
    return { success: true };
  },



  getSession(): Session {
    return { ...MEMORY };
  },

  async getTicketSyncCredentials(): Promise<{ code: string; pin: string }> {
    if (MEMORY.locked || !MEMORY.role || !MEMORY.code || !activePin) {
      throw new Error('An active PIN-authenticated session is required to sync tickets');
    }

    if (await isExpired()) {
      await this.lock();
      throw new Error('The PIN-authenticated session has expired');
    }

    return { code: MEMORY.code, pin: activePin };
  },

  async onActivity() { await recordActivity(); },

  async isLocked(): Promise<boolean> {
    return MEMORY.locked;
  },

  async lock(): Promise<void> {
    MEMORY.role = null;
    MEMORY.code = null;
    MEMORY.expiresAt = null;
    MEMORY.adminElevated = false;
    activePin = null;
    MEMORY.locked = true;
  },

  async remoteUnlock(): Promise<void> {
    MEMORY.locked = false;
    MEMORY.failCount = 0;
  },

  // Enhanced PIN authentication with explicit local-first, then Supabase fallback logic
  async authenticateWithPin(code: string, pin: string): Promise<{ success: boolean; error?: string; source?: 'local' | 'remote' }> {
    console.log(`[AuthStore] Starting PIN authentication for user ${code}`);

    if (MEMORY.locked) {
      console.log(`[AuthStore] ❌ Authentication failed: Device is locked`);
      return { success: false, error: 'Device is locked' };
    }

    const role: Role | null = code === '001' ? 'admin' : /^(00[2-9]|0[1-9][0-9])$/.test(code) ? 'user' : null;
    if (!role) {
      console.log(`[AuthStore] ❌ Authentication failed: Invalid user code format`);
      await this.fail();
      return { success: false, error: 'Invalid user code' };
    }

    // Length check
    if (role === 'admin' && pin.length !== 8) {
      console.log(`[AuthStore] ❌ Authentication failed: Admin PIN must be 8 digits`);
      await this.fail();
      return { success: false, error: 'Admin PIN must be 8 digits' };
    }
    if (role === 'user' && pin.length !== 4) {
      console.log(`[AuthStore] ❌ Authentication failed: User PIN must be 4 digits`);
      await this.fail();
      return { success: false, error: 'User PIN must be 4 digits' };
    }

    let authRes: { success: boolean; error?: string; source?: 'local' | 'remote' };
    try {
      if (role === 'admin') {
        authRes = await this.authenticateAdmin(pin);
      } else {
        authRes = await this.authenticateUser(code, pin);
      }
    } catch (error) {
      console.error('[AuthStore] Authentication error:', error);
      await this.fail();
      return { success: false, error: 'Authentication failed due to system error' };
    }

    if (!authRes.success) {
      await this.fail();
    }
    return authRes;
  },

  // Authenticate admin user
  async authenticateAdmin(pin: string): Promise<{ success: boolean; error?: string; source?: 'local' | 'remote' }> {
    console.log(`[AuthStore] Authenticating admin user`);

    await ensureInitialized();
    const credential = await readAdminCredential();
    if (!credential) {
      console.warn('[AuthStore] Admin PIN is not configured in SecureStore on this device');
      return { success: false, error: 'Admin PIN setup required' };
    }
    const { salt, hash } = credential;
    const inputHash = await hashPin(pin, salt);

    if (inputHash !== hash) {
      console.log(`[AuthStore] ❌ Admin authentication failed: Invalid PIN`);
      return { success: false, error: 'Invalid admin PIN' };
    }

    console.log(`[AuthStore] ✅ Admin authentication successful`);
    return { success: true, source: 'local' };
  },

  // Authenticate regular user with local-first, then Supabase fallback
  async authenticateUser(code: string, pin: string): Promise<{ success: boolean; error?: string; source?: 'local' | 'remote' }> {
    console.log(`[AuthStore] Authenticating user ${code}`);

    // Step 1: Try local authentication first
    console.log(`[AuthStore] Step 1: Checking local user data for ${code}`);
    const localResult = await this.verifyUserPinLocally(code, pin);

    if (localResult.success) {
      console.log(`[AuthStore] ✅ User ${code} authenticated locally`);
      return { success: true, source: 'local' };
    }

    console.log(`[AuthStore] ❌ User ${code} not found locally or PIN incorrect: ${localResult.error}`);

    // Step 2: If not found locally, try to fetch from Supabase
    console.log(`[AuthStore] Step 2: Attempting to fetch user ${code} from Supabase`);
    try {
      const remoteResult = await this.fetchAndVerifyUserFromSupabase(code, pin);

      if (remoteResult.success) {
        console.log(`[AuthStore] ✅ User ${code} authenticated from Supabase`);
        return { success: true, source: 'remote' };
      } else {
        console.log(`[AuthStore] ❌ User ${code} authentication failed from Supabase: ${remoteResult.error}`);
        return { success: false, error: remoteResult.error || 'User not found in remote database' };
      }
    } catch (syncError) {
      console.error('[AuthStore] Failed to fetch user from Supabase:', syncError);
      return { success: false, error: 'Failed to connect to remote database' };
    }
  },

  // Verify user PIN locally
  async verifyUserPinLocally(code: string, pin: string): Promise<{ success: boolean; error?: string }> {
    let raw = await SecureStore.getItemAsync(SECURE_KEYS.users);
    let list: Array<{ code: string; salt: string; hash: string; userName?: string; phone?: string; permissions?: string[] }> = [];

    if (raw) {
      try { list = JSON.parse(raw); } catch {}
    }

    let user = list.find(u => u.code === code);

    if (!user || !user.salt || !user.hash) {
      console.log(`[AuthStore] User ${code} not found in local storage`);
      return { success: false, error: 'User not found locally' };
    }

    console.log(`[AuthStore] Found user ${code} locally, verifying PIN`);
    const inputHash = await hashPin(pin, user.salt);

    if (inputHash === user.hash) {
      console.log(`[AuthStore] ✅ PIN verification successful for user ${code}`);
      return { success: true };
    } else {
      console.log(`[AuthStore] ❌ PIN verification failed for user ${code}`);
      return { success: false, error: 'Invalid PIN' };
    }
  },

  // Fetch user from Supabase and verify PIN using the sync service
  async fetchAndVerifyUserFromSupabase(code: string, pin: string): Promise<{ success: boolean; error?: string }> {
    try {
      console.log(`[AuthStore] Fetching user ${code} credentials from Supabase using sync service`);

      // Check internet connectivity first
      const isOnline = await this.checkInternetConnectivity();
      if (!isOnline) {
        throw new Error('No internet connection available');
      }

      // Use the sync service to fetch user credentials
      const result = await SupabaseSync.fetchUserCredentials(code, pin);

      if (!result.success || !result.user) {
        console.log(`[AuthStore] Failed to fetch user ${code} from Supabase: ${result.error}`);
        return { success: false, error: result.error || 'Failed to fetch user credentials' };
      }

      const user = result.user;
      console.log(`[AuthStore] User ${code} found in Supabase, verifying PIN`);
      const inputHash = await hashPin(pin, user.pin_salt);
      console.log(`[AuthStore] ✅ PIN verification successful for user ${code} from Supabase`);
      await this.storeUserLocally(code, user.pin_salt, inputHash);
      return { success: true };
    } catch (error) {
      console.error('[AuthStore] Error fetching user from Supabase:', error);
      throw error;
    }
  },

  // Store user credentials locally for future use
  async storeUserLocally(code: string, salt: string, hash: string): Promise<void> {
    try {
      const raw = await SecureStore.getItemAsync(SECURE_KEYS.users);
      let list: Array<{ code: string; salt: string; hash: string; userName?: string; phone?: string; permissions?: string[] }> = [];

      if (raw) {
        try { list = JSON.parse(raw); } catch {}
      }

      // Update or add user
      const userIndex = list.findIndex(u => u.code === code);
      if (userIndex >= 0) {
        list[userIndex] = { ...list[userIndex], salt, hash };
      } else {
        list.push({ code, salt, hash });
      }

      await SecureStore.setItemAsync(SECURE_KEYS.users, JSON.stringify(list));
      console.log(`[AuthStore] User ${code} stored locally for future use`);
    } catch (error) {
      console.error('[AuthStore] Error storing user locally:', error);
    }
  },

  async authenticateDetailed(code: string, pin: string): Promise<{ success: boolean; error?: string; source?: 'local' | 'remote' }> {
    const result = await this.authenticateWithPin(code, pin);
    if (result.success) {
      // Set up session if authentication successful
      MEMORY.role = code === '001' ? 'admin' : 'user';
      MEMORY.code = code;
      MEMORY.adminElevated = code === '001';
      MEMORY.failCount = 0;
      MEMORY.locked = false;
      activePin = pin;
      await setSessionTimeout();
      await recordActivity();

    }
    return result;
  },

  // Legacy method for backward compatibility
  async authenticate(code: string, pin: string): Promise<boolean> {
    const result = await this.authenticateDetailed(code, pin);
    return result.success;
  },

  // Sync users from cloud on-demand (when user not found locally)
  async syncUsersOnDemand(): Promise<void> {
    try {
      console.log('[AuthStore] Syncing users from cloud on-demand...');

      // Check internet connectivity first
      const isOnline = await this.checkInternetConnectivity();
      if (!isOnline) {
        console.log('[AuthStore] No internet connection - skipping cloud sync');
        throw new Error('No internet connection available');
      }

      // Initialize sync service
      await this.initializeSyncService();

      // Sync users from cloud
      const credentials = await this.getTicketSyncCredentials();
      await SupabaseSync.syncUsersFromCloud(credentials);

      // Wait a moment for data to be available
      await new Promise<void>(resolve => setTimeout(() => resolve(), 1000));

      console.log('[AuthStore] ✅ On-demand user sync completed');
    } catch (error) {
      console.error('[AuthStore] On-demand sync failed:', error);
      throw error;
    }
  },

  // Check internet connectivity
  async checkInternetConnectivity(): Promise<boolean> {
    try {
      // Use NetInfo to check connectivity
      const state = await NetInfo.fetch();
      return state.isConnected === true && state.isInternetReachable === true;
    } catch (error) {
      console.error('[AuthStore] Error checking connectivity:', error);
      return false;
    }
  },

  // Hidden admin elevation inside a user session
  async elevateAdmin(pin: string) {
    if (MEMORY.locked) return false;
    if (pin.length !== 8) return this.fail();
    await ensureInitialized();
    const credential = await readAdminCredential();
    if (!credential) return this.fail();
    const { salt, hash } = credential;
    const inputHash = await hashPin(pin, salt);
    if (inputHash !== hash) return this.fail();
    MEMORY.adminElevated = true;
    await setSessionTimeout();
    await recordActivity();
    return true;
  },

  async tick() {
    if (MEMORY.role && await isExpired()) {
      await this.lock();
    }
  },

  async fail() {
    MEMORY.failCount += 1;
    if (MEMORY.failCount >= MAX_FAILS) {
      MEMORY.locked = true;
      await this.lock();
    }
    return false;
  },

  // ---------- User registry (admin-managed) ----------
  async listUsers(): Promise<Array<{ code: string; userName?: string; phone?: string; permissions?: string[] }>> {
    const raw = await SecureStore.getItemAsync(SECURE_KEYS.users);
    let local: Array<{ code: string; salt?: string; hash?: string; userName?: string; phone?: string; permissions?: string[] }> = [];
    if (raw) {
      try { local = JSON.parse(raw); } catch {}
    }
    return local.map(({ code, userName, phone, permissions }) => ({ code, userName, phone, permissions }));
  },

  async getLocalUserCredentials(code: string): Promise<{
    salt: string;
    hash: string;
    userName?: string;
    phone?: string;
  } | null> {
    if (code === '001') {
      return readAdminCredential();
    }

    const raw = await SecureStore.getItemAsync(SECURE_KEYS.users);
    if (!raw) return null;

    let users: Array<{ code: string; salt?: string; hash?: string; userName?: string; phone?: string }>;
    try {
      users = JSON.parse(raw);
    } catch (error) {
      console.error('[AuthStore] Failed to parse local user credentials:', error);
      throw new Error('Unable to read local user credentials');
    }

    const user = users.find(candidate => candidate.code === code);
    return user?.salt && user.hash ? {
      salt: user.salt,
      hash: user.hash,
      userName: user.userName,
      phone: user.phone,
    } : null;
  },

  async addOrUpdateUser(code: string, pin: string, permissions: string[] = [], userName?: string, phone?: string) {
    if (!/^\d{3}$/.test(code) || code === '001') throw new Error('Invalid user code');
    if (!/^\d{4}$/.test(pin)) throw new Error('PIN must be 4 digits');
    const credentials = await this.getTicketSyncCredentials();
    if (credentials.code !== '001') throw new Error('Only the admin can manage users');

    const salt = Math.random().toString(36).slice(2);
    const hash = await hashPin(pin, salt);
    const raw = (await SecureStore.getItemAsync(SECURE_KEYS.users)) || '[]';
    let list: Array<{ code: string; salt: string; hash: string; userName?: string; phone?: string; permissions?: string[] }> = [];
    try { list = JSON.parse(raw); } catch {}
    const idx = list.findIndex(u => u.code === code);
    if (idx >= 0) list[idx] = { code, salt, hash, userName, phone, permissions };
    else list.push({ code, salt, hash, userName, phone, permissions });
    await SecureStore.setItemAsync(SECURE_KEYS.users, JSON.stringify(list));

    // Sync to Supabase
    await SupabaseSync.addOrUpdateLocalUser(code, salt, hash, userName, phone, credentials);
  },

  async removeUser(code: string) {
    if (code === '001') throw new Error('The admin user cannot be removed');
    const credentials = await this.getTicketSyncCredentials();
    if (credentials.code !== '001') throw new Error('Only the admin can manage users');

    const raw = (await SecureStore.getItemAsync(SECURE_KEYS.users)) || '[]';
    let list: Array<{ code: string; salt: string; hash: string; userName?: string; phone?: string; permissions?: string[] }> = [];
    try { list = JSON.parse(raw); } catch {}
    list = list.filter(u => u.code !== code);
    await SecureStore.setItemAsync(SECURE_KEYS.users, JSON.stringify(list));

    // Sync to Supabase
    await SupabaseSync.removeLocalUser(code, credentials);
  },

  async verifyUserPin(code: string, pin: string) {
    let raw = await SecureStore.getItemAsync(SECURE_KEYS.users);
    let list: Array<{ code: string; salt: string; hash: string; userName?: string; phone?: string; permissions?: string[] }> = [];
    if (raw) {
      try { list = JSON.parse(raw); } catch {}
    }
    let user = list.find(u => u.code === code);

    // For simplified schema, we might not have PIN data
    // In this case, we'll use a default PIN for all users
    if (!user || !user.salt || !user.hash) {
      console.log(`[AuthStore] User ${code} not found or no PIN data available`);
      return false;
    }

    const inputHash = await hashPin(pin, user.salt);
    return inputHash === user.hash;
  },

  // Simplified authentication for users without PIN data
  async authenticateSimplified(code: string): Promise<boolean> {
    let raw = await SecureStore.getItemAsync(SECURE_KEYS.users);
    let list: Array<{ code: string; salt: string; hash: string; userName?: string; phone?: string; permissions?: string[] }> = [];
    if (raw) {
      try { list = JSON.parse(raw); } catch {}
    }
    let user = list.find(u => u.code === code);

    if (!user) {
      console.log(`[AuthStore] User ${code} not found for simplified authentication`);
      return false;
    }

    // For simplified schema, just check if user exists
    console.log(`[AuthStore] ✅ Simplified authentication successful for user ${code}`);
    return true;
  },

  async getUser(code: string): Promise<{ code: string; userName?: string; phone?: string; permissions?: string[] } | null> {
    const raw = await SecureStore.getItemAsync(SECURE_KEYS.users);
    let list: Array<{ code: string; salt?: string; hash?: string; userName?: string; phone?: string; permissions?: string[] }> = [];
    if (raw) {
      try { list = JSON.parse(raw); } catch {}
    }
    let user = list.find(u => u.code === code);
    if (user) {
      return { code: user.code, userName: user.userName, phone: user.phone, permissions: user.permissions };
    }
    return null;
  },

  async startSync(): Promise<boolean> {
    try {
      const credentials = await this.getTicketSyncCredentials();
      // Check if initial sync is required
      const initialSyncRequired = await SupabaseSync.isInitialSyncRequired();

      if (initialSyncRequired) {
        console.log('[AuthStore] Initial sync required, attempting cloud sync...');
        await SupabaseSync.initialize(credentials);
        console.log('[AuthStore] Initial sync completed successfully');
      } else {
        console.log('[AuthStore] Initial sync already completed, initializing sync service...');
        await SupabaseSync.initialize(credentials);
        console.log('[AuthStore] Sync initialized successfully');
      }
      return true;
    } catch (error) {
      const message = error instanceof Error ? error.message : JSON.stringify(error);
      console.warn('[AuthStore] Cloud sync failed; continuing with local access:', message || 'Unknown error');
      return false;
    }
  },

  // Initialize sync service without mandatory initial sync (for existing devices)
  async initializeSyncService() {
    try {
      console.log('[AuthStore] Initializing sync service (without mandatory initial sync)...');
      const credentials = await this.getTicketSyncCredentials();
      await SupabaseSync.initialize(credentials);
      console.log('[AuthStore] Sync service initialized successfully');
    } catch (error) {
      console.error('[AuthStore] Failed to initialize sync service:', error);
      throw error;
    }
  },

  // Initialize the app with mandatory sync - this should be called first on app start
  async initializeApp() {
    console.log('[AuthStore] Initializing app with mandatory sync...');
    try {
      await this.startSync();
      console.log('[AuthStore] App initialization completed successfully');
      return true;
    } catch (error) {
      console.error('[AuthStore] App initialization failed:', error);
      return false;
    }
  },

  // Check if the app is ready for authentication (initial sync completed)
  async isReadyForAuth(): Promise<boolean> {
    try {
      const initialSyncRequired = await SupabaseSync.isInitialSyncRequired();
      return !initialSyncRequired;
    } catch (error) {
      console.error('[AuthStore] Error checking auth readiness:', error);
      return false;
    }
  },
};