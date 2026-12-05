import * as Crypto from 'expo-crypto';
import { Ticket } from '../models/Ticket';

export const generateQRData = async (ticket: Pick<Ticket, 'ticketId' | 'code'>): Promise<string> => {
  const hash = await Crypto.digestStringAsync(
    Crypto.CryptoDigestAlgorithm.SHA256,
    `${ticket.ticketId}-${ticket.code || 'NO_CODE'}-${Date.now()}`
  );

  return JSON.stringify({
    ticketId: ticket.ticketId,
    code: ticket.code, // Now using code instead of code
    verificationHash: hash,
    timestamp: new Date().toISOString()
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
