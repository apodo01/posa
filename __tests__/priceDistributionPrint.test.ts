import { buildDailyListPdfFilename, buildDailyListPdfHtml, calculateTicketPayout, getTicketColumns, getTicketWinType } from '../components/PriceDistribution/printUtils';
import type { DailyPriceDistribution, TicketNumber } from '../components/PriceDistribution/types';

const ticketNumber = (number: string): TicketNumber => ({
  number,
  itemIndex: 0,
  coinIndex: 0,
  ticketId: `ticket-${number}`,
  price: 2,
  timestamp: new Date(2026, 11, 4),
  userId: '002',
  userName: 'Test',
});

const distribution: DailyPriceDistribution = {
  date: '2026-12-04',
  sheets: [
    { denomination: 2, numbers: [ticketNumber('001'), ticketNumber('002')], total: 4, count: 2 },
    { denomination: 2.5, numbers: [ticketNumber('003')], total: 2.5, count: 1 },
    { denomination: 3, numbers: [], total: 0, count: 0 },
  ],
  globalTotal: 6.5,
  totalCount: 2,
};

describe('daily list print helpers', () => {
  it('formats the printout with the requested date, totals, winning result, and dynamic columns', () => {
    const html = buildDailyListPdfHtml({
      date: new Date(2026, 11, 4),
      name: 'Test User',
      code: '002',
      distribution,
      winningNumber: '001',
      totalWins: 200,
    });

    expect(html).toContain('04/12/2026');
    expect(html).toContain('Name: Test User &nbsp; Code: 002');
    expect(html).toContain('<span><strong>Total:</strong> 6.50 DH</span>');
    expect(html).toContain('<span><strong>-25%:</strong> 4.88 DH</span>');
    expect(html).toContain('<strong>P:</strong> 001');
    expect(html).toContain('<strong>Total wins:</strong> 200.0 DH');
    expect(html).toContain('grid-template-columns: minmax(0, 1fr) auto minmax(0, 1fr)');
    expect(html).toContain('overflow-wrap: anywhere; text-align: right');
    expect(html).toContain('flex-wrap: nowrap');
    expect(html).toContain('width: max-content');
    expect(html).toContain('<col style="width:10mm">');
    expect(html).toContain('<th>2</th>');
    expect(html).toContain('<th>2.5</th>');
    expect(html).not.toContain('<th>3</th>');
    expect(html).toContain('<div class="number">003</div>');
  });

  it('omits the winning summary until a winning number exists and escapes user data', () => {
    const html = buildDailyListPdfHtml({
      date: new Date(2026, 11, 4),
      name: '<Test>',
      code: '002',
      distribution,
      winningNumber: null,
      totalWins: 0,
    });

    expect(html).toContain('Name: &lt;Test&gt;');
    expect(html).not.toContain('Total wins:');
    expect(html).not.toMatch(/class="number (?:winning|partial-winning)"/);
  });

  it('prints zero total wins when a winning number exists but no ticket matches', () => {
    const html = buildDailyListPdfHtml({
      date: new Date(2026, 11, 4),
      name: 'Test User',
      code: '002',
      distribution,
      winningNumber: '999',
      totalWins: 0,
    });

    expect(html).toContain('<strong>P:</strong> 999');
    expect(html).toContain('<strong>Total wins:</strong> 0.0 DH');
  });

  it('uses the app exact and partial winning colors in the exported list', () => {
    const winningDistribution: DailyPriceDistribution = {
      ...distribution,
      sheets: [{
        denomination: 2,
        numbers: [ticketNumber('001'), ticketNumber('101'), ticketNumber('102')],
        total: 6,
        count: 3,
      }],
    };
    const html = buildDailyListPdfHtml({
      date: new Date(2026, 11, 4),
      name: 'Test User',
      code: '002',
      distribution: winningDistribution,
      winningNumber: '001',
      totalWins: 240,
    });

    expect(html).toContain('<div class="number winning">001</div>');
    expect(html).toContain('<div class="number partial-winning">101</div>');
    expect(html).toContain('<div class="number">102</div>');
    expect(html).toContain('.number.winning { background: #FFD700; border: 1px solid #FFA500;');
    expect(html).toContain('.number.partial-winning { background: #FFFFE0; border: 1px solid #FFD700;');
    expect(getTicketWinType('001', '001')).toBe('exact');
    expect(getTicketWinType('101', '001')).toBe('partial');
    expect(getTicketWinType('102', '001')).toBeNull();
    expect(getTicketWinType('001', null)).toBeNull();
  });

  it('uses the default identity and short name-plus-date PDF filename', () => {
    const html = buildDailyListPdfHtml({
      date: new Date(2026, 11, 4),
      name: 'Miramar',
      code: '001',
      distribution,
      winningNumber: null,
      totalWins: 0,
    });

    expect(html).toContain('Name: Miramar &nbsp; Code: 001');
    expect(buildDailyListPdfFilename('Miramar', new Date(2026, 11, 4))).toBe('Miramar04-12-2026.pdf');
  });

  it('keeps number columns dynamic and applies exact and last-two-digit payouts', () => {
    const numbers = Array.from({ length: 41 }, (_, index) => ticketNumber(String(index)));
    expect(getTicketColumns(numbers)).toHaveLength(2);
    expect(getTicketColumns(numbers)[0]).toHaveLength(40);
    expect(calculateTicketPayout('001', 2, '001')).toBe(200);
    expect(calculateTicketPayout('101', 2, '001')).toBe(40);
    expect(calculateTicketPayout('102', 2, '001')).toBe(0);
  });
});
