import {
  MonthlyAgenda,
  createEmptyMonthlyAgenda,
  isValidRa9mRabee7Number,
} from '@/models/Ra9mRabee7';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { authStore } from './auth/store';
import { CloudSync, type AgendaRealtimeChange } from './cloudSync';

const STORAGE_KEY = 'ra9m_rabee7_numbers';
const REMOTE_SNAPSHOT_KEY = 'ra9m_rabee7_remote_snapshot_';
const DIRTY_MONTH_KEY = 'ra9m_rabee7_dirty_month_';
const PENDING_DATES_KEY = 'ra9m_rabee7_pending_dates_';
const CLOUD_TIMEOUT_MS = 10000;

class AgendaTimeoutError extends Error {
  constructor() {
    super('Agenda cloud request timed out');
    this.name = 'AgendaTimeoutError';
  }
}

// Release the timer when the request finishes before the deadline.
function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout>;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new AgendaTimeoutError()), ms);
  });
  return Promise.race([promise, timeout]).finally(() => clearTimeout(timer));
}

class Ra9mRabee7Service {
  private static instance: Ra9mRabee7Service;
  private cache: { [key: string]: MonthlyAgenda } = {};
  private revisions = new Map<string, number>();
  private writeQueues = new Map<string, Promise<void>>();
  private revalidating = new Map<string, Promise<MonthlyAgenda>>();
  private localLoads = new Map<string, Promise<MonthlyAgenda>>();
  private pendingWrites = new Map<string, Promise<void>>();
  private cloudWrites = new Map<string, Promise<void>>();
  private retries = new Map<string, { timer: ReturnType<typeof setTimeout> }>();
  private listeners = new Set<(agenda: MonthlyAgenda) => void>();

  private scheduleRefreshRetry(key: string, month: number, year: number): void {
    if (this.retries.has(key)) return;
    const delay = 30000;
    const timer = setTimeout(() => {
      this.retries.delete(key);
      void this.getMonthlyAgenda(month, year, { forceRefresh: true }).catch(error => {
        console.warn('[Ra9mRabee7Service] Agenda retry failed:', error instanceof Error ? error.message : String(error));
      });
    }, delay);
    this.retries.set(key, { timer });
  }

  private cancelRefreshRetry(key: string): void {
    const retry = this.retries.get(key);
    if (retry) clearTimeout(retry.timer);
    this.retries.delete(key);
  }

  subscribe(listener: (agenda: MonthlyAgenda) => void): () => void {
    this.listeners.add(listener);
    return () => { this.listeners.delete(listener); };
  }

  private constructor() {}

  // Debug method to check storage
  async debugStorage() {
    try {
      const keys = await AsyncStorage.getAllKeys();
      const ra9mKeys = keys.filter(k => k.startsWith(STORAGE_KEY));
      for (const key of ra9mKeys) {
        const data = await AsyncStorage.getItem(key);
        console.log('Storage key:', key, 'Data:', data);
      }
    } catch (error) {
      console.error('Debug storage error:', error);
    }
  }

  static getInstance(): Ra9mRabee7Service {
    if (!Ra9mRabee7Service.instance) {
      Ra9mRabee7Service.instance = new Ra9mRabee7Service();
    }
    return Ra9mRabee7Service.instance;
  }

  private getMonthKey(month: number, year: number): string {
    return `${year}-${month.toString().padStart(2, '0')}`;
  }

  private getSnapshotKey(monthKey: string): string {
    return `${REMOTE_SNAPSHOT_KEY}${monthKey}`;
  }

  private getDirtyMonthKey(monthKey: string): string {
    return `${DIRTY_MONTH_KEY}${monthKey}`;
  }

  private async pendingDates(key: string): Promise<Set<string> | null> {
    await this.pendingWrites.get(key);
    const raw = await AsyncStorage.getItem(`${PENDING_DATES_KEY}${key}`);
    if (!raw) return null;
    const dates: unknown = JSON.parse(raw);
    return Array.isArray(dates) ? new Set(dates.filter((date): date is string => typeof date === 'string')) : null;
  }

