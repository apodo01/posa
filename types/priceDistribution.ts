export type PriceDenomination = 2 | 2.5 | 3 | 3.5 | 4 | 5 | 10 | 20 | 50;

export interface TicketItem {
  id: string;
  originalId: string;
  price: number;
  name: string;
  timestamp: Date;
  date: string;
  userId: string;
  userName: string;
}

export interface PriceColumn {
  denomination: PriceDenomination;
  items: TicketItem[];
}

export interface TicketSummary {
  columns: PriceColumn[];
  globalTotal: number;
  itemCount: number;
  splitItems: Record<string, number>;
}
