import type { DailyPriceDistribution, TicketNumber } from './types';

const MAX_ITEMS_PER_COLUMN = 40;

export interface DailyListPdfData {
  date: Date;
  name: string;
  code: string;
  distribution: DailyPriceDistribution;
  winningNumber: string | null;
  totalWins: number;
}

export function getTicketWinType(number: string, winningNumber: string | null): 'exact' | 'partial' | null {
  if (!winningNumber) return null;

  const normalizedNumber = number.trim().padStart(3, '0');
  const normalizedWinning = winningNumber.trim().padStart(3, '0');
  if (normalizedNumber === normalizedWinning) return 'exact';
  if (normalizedNumber.slice(-2) === normalizedWinning.slice(-2)) return 'partial';
  return null;
}

export function getTicketColumns(numbers: TicketNumber[]): TicketNumber[][] {
  const columns: TicketNumber[][] = [];
  for (let index = 0; index < numbers.length; index += MAX_ITEMS_PER_COLUMN) {
    columns.push(numbers.slice(index, index + MAX_ITEMS_PER_COLUMN));
  }
  return columns;
}

export function calculateTicketPayout(number: string, price: number, winningNumber: string | null): number {
  const winType = getTicketWinType(number, winningNumber);
  if (winType === 'exact') return price * 100;
  if (winType === 'partial') return price * 20;
  return 0;
}

export function buildDailyListPdfFilename(name: string, date: Date): string {
  const safeName = name.trim().replace(/[\\/:*?"<>|]/g, '-').replace(/\s+/g, '-').slice(0, 32) || 'Miramar';
  const formattedDate = [
    String(date.getDate()).padStart(2, '0'),
    String(date.getMonth() + 1).padStart(2, '0'),
    date.getFullYear(),
  ].join('-');
  return `${safeName}${formattedDate}.pdf`;
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function buildDailyListPdfHtml({
  date,
  name,
  code,
  distribution,
  winningNumber,
  totalWins,
}: DailyListPdfData): string {
  const formattedDate = [
    String(date.getDate()).padStart(2, '0'),
    String(date.getMonth() + 1).padStart(2, '0'),
    date.getFullYear(),
  ].join('/');

  const columns = distribution.sheets
    .filter(sheet => sheet.numbers.length > 0)
    .flatMap(sheet => getTicketColumns(sheet.numbers).map(numbers => ({
      denomination: sheet.denomination,
      numbers,
    })));
  const columnWidth = columns.length > 0 ? Math.min(10, 281 / columns.length) : 10;

  const table = columns.length === 0
    ? '<p class="empty">No numbers for this date.</p>'
    : `<table>
        <colgroup>${columns.map(() => `<col style="width:${columnWidth}mm">`).join('')}</colgroup>
        <thead><tr>${columns.map(column => `<th>${column.denomination}</th>`).join('')}</tr></thead>
        <tbody><tr>${columns.map(column =>
        `<td>${column.numbers.map(item => {
          const winType = getTicketWinType(item.number, winningNumber);
          const winningClass = winType === 'exact' ? ' winning' : winType === 'partial' ? ' partial-winning' : '';
          return `<div class="number${winningClass}">${escapeHtml(item.number)}</div>`;
        }).join('')}</td>`
        ).join('')}</tr></tbody>
      </table>`;

  const winningSummary = winningNumber
    ? `<span><strong>P:</strong> ${escapeHtml(winningNumber)}</span><span><strong>Total wins:</strong> ${totalWins.toFixed(1)} DH</span>`
    : '';

  return `<!doctype html>
<html>
  <head>
    <meta charset="utf-8">
    <meta name="viewport" content="width=device-width, initial-scale=1">
    <title>Daily List ${formattedDate}</title>
    <style>
      @page { size: A4 landscape; margin: 8mm; }
      * { box-sizing: border-box; }
      body { margin: 0; color: #172033; font-family: Arial, sans-serif; font-size: 10pt; }
      .header { display: grid; grid-template-columns: minmax(0, 1fr) auto minmax(0, 1fr); align-items: center; gap: 8px; margin-bottom: 6px; line-height: 1.4; }
      .date { grid-column: 2; text-align: center; font-size: 13pt; font-weight: 700; }
      .identity { grid-column: 3; min-width: 0; overflow-wrap: anywhere; text-align: right; }
      .calculations { display: flex; flex-wrap: nowrap; align-items: center; gap: 16px; margin-bottom: 8px; white-space: nowrap; font-size: 9pt; }
      table { width: max-content; max-width: 100%; table-layout: fixed; border-collapse: collapse; }
      th, td { border: 1px solid #aeb9c8; }
      th { padding: 2px 1px; background: #e7eef8; font-size: 9pt; }
      td { vertical-align: top; }
      .number { min-height: 12px; padding: 1px; border-bottom: 1px solid #e1e6ed; text-align: center; font-size: 8pt; }
      .number.winning { background: #FFD700; border: 1px solid #FFA500; border-radius: 8px; }
      .number.partial-winning { background: #FFFFE0; border: 1px solid #FFD700; border-radius: 8px; }
      .empty { color: #596579; font-style: italic; }
      @media screen {
        body { padding: 16px; }
      }
    </style>
  </head>
  <body>
    <div class="header">
      <div class="date">${formattedDate}</div>
      <div class="identity">Name: ${escapeHtml(name)} &nbsp; Code: ${escapeHtml(code)}</div>
    </div>
    <div class="calculations">
      <span><strong>Total:</strong> ${distribution.globalTotal.toFixed(2)} DH</span>
      <span><strong>-25%:</strong> ${(distribution.globalTotal * 0.75).toFixed(2)} DH</span>
      ${winningSummary}
    </div>
    ${table}
  </body>
</html>`;
}
