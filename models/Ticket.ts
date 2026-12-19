/**
 * Ticket model definition
 * 
 * Represents a ticket in the POS system with:
 * - ticketId: unique identifier
 * - date: date of creation
 * - time: time of creation
 * - userName: name of the user/sealer
 * - code: code information
 * - phone: phone number
 * - items: array of ticket items (number and price)
 * - numbers: array of numbers (legacy)
 * - prices: array of prices (legacy)
 * - total: total price
 * - timestamp: creation timestamp
 */

export interface TicketItem {
  number: string;
  price: number;
}

export interface GroupedTicketItem {
  numbers: string[];
  price: number;
}

export interface Ticket {
  ticketId: string;
  date: string;
  /**
   * Optional end date (DD/MM/YYYY) for "tirage" tickets that repeat the same
   * numbers on every working day from `date` to `dateTo` (Sundays excluded).
   * Absent/undefined means a single-day ticket.
   */
  dateTo?: string;
  time: string;
  userName: string;
  code?: string;
  phone?: string;
  items?: TicketItem[];
  numbers: string[]; 
  prices: string[]; 

  total: string;
  timestamp?: number;
  qrData?: string; 
}

export function formatTicketDate(dateValue: string): string {
  const isoDate = /^(\d{4})-(\d{2})-(\d{2})(?:$|T)/.exec(dateValue);
  const dayFirstDate = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(dateValue);

  if (isoDate) {
    return `${isoDate[3]}/${isoDate[2]}/${isoDate[1]}`;
  }
  if (dayFirstDate) {
    return `${dayFirstDate[1].padStart(2, '0')}/${dayFirstDate[2].padStart(2, '0')}/${dayFirstDate[3]}`;
  }

  const parsedDate = new Date(dateValue);
  if (Number.isNaN(parsedDate.getTime())) {
    return '--/--/----';
  }

  return [
    String(parsedDate.getDate()).padStart(2, '0'),
    String(parsedDate.getMonth() + 1).padStart(2, '0'),
    parsedDate.getFullYear(),
  ].join('/');
}

let lastTicketTimestamp = 0;

export function createTicketTimestamp(): number {
  lastTicketTimestamp = Math.max(Date.now(), lastTicketTimestamp + 1);
  return lastTicketTimestamp;
}

/**
 * Normalize a ticket date value to YYYY-MM-DD for comparisons.
 * Accepts YYYY-MM-DD and DD/MM/YYYY; returns null when unparseable.
 */
export function ticketDateToYMD(value: string | undefined | null): string | null {
  if (!value) return null;
  const iso = /^(\d{4})-(\d{2})-(\d{2})/.exec(value);
  if (iso) {
    const ymd = `${iso[1]}-${iso[2]}-${iso[3]}`;
    const d = new Date(`${ymd}T00:00:00`);
    if (!isNaN(d.getTime())) return ymd;
  }
  const dayFirst = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(value);
  if (dayFirst) {
    return `${dayFirst[3]}-${dayFirst[2].padStart(2, '0')}-${dayFirst[1].padStart(2, '0')}`;
  }
  return null;
}

/**
 * Format a Date as DD/MM/YYYY (the app's canonical ticket date format).
 */
export function formatDateDMY(date: Date): string {
  return [
    String(date.getDate()).padStart(2, '0'),
    String(date.getMonth() + 1).padStart(2, '0'),
    date.getFullYear(),
  ].join('/');
}

/**
 * Whether a ticket is playable on the given day (YYYY-MM-DD).
 * - Single-day ticket: active only on its `date`.
 * - Tirage ticket (dateTo set): active on every day in [date, dateTo]
 *   EXCEPT Sundays (no ticketing day).
 */
