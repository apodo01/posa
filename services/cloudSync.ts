// src/services/CloudSyncService.ts
import { AgendaSettings } from "@/models/AgendaSettings";
import { MonthlyAgenda, Ra9mRabee7 } from "@/models/Ra9mRabee7";
import { Ticket } from "@/models/Ticket";
import { supabase } from "@/utils/supabase";
import * as Network from 'expo-network';
import { SupabaseSync } from './supabaseSync_new';
import { authStore } from './auth/store';

export interface AgendaRealtimeChange {
  eventType: 'INSERT' | 'UPDATE' | 'DELETE';
  date?: string;
  number?: string;
}

function getLocalDateString(date: Date): string {
  return [
    date.getFullYear(),
    String(date.getMonth() + 1).padStart(2, '0'),
    String(date.getDate()).padStart(2, '0'),
  ].join('-');
}

class CloudSyncService {
  private agendaChangeListeners = new Set<(change?: AgendaRealtimeChange) => void>();
  private agendaChangeChannel: ReturnType<typeof supabase.channel> | null = null;

  // -------------------------------------------------
  //  Connectivity helper
  // -------------------------------------------------
  async isOnline(): Promise<boolean> {
    try {
      const networkState = await Network.getNetworkStateAsync();
      return networkState.isConnected === true && networkState.isInternetReachable !== false;
    } catch {
      return false;
    }
  }

  // -------------------------------------------------
  //  Tickets – stored in `public.tickets` with user filtering
  // -------------------------------------------------
  async getAllTicketsFromCloud(): Promise<Ticket[]> {
    console.log("[CloudSync] Fetching tickets from Supabase...");

    const session = authStore.getSession();
    if (!session.code) {
      console.log("[CloudSync] No user code available in session, skipping ticket fetch");
      return [];
    }

    const credentials = await authStore.getTicketSyncCredentials();
    const tickets = await SupabaseSync.getTicketsFromCloud(credentials.code, credentials.pin);
    console.log(`[CloudSync] Fetched ${tickets.length} tickets for user ${credentials.code}`);
    return tickets;
  }

  async getTicketsByCodeAndDate(code: string, date: Date): Promise<Ticket[]> {
    const session = authStore.getSession();
    if (!session.code) {
      console.log("[CloudSync] No active session, skipping ticket fetch");
      return [];
    }

    if (session.code !== '001' && code !== session.code) {
      throw new Error('Not authorized to fetch tickets for another user');
    }
    if (!Number.isFinite(date.getTime())) {
      throw new Error('Invalid ticket date');
    }

    const credentials = await authStore.getTicketSyncCredentials();
    const targetCode = credentials.code === '001' ? code : credentials.code;
    const targetDate = getLocalDateString(date);
    console.log(`[CloudSync] Fetching tickets for code ${targetCode} on date ${targetDate}...`);
    const tickets = await SupabaseSync.getTicketsFromCloud(credentials.code, credentials.pin, {
      ticketCode: targetCode,
      date: targetDate,
    });
    console.log(`[CloudSync] Fetched ${tickets.length} tickets for code ${targetCode} on ${targetDate}`);
    return tickets;
  }

  async createTicketInCloud(ticket: Ticket): Promise<void> {
    console.log(`[CloudSync] Creating ticket ${ticket.ticketId}...`);

    const credentials = await authStore.getTicketSyncCredentials();
    if (credentials.code !== '001' && ticket.code !== credentials.code) {
      throw new Error("Not authorized to create a ticket for another user");
    }

    const ticketCode = ticket.code;
    const ticketOwnerCode =
      credentials.code === '001' && ticketCode && /^\d{3}$/.test(ticketCode)
        ? ticketCode
        : credentials.code;

    await SupabaseSync.syncTicketOperation({
      operation: 'create',
      code: credentials.code,
      pin: credentials.pin,
      ownerCode: ticketOwnerCode,
      ticket,
    });
    console.log(`[CloudSync] ✅ Ticket ${ticket.ticketId} created for user ${ticketOwnerCode}`);
  }

  async updateTicketInCloud(ticket: Ticket): Promise<void> {
    console.log(`[CloudSync] Updating ticket ${ticket.ticketId}...`);

    const credentials = await authStore.getTicketSyncCredentials();
    if (credentials.code !== '001' && ticket.code !== credentials.code) {
      throw new Error("Not authorized to update a ticket for another user");
    }

    const ticketCode = ticket.code;
    const ticketOwnerCode =
      credentials.code === '001' && ticketCode && /^\d{3}$/.test(ticketCode)
        ? ticketCode
        : credentials.code;

    await SupabaseSync.syncTicketOperation({
      operation: 'update',
      code: credentials.code,
      pin: credentials.pin,
      ownerCode: ticketOwnerCode,
      ticket,
    });
    console.log(`[CloudSync] ✅ Ticket ${ticket.ticketId} updated for user ${ticketOwnerCode}`);
  }

  async deleteTicketInCloud(ticketId: string): Promise<void> {
    console.log(`[CloudSync] Deleting ticket ${ticketId}...`);

    const credentials = await authStore.getTicketSyncCredentials();

    await SupabaseSync.syncTicketOperation({
      operation: 'delete',
      code: credentials.code,
      pin: credentials.pin,
      ticketId,
    });
    console.log(`[CloudSync] ✅ Ticket ${ticketId} deleted for user ${credentials.code}`);
  }

