import { ticketSyncService } from '@/services/ticketSyncService';
import { Ticket } from '@/models/Ticket';

/**
 * Utility function to sync tickets to Supabase
 * @param tickets Array of tickets to sync
 * @param userCode The current user's code for RLS
 */
export async function syncTicketsToSupabase(tickets: Ticket[], userCode: string): Promise<{ success: number; failed: number }> {
  try {
    await ticketSyncService.initialize(userCode);
    return await ticketSyncService.syncTickets(tickets);
  } catch (error) {
    console.error('Error syncing tickets to Supabase:', error);
    throw error; // Re-throw to allow handling in the calling code
  }
}

/**
 * Get tickets from Supabase for the current user
 * @param userCode The current user's code for RLS
 * @param limit Number of tickets to fetch (default: 100)
 * @param offset Pagination offset (default: 0)
 */
export async function getTicketsFromSupabase(userCode: string, limit = 100, offset = 0): Promise<Ticket[]> {
  try {
    await ticketSyncService.initialize(userCode);
    return await ticketSyncService.getTickets(limit, offset);
  } catch (error) {
    console.error('Error fetching tickets from Supabase:', error);
    throw error; // Re-throw to allow handling in the calling code
  }
}
