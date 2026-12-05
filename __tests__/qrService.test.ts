import {
  createTicketQrPayload,
  isValidTicketId,
  ticketItemsFromQrPayload,
  ticketFromQrPayload,
} from '../services/qrService';
import type { Ticket } from '../models/Ticket';

describe('QR ticket ID validation', () => {
  it('accepts numeric timestamp IDs created by the app and legacy prefixed IDs', () => {
    expect(isValidTicketId('1764950000000')).toBe(true);
    expect(isValidTicketId('T1764950000000')).toBe(true);
  });

  it('rejects IDs that are not timestamp-based', () => {
    expect(isValidTicketId('ticket-123')).toBe(false);
    expect(isValidTicketId('12345')).toBe(false);
  });

  it('encodes the complete ticket and validates its details against the local ticket', () => {
    const ticket: Ticket = {
      ticketId: '1764950000000',
      date: '2026-12-05',
      time: '14:00:00',
      userName: 'Seller',
      code: '001',
      phone: '0612345678',
      items: [
        { number: '123', price: 2 },
        { number: '045', price: 5 },
      ],
      numbers: ['123', '045'],
      prices: ['2', '5'],
      total: '7.00',
      timestamp: 1764950000000,
    };

    const payload = JSON.parse(createTicketQrPayload(ticket)) as Record<string, unknown>;

    expect(payload).toMatchObject({
      version: 1,
      ticketId: ticket.ticketId,
      date: ticket.date,
      time: ticket.time,
      userName: ticket.userName,
      code: ticket.code,
      phone: ticket.phone,
      items: ticket.items,
      numbers: ticket.numbers,
      prices: ticket.prices,
      total: ticket.total,
      timestamp: ticket.timestamp,
    });
    expect(ticketFromQrPayload(ticket, payload)?.items).toEqual(ticket.items);
    expect(ticketItemsFromQrPayload({ ...payload, code: '002' })).toEqual(ticket.items);
    expect(
      ticketFromQrPayload(ticket, {
        ...payload,
        items: [{ number: '123', price: 99 }],
      }),
    ).toBeNull();
    expect(ticketFromQrPayload(ticket, { ...payload, code: '002' })).toBeNull();
  });
});