  private writePendingDates(key: string, update: (dates: Set<string> | null) => Set<string>): Promise<void> {
    const previous = this.pendingWrites.get(key) ?? Promise.resolve();
    const write = previous.catch(() => {}).then(async () => {
      const storageKey = `${PENDING_DATES_KEY}${key}`;
      const raw = await AsyncStorage.getItem(storageKey);
      const dates = raw ? new Set<string>(JSON.parse(raw)) : null;
      await AsyncStorage.setItem(storageKey, JSON.stringify([...update(dates)]));
    });
    this.pendingWrites.set(key, write);
    void write.finally(() => {
      if (this.pendingWrites.get(key) === write) this.pendingWrites.delete(key);
    }).catch(() => {});
    return write;
  }

  private async pendingAgenda(key: string, agenda: MonthlyAgenda): Promise<MonthlyAgenda> {
    const dates = await this.pendingDates(key);
    return { ...agenda, numbers: dates ? agenda.numbers.filter(n => dates.has(n.date.slice(0, 10))) : agenda.numbers };
  }

  private getSnapshotValue(agenda: MonthlyAgenda): string {
    const contents = [...agenda.numbers]
      .map(number => `${number.date.slice(0, 10)}:${number.number}`)
      .sort()
      .join('|');
    return `v2:${contents}`;
  }

  private getRevision(key: string): number {
    return this.revisions.get(key) ?? 0;
  }

  private markChanged(key: string): void {
    this.revisions.set(key, this.getRevision(key) + 1);
  }

  private getDateKey(date: Date): string {
    return [
      date.getFullYear(),
      String(date.getMonth() + 1).padStart(2, '0'),
      String(date.getDate()).padStart(2, '0'),
    ].join('-');
  }

  private async loadLocalAgenda(key: string, month: number, year: number): Promise<MonthlyAgenda> {
    if (this.cache[key]) return this.cache[key];
    const pending = this.localLoads.get(key);
    if (pending) return pending;
    const load = (async () => {
      const storedData = await AsyncStorage.getItem(`${STORAGE_KEY}_${key}`);
      const agenda = storedData
        ? JSON.parse(storedData) as MonthlyAgenda
        : createEmptyMonthlyAgenda(month, year);
      // A missing month is not an initialized empty month.
      if (storedData) this.cache[key] = agenda;
      return agenda;
    })();
    this.localLoads.set(key, load);
    try { return await load; } finally {
      if (this.localLoads.get(key) === load) this.localLoads.delete(key);
    }
  }

  async getMonthlyAgenda(
    month: number,
    year: number,
    options: { forceRefresh?: boolean } = {},
  ): Promise<MonthlyAgenda> {
    const key = this.getMonthKey(month, year);
    const startingRevision = this.getRevision(key);
    let agenda: MonthlyAgenda;
    try {
      agenda = await this.loadLocalAgenda(key, month, year);
    } catch (error) {
      console.error('Error loading monthly agenda:', error);
      agenda = createEmptyMonthlyAgenda(month, year);
    }
    if (!Array.isArray(agenda.numbers)) {
      agenda = { ...agenda, numbers: [] };
    }

    const [hasRemoteSnapshot, hasLocalChanges] = await Promise.all([
      AsyncStorage.getItem(this.getSnapshotKey(key)),
      AsyncStorage.getItem(this.getDirtyMonthKey(key)),
    ]);
    if (!options.forceRefresh && this.cache[key] &&
        hasRemoteSnapshot === this.getSnapshotValue(agenda) && hasLocalChanges !== '1') {
      return agenda;
    }

    const refresh = () => {
      const existing = this.revalidating.get(key);
      if (existing) return existing;
      const request = this.revalidateAgendaWithCloud(key, month, year, agenda, startingRevision);
      this.revalidating.set(key, request);
      void request.finally(() => {
        if (this.revalidating.get(key) === request) this.revalidating.delete(key);
      }).catch(() => {});
      return request;
    };

    // Bootstrap a missing month once. Existing months are returned locally
    // while the refresh runs and publishes any changes to local listeners.
    if (options.forceRefresh || !this.cache[key]) return refresh();
    void refresh().catch(error => console.warn('[Ra9mRabee7Service] Background agenda refresh failed:', error));
    return agenda;
  }

