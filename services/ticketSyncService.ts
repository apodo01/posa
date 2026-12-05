import { Ticket } from '@/models/Ticket';
import { authStore } from '@/services/auth/store';
import { SupabaseSync } from '@/services/supabaseSync_new';

const MAX_RETRIES = 3;
const RETRY_DELAY_MS = 1000;

class TicketSyncService {
  private isInitialized = false;
  private currentUserCode: string | null = null;

  // Initialize the service for the active PIN-authenticated user.
  async initialize(userCode: string) {
    if (this.isInitialized && this.currentUserCode === userCode) return;
    
    try {
      const credentials = await authStore.getTicketSyncCredentials();
      if (credentials.code !== userCode) {
        throw new Error('Active user does not match the requested ticket owner');
      }
      this.currentUserCode = userCode;
      this.isInitialized = true;
      console.log('[TicketSync] Service initialized for user:', userCode);
    } catch (error) {
      console.error('[TicketSync] Failed to initialize:', error);
      throw error;
    }
  }

  // Sync a single ticket to Supabase
  async syncTicket(ticket: Ticket, retryCount = 0): Promise<boolean> {
    if (!this.isInitialized || !this.currentUserCode) {
      throw new Error('TicketSyncService not initialized. Call initialize() first.');
    }

    try {
      const credentials = await authStore.getTicketSyncCredentials();
      if (credentials.code !== this.currentUserCode) {
        throw new Error('Active user changed during ticket sync');
      }
      const existing = await SupabaseSync.getTicketsFromCloud(
        credentials.code,
        credentials.pin,
        { ticketId: ticket.ticketId, limit: 1 },
      );
      await SupabaseSync.syncTicketOperation({
        operation: existing.length > 0 ? 'update' : 'create',
        code: credentials.code,
        pin: credentials.pin,
        ownerCode: credentials.code,
        ticket,
      });
      console.log(`[TicketSync] Synced ticket ${ticket.ticketId}`);

      return true;
    } catch (error) {
      console.error(`[TicketSync] Error syncing ticket ${ticket.ticketId}:`, error);
      
      // Retry logic
      if (retryCount < MAX_RETRIES) {
        const delay = RETRY_DELAY_MS * (retryCount + 1);
        console.log(`[TicketSync] Retrying in ${delay}ms... (${retryCount + 1}/${MAX_RETRIES})`);
        await new Promise<void>(resolve => setTimeout(() => resolve(), delay));
        return this.syncTicket(ticket, retryCount + 1);
      }
      
      return false;
    }
  }

  // Sync multiple tickets
  async syncTickets(tickets: Ticket[]): Promise<{ success: number; failed: number }> {
    if (!this.isInitialized) {
      throw new Error('TicketSyncService not initialized. Call initialize() first.');
    }

    let success = 0;
    let failed = 0;

    for (const ticket of tickets) {
      const result = await this.syncTicket(ticket);
      if (result) {
        success++;
      } else {
        failed++;
      }
    }

    console.log(`[TicketSync] Sync completed: ${success} succeeded, ${failed} failed`);
    return { success, failed };
  }

  // Get tickets for the current user
  async getTickets(limit = 100, offset = 0): Promise<Ticket[]> {
    if (!this.isInitialized) {
      throw new Error('TicketSyncService not initialized. Call initialize() first.');
    }

    try {
      const credentials = await authStore.getTicketSyncCredentials();
      if (credentials.code !== this.currentUserCode) {
        throw new Error('Active user changed during ticket fetch');
      }
      return await SupabaseSync.getTicketsFromCloud(
        credentials.code,
        credentials.pin,
        { limit, offset },
      );
    } catch (error) {
      console.error('[TicketSync] Error fetching tickets:', error);
      throw error;
    }
  }
}

export const ticketSyncService = new TicketSyncService();
