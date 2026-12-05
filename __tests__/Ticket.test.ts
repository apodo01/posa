import {
  createEmptyTicket,
  formatTicketDate,
  groupTicketItemsByPrice,
  isValidTicket,
  Ticket,
  TicketItem,
} from '../models/Ticket';

describe('Ticket Model', () => {
  it('formats ticket dates as DD/MM/YYYY', () => {
    expect(formatTicketDate('2026-11-12')).toBe('12/11/2026');
    expect(formatTicketDate('2/3/2026')).toBe('02/03/2026');
  });

  it('creates an empty ticket with unique ID and default values', () => {
    const t1 = createEmptyTicket();
    const t2 = createEmptyTicket();

    expect(t1.ticketId).toMatch(/^\d{13}$/);
    expect(t2.ticketId).toMatch(/^\d{13}$/);
    expect(t1.ticketId).not.toEqual(t2.ticketId);
    expect(t1.ticketId).toBe(String(t1.timestamp));
    expect(t2.ticketId).toBe(String(t2.timestamp));
    expect(t1.total).toBe('0.00');
    expect(t1.numbers).toEqual([]);
    expect(t1.prices).toEqual([]);
    expect(isValidTicket(t1)).toBe(true);
  });

  it('validates a ticket with isValidTicket guard', () => {
    const validTicket: Ticket = {
      ticketId: 'T123456789-ABCD',
      date: '2026-11-11',
      time: '12:00:00',
      userName: 'Seller 1',
      code: '002',
      numbers: ['123', '456'],
      prices: ['10', '20'],
      total: '30.00',
      timestamp: Date.now(),
    };

    expect(isValidTicket(validTicket)).toBe(true);
    expect(isValidTicket(null)).toBe(false);
    expect(isValidTicket({})).toBe(false);
    expect(isValidTicket({ ticketId: 123 })).toBe(false);
  });

  it('groups ticket items correctly by price', () => {
    const items: TicketItem[] = [
      { number: '12', price: 10 },
      { number: '34', price: 10 },
      { number: '56', price: 25 },
      { number: '', price: 10 }, // should be ignored
      { number: '78', price: 0 },  // should be ignored
    ];

    const grouped = groupTicketItemsByPrice(items);

    expect(grouped).toHaveLength(2);
    const tenGroup = grouped.find((g) => g.price === 10);
    const twentyFiveGroup = grouped.find((g) => g.price === 25);

    expect(tenGroup?.numbers).toEqual(['12', '34']);
    expect(twentyFiveGroup?.numbers).toEqual(['56']);
  });
});
