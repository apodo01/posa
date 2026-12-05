import { MonthlyAgenda, createEmptyMonthlyAgenda } from '@/models/Ra9mRabee7';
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

  async getMonthlyAgenda(month: number, year: number): Promise<MonthlyAgenda> {
    const key = this.getMonthKey(month, year);
    let localAgenda: MonthlyAgenda | null = this.cache[key] || null;
    try {
      if (!localAgenda) {
        const storedData = await AsyncStorage.getItem(`${STORAGE_KEY}_${key}`);
        if (storedData) {
          localAgenda = JSON.parse(storedData) as MonthlyAgenda;
        }
      }
    } catch (error) {
      console.error('Error loading monthly agenda:', error);
    }

    const agenda = localAgenda || createEmptyMonthlyAgenda(month, year);
    if (await CloudSync.isOnline()) {
      try {
        const cloudAgenda = await CloudSync.getMonthlyAgenda(month, year);
        if (cloudAgenda) {
          const merged = this.mergeAgendas(agenda, cloudAgenda);
          await this.storeAgenda(key, merged);
          return merged;
        }

        if (agenda.numbers.length > 0) {
          const saved = await CloudSync.saveMonthlyAgenda(agenda);
          await this.storeAgenda(key, saved);
          return saved;
        }
      } catch (error) {
        console.error('[Ra9mRabee7Service] Failed to sync monthly agenda from Supabase:', error);
      }
    }

    this.cache[key] = agenda;
    return agenda;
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

  async addNumber(date: Date, number: string): Promise<boolean> {
    const session = authStore.getSession();
    if (session.code !== '001') {
      console.error('[Ra9mRabee7Service] Only admin 001 can add agenda numbers.');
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
      const agenda = await this.getMonthlyAgenda(month, year);
      
      // Remove any existing number for this date
      const targetDay = date.getDate();
      const targetMonth = date.getMonth();
      const targetYear = date.getFullYear();
      
      agenda.numbers = agenda.numbers.filter(n => {
        const storedDate = new Date(n.date);
        return storedDate.getDate() !== targetDay || 
               storedDate.getMonth() !== targetMonth ||
               storedDate.getFullYear() !== targetYear;
      });

      // Add new number
      // Use local date instead of UTC for consistency with ticket dates
      const normalizedDate = new Date(targetYear, targetMonth, targetDay);
      
      agenda.numbers.push({
        // Store date in local ISO format for consistency with tickets
        date: normalizedDate.getFullYear() + '-' + 
              String(normalizedDate.getMonth() + 1).padStart(2, '0') + '-' + 
              String(normalizedDate.getDate()).padStart(2, '0') + 'T' + 
              String(normalizedDate.getHours()).padStart(2, '0') + ':' + 
              String(normalizedDate.getMinutes()).padStart(2, '0') + ':' + 
              String(normalizedDate.getSeconds()).padStart(2, '0'),
        number,
        addedBy: userCode,
        timestamp: Date.now()
      });
      
      // Sort numbers by date for consistency
      agenda.numbers.sort((a, b) => new Date(a.date).getTime() - new Date(b.date).getTime());

      // Save to storage
      await this.storeAgenda(key, agenda);

      if (await CloudSync.isOnline()) {
        const savedAgenda = await CloudSync.saveMonthlyAgenda(agenda);
        await this.storeAgenda(key, savedAgenda);
      }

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