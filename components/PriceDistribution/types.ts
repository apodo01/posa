export type PriceDenomination = 2 | 2.5 | 3 | 3.5 | 4 | 5 | 10 | 20 | 50;

export interface TicketNumber {
  number: string;      // The actual ticket number
  itemIndex: number; // Position of the source item within the ticket
  coinIndex: number; // Position within the item’s denomination split
  ticketId: string;    // ID of the ticket it belongs to
  price: number;       // Price of this number
  timestamp: Date;     // When it was added
  userId: string;      // Who added it
  userName: string;    // Name of user who added it
}

export interface PriceSheet {
  denomination: PriceDenomination;  // Price point (2, 2.5, etc.)
  numbers: TicketNumber[];          // Numbers at this price point
  total: number;                    // Total for this sheet
  count: number;                    // Number of items in this sheet
}

export interface DailyPriceDistribution {
  date: string;                     // Date for this distribution
  sheets: PriceSheet[];            // All price sheets for the day
  globalTotal: number;             // Total across all sheets
  totalCount: number;              // Total number of items
}

// For organizing numbers into columns with max capacity
export interface PriceColumn {
  denomination: PriceDenomination;
  sheetIndex: number;              // Which sheet this belongs to (when we need multiple)
  numbers: TicketNumber[];         // Numbers in this column (max 40)
  columnTotal: number;             // Total for just this column
}

// For payout calculations
export interface PayoutMatch {
  ticketNumber: TicketNumber;
  matchType: 'exact' | 'partial';  // exact = all 3 digits, partial = last 2 digits
  payout: number;                  // calculated payout amount
}

export interface DayPayout {
  date: string;
  winningNumber: string | null;    // the agenda number for this date
  matches: PayoutMatch[];          // all matching numbers and their payouts
  totalPayout: number;             // sum of all payouts for this date
}
