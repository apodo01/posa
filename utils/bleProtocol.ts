import type { BroadcastPayload } from '@/services/broadcastService';

const HEADER_SIZE = 8;
const MAX_PACKET_SIZE = 20;
const CHUNK_SIZE = MAX_PACKET_SIZE - HEADER_SIZE;
const MAX_MESSAGE_SIZE = 8192;
const MAX_CHUNKS = Math.ceil(MAX_MESSAGE_SIZE / CHUNK_SIZE);

export interface BlePacket {
  messageId: number;
  sequence: number;
  total: number;
  bytes: number[];
}

export function encodeBlePayload(payload: BroadcastPayload, messageId: number): number[][] {
  const json = JSON.stringify(payload);
  const encoded = encodeURIComponent(json);
  const bytes: number[] = [];

  for (let index = 0; index < encoded.length;) {
    if (encoded[index] === '%') {
      bytes.push(parseInt(encoded.slice(index + 1, index + 3), 16));
      index += 3;
    } else {
      bytes.push(encoded.charCodeAt(index));
      index += 1;
    }
  }

  if (bytes.length > MAX_MESSAGE_SIZE) {
    throw new Error(`BLE message is too large (${bytes.length} bytes).`);
  }

  const total = Math.ceil(bytes.length / CHUNK_SIZE);
  if (messageId < 0 || messageId > 0xffff || total > 0xffff) {
    throw new Error('BLE message cannot be represented by the packet format.');
  }

  return Array.from({ length: total }, (_, sequence) => {
    const chunk = bytes.slice(sequence * CHUNK_SIZE, (sequence + 1) * CHUNK_SIZE);
    return [
      0x53,
      0x42,
      (messageId >> 8) & 0xff,
      messageId & 0xff,
      (sequence >> 8) & 0xff,
      sequence & 0xff,
      (total >> 8) & 0xff,
      total & 0xff,
      ...chunk,
    ];
  });
}

export function parseBlePacket(bytes: number[]): BlePacket | null {
  if (bytes.length < HEADER_SIZE || bytes.length > MAX_PACKET_SIZE || bytes[0] !== 0x53 || bytes[1] !== 0x42) {
    return null;
  }

  const messageId = (bytes[2] << 8) | bytes[3];
  const sequence = (bytes[4] << 8) | bytes[5];
  const total = (bytes[6] << 8) | bytes[7];

  if (total === 0 || total > MAX_CHUNKS || sequence >= total) {
    return null;
  }

  return { messageId, sequence, total, bytes: bytes.slice(HEADER_SIZE) };
}

export function decodeBlePayload(bytes: number[]): BroadcastPayload {
  const json = decodeURIComponent(bytes.map(byte => `%${byte.toString(16).padStart(2, '0')}`).join(''));
  const value: unknown = JSON.parse(json);

  if (!isBroadcastPayload(value)) {
    throw new Error('Received an unsupported BLE message.');
  }

  return value;
}

function isBroadcastPayload(value: unknown): value is BroadcastPayload {
  if (!value || typeof value !== 'object' || !('type' in value) || !('at' in value)) {
    return false;
  }

  const payload = value as Record<string, unknown>;
  if (typeof payload.at !== 'number' || !Number.isFinite(payload.at)) {
    return false;
  }

  if (payload.type === 'randomNumber') {
    return typeof payload.number === 'string';
  }

  if (payload.type === 'scanResult') {
    const hasMessage = typeof payload.message === 'string';
    const hasWinStatus = typeof payload.isWin === 'boolean';
    return (hasMessage || hasWinStatus) &&
      (payload.message === undefined || hasMessage) &&
      (payload.isWin === undefined || hasWinStatus || (payload.isWin === null && hasMessage)) &&
      (payload.ticketId === undefined || typeof payload.ticketId === 'string') &&
      (payload.payout === undefined || (typeof payload.payout === 'number' && Number.isFinite(payload.payout)));
  }

  if (payload.type === 'liveInput') {
    return Array.isArray(payload.items) && payload.items.every(item =>
      !!item &&
      typeof item === 'object' &&
      'number' in item &&
      typeof item.number === 'string' &&
      'price' in item &&
      typeof item.price === 'number' &&
      Number.isFinite(item.price),
    );
  }

  return false;
}
