import { useCallback, useEffect, useRef, useState } from 'react';
import { ticketRepository } from '../data/ticketRepository';
import type { Ticket } from '../models/Ticket';

const PAGE_SIZE = 25;

export function useTicketHistory() {
  const [tickets, setTickets] = useState<Ticket[]>([]);
  const [initialLoading, setInitialLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [hasMore, setHasMore] = useState(true);
  const busy = useRef(false);
  const offset = useRef(0);
  const generation = useRef(0);
  const mounted = useRef(false);

  const reload = useCallback(async (manual = false) => {
    const request = ++generation.current;
    busy.current = true;
    if (manual) setRefreshing(true);
    try {
      const page = await ticketRepository.getTicketsPage(PAGE_SIZE, 0);
      if (!mounted.current || request !== generation.current) return;
      setTickets(page);
      offset.current = page.length;
      setHasMore(page.length === PAGE_SIZE);
      setError(null);
    } catch (cause) {
      if (mounted.current && request === generation.current) {
        setError(cause instanceof Error ? cause.message : 'Could not load ticket history.');
      }
    } finally {
      if (mounted.current && request === generation.current) {
        busy.current = false;
        setInitialLoading(false);
        setRefreshing(false);
      }
    }
  }, []);

  const loadMore = useCallback(async () => {
    if (busy.current || !hasMore) return;
    busy.current = true;
    const request = generation.current;
    try {
      const page = await ticketRepository.getTicketsPage(PAGE_SIZE, offset.current);
      if (!mounted.current || request !== generation.current) return;
      offset.current += page.length;
      setHasMore(page.length === PAGE_SIZE);
      setTickets(current => {
        const ids = new Set(current.map(ticket => ticket.ticketId));
        return [...current, ...page.filter(ticket => !ids.has(ticket.ticketId))];
      });
      setError(null);
    } catch (cause) {
      if (mounted.current && request === generation.current) {
        setError(cause instanceof Error ? cause.message : 'Could not load more tickets.');
      }
    } finally {
      if (request === generation.current) busy.current = false;
    }
  }, [hasMore]);

  useEffect(() => {
    mounted.current = true;
    const unsubscribe = ticketRepository.subscribe((type, ticket) => {
      if (type === 'update' && ticket && !busy.current) {
        setTickets(current => current.map(item => item.ticketId === ticket.ticketId ? ticket : item));
      } else {
        void reload();
      }
    });
    void reload();
    return () => {
      mounted.current = false;
      generation.current++;
      unsubscribe();
    };
  }, [reload]);

  const refresh = useCallback(() => { void reload(true); }, [reload]);
  return { tickets, initialLoading, refreshing, error, refresh, loadMore };
}
