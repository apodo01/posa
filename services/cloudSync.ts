// src/services/CloudSyncService.ts
import { AgendaSettings } from "@/models/AgendaSettings";
import { MonthlyAgenda, Ra9mRabee7 } from "@/models/Ra9mRabee7";
import { Ticket } from "@/models/Ticket";
import { Json, supabase } from "@/utils/supabase";
import * as Network from 'expo-network';
import { SupabaseSync } from './supabaseSync_new';
import { authStore } from './auth/store';

function getLocalDateString(date: Date): string {
  return [
    date.getFullYear(),
    String(date.getMonth() + 1).padStart(2, '0'),
    String(date.getDate()).padStart(2, '0'),
  ].join('-');
}

class CloudSyncService {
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
    const userCode = session.code;

    if (!userCode) {
      console.log("[CloudSync] No user code available in session, skipping ticket fetch");
      return [];
    }

    const tickets = await SupabaseSync.getTicketsFromCloud(userCode);
    console.log(`[CloudSync] Fetched ${tickets.length} tickets for user ${userCode}`);
    return tickets;
  }

  async getTicketsByCodeAndDate(code: string, date: Date): Promise<Ticket[]> {
    const session = authStore.getSession();
    const sessionCode = session.code;

    if (!sessionCode) {
      console.log("[CloudSync] No active session, skipping ticket fetch");
      return [];
    }

    if (sessionCode !== '001' && code !== sessionCode) {
      throw new Error('Not authorized to fetch tickets for another user');
    }
    if (!Number.isFinite(date.getTime())) {
      throw new Error('Invalid ticket date');
    }

    const targetCode = sessionCode === '001' ? code : sessionCode;
    const targetDate = getLocalDateString(date);
    console.log(`[CloudSync] Fetching tickets for code ${targetCode} on date ${targetDate}...`);
    const tickets = await SupabaseSync.getTicketsFromCloud(sessionCode, undefined, {
      ticketCode: targetCode,
      date: targetDate,
    });
    console.log(`[CloudSync] Fetched ${tickets.length} tickets for code ${targetCode} on ${targetDate}`);
    return tickets;
  }

  async createTicketInCloud(ticket: Ticket): Promise<void> {
    console.log(`[CloudSync] Creating ticket ${ticket.ticketId}...`);

    const session = authStore.getSession();
    const userCode = session.code;

    if (!userCode) {
      throw new Error("No user code available in session for creation");
    }
    if (userCode !== '001' && ticket.code !== userCode) {
      throw new Error("Not authorized to create a ticket for another user");
    }

    const ticketCode = ticket.code;
    const ticketOwnerCode =
      userCode === '001' && ticketCode && /^\d{3}$/.test(ticketCode)
        ? ticketCode
        : userCode;

    await SupabaseSync.syncTicketOperation({
      operation: 'create',
      code: userCode,
      ownerCode: ticketOwnerCode,
      ticket,
    });
    console.log(`[CloudSync] ✅ Ticket ${ticket.ticketId} created for user ${ticketOwnerCode}`);
  }

  async updateTicketInCloud(ticket: Ticket): Promise<void> {
    console.log(`[CloudSync] Updating ticket ${ticket.ticketId}...`);

    const session = authStore.getSession();
    const userCode = session.code;

    if (!userCode) {
      throw new Error("No user code available in session for update");
    }
    if (userCode !== '001' && ticket.code !== userCode) {
      throw new Error("Not authorized to update a ticket for another user");
    }

    const ticketCode = ticket.code;
    const ticketOwnerCode =
      userCode === '001' && ticketCode && /^\d{3}$/.test(ticketCode)
        ? ticketCode
        : userCode;

    await SupabaseSync.syncTicketOperation({
      operation: 'update',
      code: userCode,
      ownerCode: ticketOwnerCode,
      ticket,
    });
    console.log(`[CloudSync] ✅ Ticket ${ticket.ticketId} updated for user ${ticketOwnerCode}`);
  }

  async deleteTicketInCloud(ticketId: string): Promise<void> {
    console.log(`[CloudSync] Deleting ticket ${ticketId}...`);

    const session = authStore.getSession();
    const userCode = session.code;

    if (!userCode) {
      throw new Error("No user code available in session for deletion");
    }

    await SupabaseSync.syncTicketOperation({
      operation: 'delete',
      code: userCode,
      ticketId,
    });
    console.log(`[CloudSync] ✅ Ticket ${ticketId} deleted for user ${userCode}`);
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
    const { error } = await supabase
      .from("agenda_settings")
      .upsert(
        {
          id: "default",
          settings: settings as unknown as Json,
          updated_at: new Date().toISOString(),
        },
        { onConflict: "id" }
      );
    if (error) {
      console.error("[CloudSync] updateAgendaSettings error:", error.message);
      throw error;
    }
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

  subscribeToAgendaChanges(onChange: () => void): () => void {
    const channel = supabase
      .channel("agenda-numbers-changes")
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "agenda_numbers" },
        () => onChange()
      )
      .subscribe((status, error) => {
        if (status === "SUBSCRIBED") {
          onChange();
        } else if (status === "CHANNEL_ERROR" || status === "TIMED_OUT") {
          console.error("[CloudSync] Agenda realtime subscription failed:", status, error);
        }
      });

    return () => {
      void supabase.removeChannel(channel).catch(error => {
        console.error("[CloudSync] Failed to remove agenda realtime subscription:", error);
      });
    };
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
      const { error } = await (supabase.from("agenda_numbers") as any)
        .upsert(rows, { onConflict: "date" });

      if (error) {
        console.error("[CloudSync] Failed to save monthly agenda:", error);
        throw error;
      }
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
