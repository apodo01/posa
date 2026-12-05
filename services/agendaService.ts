import AsyncStorage from '@react-native-async-storage/async-storage';
import { AgendaSettings, BlockedDate } from '../models/AgendaSettings';
import { CloudSync } from './cloudSync';

const AGENDA_SETTINGS_KEY = 'agenda_settings';

const DEFAULT_SETTINGS: AgendaSettings = {
  workingHours: {
    start: "09:00",
    end: "18:00"
  },
  blockedDates: [],
  holidays: [],
  autoAdjustDates: true,
  nextDayStartsAt: "22:00"
};

class AgendaService {
  private settings: AgendaSettings = DEFAULT_SETTINGS;

  constructor() {
    this.loadSettings();
  }

  private async loadSettings() {
    try {
      const stored = await AsyncStorage.getItem(AGENDA_SETTINGS_KEY);
      if (stored) {
        this.settings = JSON.parse(stored);
      } else {
        await this.saveSettings(DEFAULT_SETTINGS);
      }
    } catch (error) {
      console.error('[AgendaService] Failed to load settings:', error);
    }
  }

  private async saveSettings(settings: AgendaSettings) {
    try {
      await AsyncStorage.setItem(AGENDA_SETTINGS_KEY, JSON.stringify(settings));
      this.settings = settings;
      
      if (await CloudSync.isOnline()) {
        // Sync to cloud (implement in cloudSync.ts)
        // await CloudSync.updateAgendaSettings(settings);
      }
    } catch (error) {
      console.error('[AgendaService] Failed to save settings:', error);
      throw error;
    }
  }

  async getSettings(): Promise<AgendaSettings> {
    return this.settings;
  }

  async updateWorkingHours(start: string, end: string) {
    const settings = { ...this.settings };
    settings.workingHours = { start, end };
    await this.saveSettings(settings);
  }

  async setNextDayStartTime(time: string) {
    const settings = { ...this.settings };
    settings.nextDayStartsAt = time;
    await this.saveSettings(settings);
  }

  async blockDate(date: string, reason: string, isRecurring: boolean = false) {
    const settings = { ...this.settings };
    const blocked: BlockedDate = { date, reason, isRecurring };
    settings.blockedDates = [...settings.blockedDates, blocked];
    await this.saveSettings(settings);
  }

  async unblockDate(date: string) {
    const settings = { ...this.settings };
    settings.blockedDates = settings.blockedDates.filter(d => d.date !== date);
    await this.saveSettings(settings);
  }

  async addHoliday(date: string) {
    const settings = { ...this.settings };
    settings.holidays = [...new Set([...settings.holidays, date])];
    await this.saveSettings(settings);
  }

  async removeHoliday(date: string) {
    const settings = { ...this.settings };
    settings.holidays = settings.holidays.filter(d => d !== date);
    await this.saveSettings(settings);
  }

  async setAutoAdjustDates(enabled: boolean) {
    const settings = { ...this.settings };
    settings.autoAdjustDates = enabled;
    await this.saveSettings(settings);
  }

  isWorkingHour(date: Date): boolean {
    const timeStr = date.toLocaleTimeString('en-US', { 
      hour: '2-digit', 
      minute: '2-digit', 
      hour12: false 
    });
    
    return timeStr >= this.settings.workingHours.start && 
           timeStr <= this.settings.workingHours.end;
  }

  isBlockedDay(date: Date): boolean {
    // Use local date components to avoid UTC shifting
    const localDateStr = [
      date.getFullYear(),
      String(date.getMonth() + 1).padStart(2, '0'),
      String(date.getDate()).padStart(2, '0'),
    ].join('-');
    const dayOfWeek = date.getDay();

    // Check if it's Sunday (0)
    if (dayOfWeek === 0) return true;

    // Helper to normalize date strings to YYYY-MM-DD format
    const normalizeDateStr = (dateStr: string): string => {
      // If it's already YYYY-MM-DD format, return as-is
      if (/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) {
        return dateStr;
      }
      // If it's ISO format, extract date part
      if (dateStr.includes('T')) {
        return dateStr.split('T')[0];
      }
      // Try to parse as date and format
      try {
        const parsed = new Date(dateStr);
        if (!isNaN(parsed.getTime())) {
          return [
            parsed.getFullYear(),
            String(parsed.getMonth() + 1).padStart(2, '0'),
            String(parsed.getDate()).padStart(2, '0'),
          ].join('-');
        }
      } catch {}
      return dateStr; // Return as-is if can't parse
    };

    // Check if it's a holiday (normalize stored dates for comparison)
    if (this.settings.holidays.some(holiday => normalizeDateStr(holiday) === localDateStr)) return true;

    // Check if it's manually blocked
    return this.settings.blockedDates.some(blocked => {
      if (blocked.isRecurring) {
        // For recurring blocks, compare day of week
        const blockedDate = new Date(blocked.date);
        return blockedDate.getDay() === dayOfWeek;
      }
      return normalizeDateStr(blocked.date) === localDateStr;
    });
  }

  getNextWorkingDate(date: Date): Date {
    const nextDate = new Date(date);
    
    // Keep incrementing the date until we find a working day
    while (this.isBlockedDay(nextDate)) {
      nextDate.setDate(nextDate.getDate() + 1);
    }
    
    // If time is after nextDayStartsAt, move to next working day
    const timeStr = nextDate.toLocaleTimeString('en-US', {
      hour: '2-digit',
      minute: '2-digit',
      hour12: false
    });
    
    if (timeStr >= this.settings.nextDayStartsAt) {
      nextDate.setDate(nextDate.getDate() + 1);
      // Recursively check next day in case it's blocked
      return this.getNextWorkingDate(nextDate);
    }
    
    return nextDate;
  }

  adjustDateForTicket(date: Date): Date {
    if (!this.settings.autoAdjustDates) return date;
    
    // If it's a blocked day or after nextDayStartsAt, get next working date
    if (this.isBlockedDay(date) || !this.isWorkingHour(date)) {
      return this.getNextWorkingDate(date);
    }
    
    return date;
  }
}

export const agendaService = new AgendaService();