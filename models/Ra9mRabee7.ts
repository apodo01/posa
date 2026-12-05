export interface Ra9mRabee7 {
  date: string;      // ISO date string
  number: string;    // 3-digit winning number
  addedBy?: string;  // Local-only metadata
  timestamp?: number; // Local-only metadata
}

export interface MonthlyAgenda {
  month: number;     // 1-12
  year: number;
  numbers: Ra9mRabee7[];
}

export function isValidRa9mRabee7Number(number: string): boolean {
  return /^\d{3}$/.test(number);
}

export function createEmptyMonthlyAgenda(month: number, year: number): MonthlyAgenda {
  return {
    month,
    year,
    numbers: []
  };
}
