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
const CLOUD_TIMEOUT_MS = 10000;

// Network calls in this service have no built-in timeout; on a flaky
// connection they can hang forever and leave callers (agenda screen,
// daily-list winning number) stuck in a loading state.
function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
  return Promise.race([
    promise,
    new Promise<never>((_, reject) =>
      setTimeout(() => reject(new Error('Agenda cloud request timed out')), ms)
    ),
  ]);
}

class Ra9mRabee7Service {
  private static instance: Ra9mRabee7Service;
  private cache: { [key: string]: MonthlyAgenda } = {};
  private revisions = new Map<string, number>();
  private writeQueues = new Map<string, Promise<void>>();
  private revalidating = new Set<string>();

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
    const cachedAgenda = this.cache[key];
    if (cachedAgenda) return cachedAgenda;

    const storedData = await AsyncStorage.getItem(`${STORAGE_KEY}_${key}`);
    const agenda = storedData
      ? JSON.parse(storedData) as MonthlyAgenda
      : createEmptyMonthlyAgenda(month, year);
    this.cache[key] = agenda;
    return agenda;
  }

  async getMonthlyAgenda(
    month: number,
    year: number,
    options: { forceRefresh?: boolean } = {},
  ): Promise<MonthlyAgenda> {
    const key = this.getMonthKey(month, year);
    const startingRevision = this.getRevision(key);
    let agenda: MonthlyAgenda;
    let localLoaded = true;
    try {
      agenda = await this.loadLocalAgenda(key, month, year);
    } catch (error) {
      console.error('Error loading monthly agenda:', error);
      agenda = createEmptyMonthlyAgenda(month, year);
      localLoaded = false;
    }
    if (!Array.isArray(agenda.numbers)) {
      agenda = { ...agenda, numbers: [] };
    }

    const [hasRemoteSnapshot, hasLocalChanges] = await Promise.all([
      AsyncStorage.getItem(this.getSnapshotKey(key)),
      AsyncStorage.getItem(this.getDirtyMonthKey(key)),
    ]);
    if (!options.forceRefresh && hasRemoteSnapshot === this.getSnapshotValue(agenda) && hasLocalChanges !== '1') {
      return agenda;
    }

    if (options.forceRefresh) {
      return this.revalidateAgendaWithCloud(key, month, year, agenda, startingRevision, localLoaded);
    }

    // Local-first: return the local agenda immediately and revalidate
    // against the cloud in the background. Realtime changes and the next
    // fetch pick up anything the merge brings in.
    if (!this.revalidating.has(key)) {
      this.revalidating.add(key);
      void this.revalidateAgendaWithCloud(key, month, year, agenda, startingRevision, localLoaded)
        .catch(error => console.warn('[Ra9mRabee7Service] Background agenda revalidation failed:', error))
        .finally(() => this.revalidating.delete(key));
    }
    return agenda;
  }

  private async revalidateAgendaWithCloud(
    key: string,
    month: number,
    year: number,
    agenda: MonthlyAgenda,
    startingRevision: number,
    localLoaded: boolean,
  ): Promise<MonthlyAgenda> {
    const online = await withTimeout(CloudSync.isOnline(), CLOUD_TIMEOUT_MS).catch(() => false);
    if (!online) {
      // Only cache agendas that came from storage; never cache the
      // empty fallback, or corrupt/missing data would shadow real data.
      if (localLoaded) this.cache[key] = agenda;
      return agenda;
    }

    let cloudAgenda: MonthlyAgenda;
    try {
      cloudAgenda = (await withTimeout(CloudSync.getMonthlyAgenda(month, year), CLOUD_TIMEOUT_MS)) ||
        createEmptyMonthlyAgenda(month, year);
    } catch (error) {
      console.error('[Ra9mRabee7Service] Failed to fetch monthly agenda from Supabase:', error);
      if (localLoaded) this.cache[key] = agenda;
      return agenda;
    }

    const revisionBeforeMerge = this.getRevision(key);
    const latestLocalAgenda = this.cache[key] ?? agenda;
    const baseAgenda = revisionBeforeMerge === startingRevision ? agenda : latestLocalAgenda;
    const merged = this.mergeAgendas(baseAgenda, cloudAgenda);
    await this.storeAgenda(key, merged);
    if (this.getRevision(key) !== revisionBeforeMerge) {
      await AsyncStorage.setItem(this.getDirtyMonthKey(key), '1');
      return this.cache[key] ?? merged;
    }

    if (this.hasUnsyncedNumbers(baseAgenda, cloudAgenda)) {
      try {
        const saveRevision = this.getRevision(key);
        const saved = await withTimeout(CloudSync.saveMonthlyAgenda(merged), CLOUD_TIMEOUT_MS);
        if (this.getRevision(key) !== saveRevision) {
          await AsyncStorage.setItem(this.getDirtyMonthKey(key), '1');
          return this.cache[key] ?? merged;
        }
        await this.storeAgenda(key, saved);
        await this.markSyncedIfUnchanged(key, saveRevision);
        if (this.getRevision(key) !== saveRevision) return this.cache[key] ?? saved;
        return saved;
      } catch (error) {
        await AsyncStorage.removeItem(this.getSnapshotKey(key));
        console.warn('[Ra9mRabee7Service] Agenda is saved locally; cloud sync will retry on a later fetch:', error);
      }
    } else {
      await this.markSyncedIfUnchanged(key, revisionBeforeMerge);
      if (this.getRevision(key) !== revisionBeforeMerge) return this.cache[key] ?? merged;
    }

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

  private mergeAgendas(first: MonthlyAgenda, second: MonthlyAgenda): MonthlyAgenda {
    const numbersByDate = new Map<string, MonthlyAgenda['numbers'][number]>();
    for (const number of [...first.numbers, ...second.numbers]) {
      const dateKey = number.date.slice(0, 10);
      const current = numbersByDate.get(dateKey);
      if (!current || (number.timestamp ?? 0) >= (current.timestamp ?? 0)) {
        numbersByDate.set(dateKey, number);
      }
    }
    return {
      month: first.month,
      year: first.year,
      numbers: [...numbersByDate.values()].sort((a, b) => a.date.localeCompare(b.date)),
    };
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
    await AsyncStorage.removeItem(this.getDirtyMonthKey(key));
    if (this.getRevision(key) !== revision) {
      await AsyncStorage.setItem(this.getDirtyMonthKey(key), '1');
    }
  }

  private async syncAgendaToCloud(key: string, agenda: MonthlyAgenda): Promise<void> {
    try {
      if (await withTimeout(CloudSync.isOnline(), CLOUD_TIMEOUT_MS).catch(() => false)) {
        const syncRevision = this.getRevision(key);
        const savedAgenda = await withTimeout(CloudSync.saveMonthlyAgenda(agenda), CLOUD_TIMEOUT_MS);
        if (this.getRevision(key) !== syncRevision) return;
        await this.storeAgenda(key, savedAgenda);
        await this.markSyncedIfUnchanged(key, syncRevision);
      }
    } catch (error) {
      console.warn('[Ra9mRabee7Service] Number saved locally; cloud sync will retry on a later fetch:', error);
    }
  }

  async addNumber(date: Date, number: string): Promise<boolean> {
    const session = authStore.getSession();
    if (session.code !== '001') {
      console.error('[Ra9mRabee7Service] Only admin 001 can add agenda numbers.');
      return false;
    }
    if (!Number.isFinite(date.getTime()) || !isValidRa9mRabee7Number(number)) {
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

      await this.storeAgenda(key, agenda);
      await AsyncStorage.setItem(this.getDirtyMonthKey(key), '1');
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