  // -------------------------------------------------
  //  Agenda Settings – stored in `public.agenda_settings`
  // -------------------------------------------------
  async getAgendaSettings(): Promise<AgendaSettings | null> {
    console.log("[CloudSync] Fetching agenda settings...");
    const { data, error } = await supabase.from("agenda_settings").select("*").single();
    if (error && error.code === "PGRST116") return null;
    if (error) {
      console.error("[CloudSync] getAgendaSettings error:", error.message);
      return null;
    }
    return (data?.settings as unknown as AgendaSettings) ?? null;
  }

  async updateAgendaSettings(settings: AgendaSettings): Promise<void> {
    console.log("[CloudSync] Updating agenda settings...");
    const credentials = await authStore.getTicketSyncCredentials();
    await SupabaseSync.updateAgendaSettings(credentials, settings);
    console.log("[CloudSync] ✅ Agenda settings updated");
  }

  async getMonthlyAgenda(month: number, year: number): Promise<MonthlyAgenda | null> {
    const monthStart = `${year}-${String(month).padStart(2, "0")}-01`;
    const monthEndDate = new Date(year, month, 1);
    const monthEnd = `${monthEndDate.getFullYear()}-${String(monthEndDate.getMonth() + 1).padStart(2, "0")}-01`;
    const { data, error } = await (supabase.from("agenda_numbers") as any)
      .select("id, date, number")
      .gte("date", monthStart)
      .lt("date", monthEnd)
      .order("date", { ascending: true });

    if (error) {
      console.error("[CloudSync] Failed to fetch monthly agenda:", error);
      throw error;
    }

    return {
      month,
      year,
      numbers: (data || []).map((row: { date: string; number: string }) => ({
        date: `${row.date}T00:00:00`,
        number: row.number,
        timestamp: new Date(`${row.date}T00:00:00`).getTime(),
      })),
    };
  }

  subscribeToAgendaChanges(onChange: (change?: AgendaRealtimeChange) => void): () => void {
    this.agendaChangeListeners.add(onChange);

    if (!this.agendaChangeChannel) {
      let subscriptionInterrupted = false;
      this.agendaChangeChannel = supabase
        .channel("agenda-numbers-changes")
        .on(
          "postgres_changes",
          { event: "*", schema: "public", table: "agenda_numbers" },
          payload => {
            const next = payload.new as { date?: string; number?: string } | null;
            const previous = payload.old as { date?: string } | null;
            this.notifyAgendaChangeListeners({
              eventType: payload.eventType as AgendaRealtimeChange['eventType'],
              date: next?.date ?? previous?.date,
              number: next?.number,
            });
          },
        )
        .subscribe((status, error) => {
          if (status === "SUBSCRIBED") {
            // Re-fetch once after the channel rejoins so missed changes are caught up.
            if (subscriptionInterrupted) {
              subscriptionInterrupted = false;
              this.notifyAgendaChangeListeners();
            }
            return;
          }

          if (status === "CHANNEL_ERROR" || status === "TIMED_OUT") {
            subscriptionInterrupted = true;
            // A normal websocket close is recovered by Realtime's built-in rejoin.
            // Keep the reconnect quiet; the SUBSCRIBED callback above refreshes state.
            if (error?.message === "socket closed: 1000") return;
            // Logging the Error object can trigger React Native's unsymbolicated
            // stack overlay. Keep the status and message available for diagnosis.
            const message = error?.message || "No error message provided";
            console.warn(`[CloudSync] Agenda realtime subscription ${status}: ${message}`);
          }
        });
    }

    // Keep one app-wide channel alive and remove screen listeners independently.
    return () => {
      this.agendaChangeListeners.delete(onChange);
    };
  }

  private notifyAgendaChangeListeners(change?: AgendaRealtimeChange): void {
    for (const listener of this.agendaChangeListeners) {
      try {
        listener(change);
      } catch (error) {
        console.error("[CloudSync] Agenda change listener failed:", error);
      }
    }
  }

  async saveMonthlyAgenda(agenda: MonthlyAgenda): Promise<MonthlyAgenda> {
    const numbersByDate = new Map<string, Ra9mRabee7>();
    for (const number of agenda.numbers) {
      const date = number.date.slice(0, 10);
      const current = numbersByDate.get(date);
      if (!current || (number.timestamp ?? 0) >= (current.timestamp ?? 0)) {
        numbersByDate.set(date, number);
      }
    }

    const rows = [...numbersByDate.entries()].map(([date, number]) => ({
      date,
      number: number.number,
    }));

    if (rows.length > 0) {
      const credentials = await authStore.getTicketSyncCredentials();
      await SupabaseSync.saveAgendaNumbers(credentials, rows);
    }

    return {
      month: agenda.month,
      year: agenda.year,
      numbers: [...numbersByDate.values()].sort((a, b) => a.date.localeCompare(b.date)),
    };
  }
}

/** Export a singleton so the rest of the app can import `CloudSync` directly */
export const CloudSync = new CloudSyncService();