  private async revalidateAgendaWithCloud(
    key: string,
    month: number,
    year: number,
    agenda: MonthlyAgenda,
    startingRevision: number,
  ): Promise<MonthlyAgenda> {
    const online = await withTimeout(CloudSync.isOnline(), CLOUD_TIMEOUT_MS).catch(error => {
      if (error instanceof AgendaTimeoutError) this.scheduleRefreshRetry(key, month, year);
      return false;
    });
    if (!online) {
      // Only cache agendas that came from storage; never cache the
      // empty fallback, or corrupt/missing data would shadow real data.
      return this.cache[key] ?? agenda;
    }

    let cloudAgenda: MonthlyAgenda;
    try {
      cloudAgenda = (await withTimeout(CloudSync.getMonthlyAgenda(month, year), CLOUD_TIMEOUT_MS)) ||
        createEmptyMonthlyAgenda(month, year);
    } catch (error) {
      if (error instanceof AgendaTimeoutError) {
        this.scheduleRefreshRetry(key, month, year);
      } else {
        console.warn('[Ra9mRabee7Service] Cloud agenda unavailable:', error instanceof Error ? error.message : String(error));
      }
      return this.cache[key] ?? agenda;
    }
    this.cancelRefreshRetry(key);

    const dirty = await AsyncStorage.getItem(this.getDirtyMonthKey(key)) === '1';
    const pending = dirty ? await this.pendingDates(key) : null;
    const revisionBeforeMerge = this.getRevision(key);
    const baseAgenda = this.cache[key] ?? agenda;
    const merged = dirty || revisionBeforeMerge !== startingRevision
      ? this.mergePendingAgenda(cloudAgenda, baseAgenda, pending)
      : cloudAgenda;
    await this.storeAgenda(key, merged);
    if (this.getRevision(key) !== revisionBeforeMerge) {
      await AsyncStorage.setItem(this.getDirtyMonthKey(key), '1');
      return this.cache[key] ?? merged;
    }

    if (revisionBeforeMerge !== startingRevision) {
      await AsyncStorage.setItem(this.getDirtyMonthKey(key), '1');
      return this.cache[key] ?? merged;
    }

    if (dirty && this.hasUnsyncedNumbers(baseAgenda, cloudAgenda)) {
      await this.syncAgendaToCloud(key, merged);
      return this.cache[key] ?? merged;
    }
    await this.markSyncedIfUnchanged(key, revisionBeforeMerge);

    return merged;
  }

  async applyRealtimeChange(change: AgendaRealtimeChange): Promise<MonthlyAgenda | null> {
    const dateKey = change.date?.slice(0, 10);
    const match = dateKey?.match(/^(\d{4})-(\d{2})-(\d{2})$/);
    if (!match) return null;

    const year = Number(match[1]);
    const month = Number(match[2]);
    const day = Number(match[3]);
    if (month < 1 || month > 12 || day < 1 || day > 31) return null;

    const dayDate = new Date(year, month - 1, day);
    if (dayDate.getFullYear() !== year || dayDate.getMonth() !== month - 1 ||
        dayDate.getDate() !== day) return null;
    if (change.eventType !== 'DELETE' &&
        (dayDate.getDay() === 0 || !change.number || !isValidRa9mRabee7Number(change.number))) return null;

    const key = this.getMonthKey(month, year);
    const agenda = await this.loadLocalAgenda(key, month, year);
    this.markChanged(key);
    agenda.numbers = agenda.numbers.filter(number => number.date.slice(0, 10) !== dateKey);

    if (change.eventType !== 'DELETE' && change.number && isValidRa9mRabee7Number(change.number)) {
      agenda.numbers.push({
        date: `${dateKey}T00:00:00`,
        number: change.number,
        timestamp: Date.now(),
      });
      agenda.numbers.sort((a, b) => a.date.localeCompare(b.date));
    }

    await this.storeAgenda(key, agenda);
    const snapshotKey = this.getSnapshotKey(key);
    const snapshot = await AsyncStorage.getItem(snapshotKey);
    if (snapshot?.startsWith('v2:')) {
      await AsyncStorage.setItem(snapshotKey, this.getSnapshotValue(agenda));
    }
    return agenda;
  }

  private hasUnsyncedNumbers(localAgenda: MonthlyAgenda, cloudAgenda: MonthlyAgenda): boolean {
    const cloudNumbers = new Map(
      cloudAgenda.numbers.map(number => [number.date.slice(0, 10), number.number]),
    );
    return localAgenda.numbers.some(
      number => cloudNumbers.get(number.date.slice(0, 10)) !== number.number,
    );
  }

