import { useCallback, useEffect, useRef, useState } from 'react';
import { ticketRepository, type TicketHistoryCursor } from '../data/ticketRepository';
import type { Ticket } from '../models/Ticket';

// Divisible by 1, 2, 3, and 4 columns so grid rows stay balanced.
const PAGE_SIZE = 24;
const SEARCH_LIMIT = 120;

function compareHistoryOrder(a: Ticket, b: Ticket): number {
  const timeDiff = (b.timestamp ?? 0) - (a.timestamp ?? 0);
  if (timeDiff !== 0) return timeDiff;
  return b.ticketId.localeCompare(a.ticketId);
}

function cursorFromTicket(ticket: Ticket | undefined): TicketHistoryCursor | undefined {
  if (!ticket || typeof ticket.timestamp !== 'number') return undefined;
  return { timestamp: ticket.timestamp, ticketId: ticket.ticketId };
}

export function useTicketHistory() {
  const [tickets, setTickets] = useState<Ticket[]>([]);
  const [initialLoading, setInitialLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [hasMore, setHasMore] = useState(true);
  const [searchQuery, setSearchQuery] = useState('');

  const busy = useRef(false);
  const loadedCount = useRef(0);
  const lastCursor = useRef<TicketHistoryCursor | undefined>(undefined);
  const generation = useRef(0);
  const mounted = useRef(false);
  const searchQueryRef = useRef('');

  useEffect(() => {
    searchQueryRef.current = searchQuery;
  }, [searchQuery]);

  const reload = useCallback(async (manual = false, preserveWindow = false) => {
    const request = ++generation.current;
    busy.current = true;
    setLoadingMore(false);
    if (manual) setRefreshing(true);

    const activeQuery = searchQueryRef.current.trim();
    const limit = preserveWindow ? Math.max(PAGE_SIZE, loadedCount.current) : PAGE_SIZE;

    try {
      const page = activeQuery
        ? await ticketRepository.searchTickets(activeQuery, SEARCH_LIMIT)
        : await ticketRepository.getTicketsPage(limit, 0);
      if (!mounted.current || request !== generation.current) return;
      setTickets(page);
      loadedCount.current = page.length;
      lastCursor.current = activeQuery ? undefined : cursorFromTicket(page[page.length - 1]);
      setHasMore(!activeQuery && page.length === limit);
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
    if (busy.current || !hasMore || searchQueryRef.current.trim()) return;
    busy.current = true;
    setLoadingMore(true);
    const request = generation.current;
    try {
      const page = await ticketRepository.getTicketsPage(
        PAGE_SIZE,
        loadedCount.current,
        lastCursor.current,
      );
      if (!mounted.current || request !== generation.current) return;
      if (page.length > 0) {
        lastCursor.current = cursorFromTicket(page[page.length - 1]);
      }
      setHasMore(page.length === PAGE_SIZE);
      setTickets(current => {
        const ids = new Set(current.map(ticket => ticket.ticketId));
        const next = [...current, ...page.filter(ticket => !ids.has(ticket.ticketId))];
        loadedCount.current = next.length;
        return next;
      });
      setError(null);
    } catch (cause) {
      if (mounted.current && request === generation.current) {
        setError(cause instanceof Error ? cause.message : 'Could not load more tickets.');
      }
    } finally {
      if (request === generation.current) {
        busy.current = false;
        if (mounted.current) setLoadingMore(false);
      }
    }
  }, [hasMore]);

  useEffect(() => {
    const generationRef = generation;
    mounted.current = true;
    const unsubscribe = ticketRepository.subscribe((type, ticket) => {
      if (!mounted.current) return;
      const isSearching = searchQueryRef.current.trim().length > 0;

      if (type === 'load' || isSearching) {
        // Keep the user's loaded window intact instead of snapping back to page 1.
        void reload(false, true);
        return;
      }

      if (type === 'create' && ticket) {
        setTickets(current => {
          if (current.some(item => item.ticketId === ticket.ticketId)) return current;
          const next = [ticket, ...current].sort(compareHistoryOrder);
          loadedCount.current = next.length;
          lastCursor.current = cursorFromTicket(next[next.length - 1]);
          return next;
        });
        return;
      }

      if (type === 'update' && ticket) {
        setTickets(current => {
          if (!current.some(item => item.ticketId === ticket.ticketId)) return current;
          const next = current.map(item => item.ticketId === ticket.ticketId ? ticket : item);
          const needsSort = current.some(
            item => item.ticketId === ticket.ticketId && item.timestamp !== ticket.timestamp,
          );
          const ordered = needsSort ? next.sort(compareHistoryOrder) : next;
          lastCursor.current = cursorFromTicket(ordered[ordered.length - 1]);
          return ordered;
        });
        return;
      }

      if (type === 'delete' && ticket) {
        setTickets(current => {
          const next = current.filter(item => item.ticketId !== ticket.ticketId);
          loadedCount.current = next.length;
          lastCursor.current = cursorFromTicket(next[next.length - 1]);
          return next;
        });
        return;
      }

      void reload(false, true);
    });

    const initialRequest = ++generationRef.current;
    busy.current = true;
    void ticketRepository.getTicketsPage(PAGE_SIZE, 0).then(page => {
      if (!mounted.current || initialRequest !== generationRef.current) return;
      setTickets(page);
      loadedCount.current = page.length;
      lastCursor.current = cursorFromTicket(page[page.length - 1]);
      setHasMore(page.length === PAGE_SIZE);
      setError(null);
    }).catch(cause => {
      if (mounted.current && initialRequest === generationRef.current) {
        setError(cause instanceof Error ? cause.message : 'Could not load ticket history.');
      }
    }).finally(() => {
      if (mounted.current && initialRequest === generationRef.current) {
        busy.current = false;
        setInitialLoading(false);
        setRefreshing(false);
      }
    });

    return () => {
      mounted.current = false;
      generationRef.current++;
      unsubscribe();
    };
  }, [reload]);

  const initialSearchEffect = useRef(true);
  useEffect(() => {
    if (initialSearchEffect.current) {
      initialSearchEffect.current = false;
      return;
    }
    const timer = setTimeout(() => {
      void reload(false, false);
    }, 150);
    return () => clearTimeout(timer);
  }, [searchQuery, reload]);

  const refresh = useCallback(() => { void reload(true, false); }, [reload]);
  return { tickets, initialLoading, refreshing, loadingMore, error, refresh, loadMore, searchQuery, setSearchQuery };
}
