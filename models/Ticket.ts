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