  private mergePendingAgenda(cloud: MonthlyAgenda, local: MonthlyAgenda, pending: Set<string> | null): MonthlyAgenda {
    const numbers = new Map(cloud.numbers.map(number => [number.date.slice(0, 10), number]));
    for (const number of local.numbers) {
      const date = number.date.slice(0, 10);
      // Older installations only recorded a dirty month, so retain all
      // local entries until that month has been synchronized.
      if (!pending || pending.has(date)) numbers.set(date, number);
    }
    return { ...cloud, numbers: [...numbers.values()].sort((a, b) => a.date.localeCompare(b.date)) };
  }

  private async storeAgenda(key: string, agenda: MonthlyAgenda): Promise<void> {
    this.cache[key] = agenda;
    const storageKey = `${STORAGE_KEY}_${key}`;
    const serialized = JSON.stringify(agenda);
    const previousWrite = this.writeQueues.get(key) ?? Promise.resolve();
    const currentWrite = previousWrite
      .catch(() => undefined)
      .then(() => AsyncStorage.setItem(storageKey, serialized));
    this.writeQueues.set(key, currentWrite);
    try {
      await currentWrite;
      for (const listener of this.listeners) {
        try { listener({ ...agenda, numbers: [...agenda.numbers] }); }
        catch (error) { console.warn('[Ra9mRabee7Service] Agenda listener failed:', error); }
      }
    } finally {
      if (this.writeQueues.get(key) === currentWrite) this.writeQueues.delete(key);
    }
  }

  private async markSyncedIfUnchanged(key: string, revision: number): Promise<void> {
    if (this.getRevision(key) !== revision) return;
    const agenda = this.cache[key];
    if (!agenda) return;
    await AsyncStorage.setItem(this.getSnapshotKey(key), this.getSnapshotValue(agenda));
    if (this.getRevision(key) !== revision) {
      await AsyncStorage.removeItem(this.getSnapshotKey(key));
      await AsyncStorage.setItem(this.getDirtyMonthKey(key), '1');
      return;
    }
    await this.writePendingDates(key, () => new Set());
    if (this.getRevision(key) !== revision) {
      await AsyncStorage.setItem(this.getDirtyMonthKey(key), '1');
      return;
    }
    await AsyncStorage.removeItem(this.getDirtyMonthKey(key));
    if (this.getRevision(key) !== revision) {
      await AsyncStorage.setItem(this.getDirtyMonthKey(key), '1');
    }
  }

  private syncAgendaToCloud(key: string, agenda: MonthlyAgenda): Promise<void> {
    const previous = this.cloudWrites.get(key) ?? Promise.resolve();
    const write = previous.catch(() => {}).then(async () => {
      try {
        if (!(await withTimeout(CloudSync.isOnline(), CLOUD_TIMEOUT_MS).catch(() => false))) return;
        const revision = this.getRevision(key);
        const latest = this.cache[key] ?? agenda;
        const outgoing = await this.pendingAgenda(key, latest);
        await withTimeout(CloudSync.saveMonthlyAgenda(outgoing), CLOUD_TIMEOUT_MS);
        await this.markSyncedIfUnchanged(key, revision);
      } catch (error) {
        if (!(error instanceof AgendaTimeoutError)) {
          console.warn('[Ra9mRabee7Service] Number saved locally; cloud sync will retry on a later fetch:',
            error instanceof Error ? error.message : String(error));
        }
      }
    });
    this.cloudWrites.set(key, write);
    void write.finally(() => {
      if (this.cloudWrites.get(key) === write) this.cloudWrites.delete(key);
    }).catch(() => {});
    return write;
  }