export function ticketCoversDate(ticket: Pick<Ticket, 'date' | 'dateTo'>, ymd: string): boolean {
  const start = ticketDateToYMD(ticket.date);
  if (!start) return false;
  const end = ticketDateToYMD(ticket.dateTo) ?? start;
  if (ymd < start || ymd > end) return false;
  // Sundays have no draw
  const [y, m, d] = ymd.split('-').map(Number);
  if (new Date(y, m - 1, d).getDay() === 0) return false;
  return true;
}

/**
 * Count playable (non-Sunday) days in a YYYY-MM-DD range, inclusive.
 * Returns at least 1.
 */
export function countWorkingDaysInRange(startYMD: string, endYMD: string): number {
  const start = ticketDateToYMD(startYMD);
  const end = ticketDateToYMD(endYMD) ?? start;
  if (!start || !end || end <= start) return 1;
  const [y0, m0, d0] = start.split('-').map(Number);
  const [y1, m1, d1] = end.split('-').map(Number);
  const cur = new Date(y0, m0 - 1, d0);
  const last = new Date(y1, m1 - 1, d1);
  let count = 0;
  while (cur <= last) {
    if (cur.getDay() !== 0) count++;
    cur.setDate(cur.getDate() + 1);
  }
  return Math.max(count, 1);
}

/**
 * Number of playable days a ticket covers: 1 for single-day, otherwise the
 * working-day count of its tirage range.
 */
export function countTirageDays(ticket: Pick<Ticket, 'date' | 'dateTo'>): number {
  const end = ticketDateToYMD(ticket.dateTo);
  if (!end) return 1;
  const start = ticketDateToYMD(ticket.date) ?? end;
  return countWorkingDaysInRange(start, end);
}

/**
 * Type guard to validate if an object is a valid Ticket
 */
export function isValidTicket(ticket: any): ticket is Ticket {
  return (
    typeof ticket === 'object' &&
    ticket !== null &&
    typeof ticket.ticketId === 'string' &&
    typeof ticket.date === 'string' &&
    typeof ticket.time === 'string' &&
    typeof ticket.userName === 'string' &&
    Array.isArray(ticket.numbers) &&
    Array.isArray(ticket.prices) &&
    typeof ticket.total === 'string'
  );
}

/**
 * Creates a new ticket with default values
 */
export function createEmptyTicket(): Ticket {
  const timestamp = createTicketTimestamp();
  const now = new Date(timestamp);
  return {
    ticketId: String(timestamp),
    date: `${String(now.getDate()).padStart(2, '0')}/${String(now.getMonth() + 1).padStart(2, '0')}/${now.getFullYear()}`, // Use DD/MM/YYYY format
    time: now.toLocaleTimeString(),
    userName: '',
    code: '',
    phone: '',
    numbers: [],
    prices: [],
    total: '0.00',
    timestamp,
  };
}

/**
 * Groups ticket items by price
 * @param items Array of ticket items
 * @returns Array of grouped ticket items
 */
export function groupTicketItemsByPrice(items: TicketItem[]): GroupedTicketItem[] {
  // Filter out items with empty numbers or invalid prices
  const validItems = items.filter(
    item => item.number.trim() !== '' && typeof item.price === 'number' && item.price > 0
  );

  // Group items by price
  const groupedByPrice: Record<number, string[]> = {};

  validItems.forEach(item => {
    const price = item.price;
    if (!groupedByPrice[price]) {
      groupedByPrice[price] = [];
    }
    groupedByPrice[price].push(item.number);
  });

  // Convert to array of GroupedTicketItem
  // Object.entries converts numeric keys to strings, so we parse it back.
  return Object.entries(groupedByPrice).map(([price, numbers]) => ({
    numbers,
    price: Number(price),
  }));
}

/**
 * Calculates the total price of a ticket
 * @param groupedItems Array of grouped ticket items
 * @returns Total price as a string
 */
export function calculateTicketTotal(groupedItems: GroupedTicketItem[]): string {
  const total = groupedItems.reduce((sum, group) => {
    return sum + group.price * group.numbers.length;
  }, 0);

  return total.toFixed(2);
}