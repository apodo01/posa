import { Ticket, createEmptyTicket } from './Ticket';
import { authStore } from '@/services/auth/store';

/**
 * Creates a new ticket identical to Ticket.createEmptyTicket(),
 * but if a regular user is logged in (e.g., code 002), it auto-fills
 * code with the code and userName/phone from the admin-managed
 * registry in authStore. If no user is logged in, fields remain empty.
 */
export async function createEmptyTicketUsers(): Promise<Ticket> {
  const t = createEmptyTicket();
  try {
    const session = authStore.getSession();
    if (session.role === 'user' && session.code) {
      t.code = session.code; // e.g. "002"
      const u = await authStore.getUser(session.code);
      if (u?.userName) t.userName = u.userName;
      if (u?.phone) t.phone = u.phone;
    }
  } catch (error) {
    console.warn('Failed to auto-fill ticket with user data from session:', error);
    // Continue with empty ticket if session/user data retrieval fails
  }
  return t;
}

export type { Ticket };