  async addNumber(date: Date, number: string): Promise<boolean> {
    const session = authStore.getSession();
    if (session.code !== '001') {
      console.error('[Ra9mRabee7Service] Only admin 001 can add agenda numbers.');
      return false;
    }
    if (!Number.isFinite(date.getTime()) || date.getDay() === 0 || !isValidRa9mRabee7Number(number)) {
      console.error('[Ra9mRabee7Service] Cannot save an invalid agenda date or number.');
      return false;
    }
    const userCode = session.code;
    console.log('Adding number:', {
      date: date.toISOString(),
      number,
      addedBy: userCode,
    });
    
    const month = date.getMonth() + 1;
    const year = date.getFullYear();
    const key = this.getMonthKey(month, year);

    try {
      const agenda = await this.loadLocalAgenda(key, month, year);
      const dateKey = this.getDateKey(date);
      this.markChanged(key);
      agenda.numbers = agenda.numbers.filter(n => n.date.slice(0, 10) !== dateKey);
      agenda.numbers.push({
        date: `${dateKey}T00:00:00`,
        number,
        addedBy: userCode,
        timestamp: Date.now()
      });
      agenda.numbers.sort((a, b) => new Date(a.date).getTime() - new Date(b.date).getTime());

      const wasDirty = await AsyncStorage.getItem(this.getDirtyMonthKey(key)) === '1';
      await this.writePendingDates(key, dates => {
        const updated = dates ?? new Set(wasDirty ? agenda.numbers.map(n => n.date.slice(0, 10)) : []);
        updated.add(dateKey);
        return updated;
      });
      await AsyncStorage.setItem(this.getDirtyMonthKey(key), '1');
      await this.storeAgenda(key, agenda);
      void this.syncAgendaToCloud(key, agenda);
      return true;
    } catch (error) {
      console.error('Error adding number:', error);
      return false;
    }
  }

  async searchNumbers(searchQuery: string): Promise<{ date: string; number: string; }[]> {
    try {
      // Get all keys from storage
      const keys = await AsyncStorage.getAllKeys();
      const ra9mKeys = keys.filter(k => k.startsWith(STORAGE_KEY));
      
      const results: { date: string; number: string; }[] = [];
      
      // Search through all months
      for (const key of ra9mKeys) {
        const data = await AsyncStorage.getItem(key);
        if (data) {
          const agenda = JSON.parse(data) as MonthlyAgenda;
          const matches = agenda.numbers.filter(n => n.number.includes(searchQuery));
          results.push(...matches.map(m => ({ date: m.date, number: m.number })));
        }
      }
      
      // Sort by date descending (most recent first)
      return results.sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime());
    } catch (error) {
      console.error('Error searching numbers:', error);
      return [];
    }
  }

  async getMostRecentNumber(): Promise<{ date: string; number: string; timestamp?: number } | null> {
    const numbers: Array<{ date: string; number: string; timestamp?: number }> = [];
    try {
      const keys = await AsyncStorage.getAllKeys();
      const agendaKeys = keys.filter(key => key.startsWith(`${STORAGE_KEY}_`));
      const storedAgendas = await AsyncStorage.multiGet(agendaKeys);
      for (const [, value] of storedAgendas) {
        if (!value) continue;
        try {
          const agenda = JSON.parse(value) as MonthlyAgenda;
          numbers.push(...(agenda.numbers ?? []));
        } catch (error) {
          console.warn('[Ra9mRabee7Service] Skipping invalid stored agenda:', error);
        }
      }

    } catch (error) {
      console.error('[Ra9mRabee7Service] Failed to load latest agenda number:', error);
    }

    return numbers
      .filter(entry => /^\d{3}$/.test(entry.number) && Number.isFinite(new Date(entry.date).getTime()))
      .sort((a, b) => {
        const addedDifference = (b.timestamp ?? 0) - (a.timestamp ?? 0);
        return addedDifference || new Date(b.date).getTime() - new Date(a.date).getTime();
      })[0] ?? null;
  }

  async syncPendingAgendas(): Promise<void> {
    try {
      const keys = await AsyncStorage.getAllKeys();
      const dirtyKeys = keys.filter(key => key.startsWith(DIRTY_MONTH_KEY));
      for (const dirtyKey of dirtyKeys) {
        const monthKey = dirtyKey.slice(DIRTY_MONTH_KEY.length);
        const match = monthKey.match(/^(\d{4})-(\d{2})$/);
        if (!match) continue;
        await this.getMonthlyAgenda(Number(match[2]), Number(match[1]), { forceRefresh: true });
      }
    } catch (error) {
      console.error('[Ra9mRabee7Service] Failed to sync pending agenda months:', error);
    }
  }

  async clearMonth(month: number, year: number): Promise<boolean> {
    const key = this.getMonthKey(month, year);
    this.cancelRefreshRetry(key);
    try {
      await AsyncStorage.removeItem(`${STORAGE_KEY}_${key}`);
      delete this.cache[key];
      return true;
    } catch (error) {
      console.error('Error clearing month:', error);
      return false;
    }
  }
}

export const ra9mRabee7Service = Ra9mRabee7Service.getInstance();
