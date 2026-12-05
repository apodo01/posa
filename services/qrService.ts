import * as Crypto from 'expo-crypto';
import type { Ticket, TicketItem } from '../models/Ticket';

export const isValidTicketId = (ticketId: string): boolean =>
  /^(?:T)?\d{10,}$/.test(ticketId);

const getTicketItems = (ticket: Ticket): TicketItem[] =>
  ticket.items?.length
    ? ticket.items.map(item => ({ number: String(item.number), price: Number(item.price) }))
    : ticket.numbers.map((number, index) => ({
        number: String(number),
        price: Number(ticket.prices[index] || '0'),
      }));

const getPayloadItems = (
  payload: Record<string, unknown>,
): TicketItem[] | null | undefined => {
  if (payload.items === undefined && payload.numbers === undefined && payload.prices === undefined) {
    return undefined;
  }

  let items: TicketItem[] | undefined;
  if (payload.items !== undefined) {
    if (
      !Array.isArray(payload.items) ||
      !payload.items.every(
        item =>
          item &&
          typeof item.number === 'string' &&
          typeof item.price === 'number' &&
          Number.isFinite(item.price),
      )
    ) {
      return null;
    }
    items = payload.items.map(item => ({ number: item.number, price: item.price }));
  }

  if (payload.numbers !== undefined || payload.prices !== undefined) {
    const numbers = payload.numbers;
    const prices = payload.prices;
    if (
      !Array.isArray(numbers) ||
      !Array.isArray(prices) ||
      numbers.length !== prices.length ||
      !numbers.every(number => typeof number === 'string') ||
      !prices.every(price => typeof price === 'string' || typeof price === 'number')
    ) {
      return null;
    }
    const arrayItems = numbers.map((number, index) => ({
      number,
      price: Number(prices[index]),
    }));
    if (arrayItems.some(item => !Number.isFinite(item.price))) return null;
    if (
      items &&
      (items.length !== arrayItems.length ||
        items.some(
          (item, index) =>
            item.number !== arrayItems[index].number ||
            item.price !== arrayItems[index].price,
        ))
    ) {
      return null;
    }
    items = items || arrayItems;
  }

  return items ?? null;
};

export const ticketItemsFromQrPayload = (
  payload: Record<string, unknown>,
): TicketItem[] | null => {
  if (payload.version !== undefined && payload.version !== 1) return null;
  return getPayloadItems(payload) ?? null;
};

export const createTicketQrPayload = (ticket: Ticket): string => {
  const items = getTicketItems(ticket);
  return JSON.stringify({
    version: 1,
    ticketId: ticket.ticketId,
    date: ticket.date,
    time: ticket.time,
    userName: ticket.userName,
    code: ticket.code || '',
    phone: ticket.phone || '',
    items,
    numbers: items.map(item => item.number),
    prices: items.map(item => String(item.price)),
    total: ticket.total,
    timestamp: ticket.timestamp,
  });
};

export const ticketFromQrPayload = (
  localTicket: Ticket,
  payload: Record<string, unknown>,
): Ticket | null => {
  if (payload.version !== undefined && payload.version !== 1) return null;
  if (payload.ticketId !== localTicket.ticketId) return null;

  const payloadStringFields = ['date', 'time', 'userName', 'code', 'phone', 'total'] as const;
  for (const field of payloadStringFields) {
    const value = payload[field];
    if (value !== undefined && (typeof value !== 'string' || value !== (localTicket[field] || ''))) {
      return null;
    }
  }

  if (
    typeof payload.timestamp === 'number' &&
    localTicket.timestamp !== undefined &&
    payload.timestamp !== localTicket.timestamp
  ) {
    return null;
  }

  const payloadItems = getPayloadItems(payload);
  if (payloadItems === null) return null;

  if (payloadItems) {
    const localItems = getTicketItems(localTicket);
    if (
      payloadItems.length !== localItems.length ||
      payloadItems.some(
        (item, index) =>
          item.number !== localItems[index].number ||
          item.price !== localItems[index].price,
      )
    ) {
      return null;
    }
  }

  return {
    ...localTicket,
    items: payloadItems || localTicket.items,
    numbers: payloadItems?.map(item => item.number) || localTicket.numbers,
    prices: payloadItems?.map(item => String(item.price)) || localTicket.prices,
  };
};

export const generateQRData = async (ticket: Ticket): Promise<string> => {
  const hash = await Crypto.digestStringAsync(
    Crypto.CryptoDigestAlgorithm.SHA256,
    `${ticket.ticketId}-${ticket.code || 'NO_CODE'}-${Date.now()}`
  );

  return JSON.stringify({
    ...JSON.parse(createTicketQrPayload(ticket)),
    verificationHash: hash,
  });
};

export const verifyQRData = (qrString: string): {
  isValid: boolean;
  ticketId?: string;
  code?: string;
} => {
  try {
    const data = JSON.parse(qrString);
    return {
      isValid: !!data.ticketId && !!data.verificationHash,
      ticketId: data.ticketId,
      code: data.code
    };
  } catch {
    return { isValid: false };
  }
};
