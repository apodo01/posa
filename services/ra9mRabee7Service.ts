import {
  MonthlyAgenda,
  createEmptyMonthlyAgenda,
  isValidRa9mRabee7Number,
} from '@/models/Ra9mRabee7';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { authStore } from './auth/store';
import { CloudSync } from './cloudSync';

const STORAGE_KEY = 'ra9m_rabee7_numbers';

class Ra9mRabee7Service {
  private static instance: Ra9mRabee7Service;
  private cache: { [key: string]: MonthlyAgenda } = {};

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

  async getMonthlyAgenda(month: number, year: number): Promise<MonthlyAgenda> {
    const key = this.getMonthKey(month, year);
    let agenda: MonthlyAgenda;
    try {
      agenda = await this.loadLocalAgenda(key, month, year);
    } catch (error) {
      console.error('Error loading monthly agenda:', error);
      agenda = createEmptyMonthlyAgenda(month, year);
    }

    if (!(await CloudSync.isOnline())) {
      this.cache[key] = agenda;
      return agenda;
    }

    let cloudAgenda: MonthlyAgenda;
    try {
      cloudAgenda = (await CloudSync.getMonthlyAgenda(month, year)) ||
        createEmptyMonthlyAgenda(month, year);
    } catch (error) {
      console.error('[Ra9mRabee7Service] Failed to fetch monthly agenda from Supabase:', error);
      this.cache[key] = agenda;
      return agenda;
    }

    const merged = this.mergeAgendas(agenda, cloudAgenda);
    await this.storeAgenda(key, merged);

    if (this.hasUnsyncedNumbers(agenda, cloudAgenda)) {
      try {
        const saved = await CloudSync.saveMonthlyAgenda(merged);
        await this.storeAgenda(key, saved);
        return saved;
      } catch (error) {
        console.warn('[Ra9mRabee7Service] Agenda is saved locally; cloud sync will retry on a later fetch:', error);
      }
    }

    return merged;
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
    await AsyncStorage.setItem(`${STORAGE_KEY}_${key}`, JSON.stringify(agenda));
    this.cache[key] = agenda;
  }

  private async syncAgendaToCloud(key: string, agenda: MonthlyAgenda): Promise<void> {
    try {
      if (await CloudSync.isOnline()) {
        const savedAgenda = await CloudSync.saveMonthlyAgenda(agenda);
        await this.storeAgenda(key, savedAgenda);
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
      agenda.numbers = agenda.numbers.filter(n => n.date.slice(0, 10) !== dateKey);
      agenda.numbers.push({
        date: `${dateKey}T00:00:00`,
        number,
        addedBy: userCode,
        timestamp: Date.now()
      });
      agenda.numbers.sort((a, b) => new Date(a.date).getTime() - new Date(b.date).getTime());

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