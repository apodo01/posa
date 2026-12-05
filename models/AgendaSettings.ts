export interface WorkingHours {
  start: string; // Format: "HH:mm" e.g., "22:00"
  end: string;   // Format: "HH:mm" e.g., "18:00"
}

export interface BlockedDate {
  date: string;  // ISO date string
  reason: string;
  isRecurring: boolean; // For weekly blocks like Sundays
}

export interface AgendaSettings {
  workingHours: WorkingHours;
  blockedDates: BlockedDate[];
  holidays: string[]; // ISO date strings
  autoAdjustDates: boolean;
  nextDayStartsAt: string; // "HH:mm" format
}
