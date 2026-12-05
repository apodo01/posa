import { useState, useEffect, useCallback } from 'react';
import { Ticket } from '../models/Ticket';
import { ticketRepository } from '../data/ticketRepository';
import { authStore } from '../services/auth/store';
import { generateQRData } from '../services/qrService';

export function useTickets() {
  const [tickets, setTickets] = useState<Ticket[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<Error | null>(null);

  // Load tickets
  const loadTickets = useCallback(async () => {
    try {
      setLoading(true);
      setError(null);
      const data = await ticketRepository.getAllTickets();
      setTickets(data);
    } catch (err) {
      setError(err instanceof Error ? err : new Error('Failed to load tickets'));
    } finally {
      setLoading(false);
    }
  }, []);

  // Fetch the signed-in user's tickets for one date and store them locally
  const fetchTicketsByCode = useCallback(async (code: string, date: Date) => {
    try {
      setLoading(true);
      setError(null);
      console.log(`[useTickets] Fetching tickets for code ${code}...`);
      const result = await ticketRepository.fetchAndStoreTicketsByCode(code, date);
      console.log(`[useTickets] Fetched ${result.fetched} tickets, stored ${result.stored} locally`);

      // Reload tickets to show the newly fetched ones
      const data = await ticketRepository.getAllTickets();
      setTickets(data);

      return result;
    } catch (err) {
      setError(err instanceof Error ? err : new Error('Failed to fetch tickets by code'));
      throw err;
    } finally {
      setLoading(false);
    }
  }, []);

  // Filter tickets (fixed implementation)
  const filterTickets = useCallback((query: string = ''): Ticket[] => {
    if (!query.trim()) return tickets;
    
    const lowercaseQuery = query.toLowerCase();
    return tickets.filter(ticket => 
      ticket.ticketId.toLowerCase().includes(lowercaseQuery) ||
      (ticket.code && ticket.code.toLowerCase().includes(lowercaseQuery))
    );
  }, [tickets]);

  // Create ticket with QR generation
  const createTicket = useCallback(async (ticket: Ticket) => {
    try {
      setError(null);
      const session = authStore.getSession();
      const ticketWithUserCode = { ...ticket, code: session.code || ticket.code || '' };
      const qrData = await generateQRData(ticketWithUserCode);
      const newTicket = await ticketRepository.createTicket({ ...ticketWithUserCode, qrData });
      return newTicket;
    } catch (err) {
      setError(err instanceof Error ? err : new Error('Failed to create ticket'));
      throw err;
    }
  }, []);

  // Verify QR code
  const verifyQRCode = useCallback(async (qrData: string) => {
    try {
      const data = JSON.parse(qrData);
      if (!data?.ticketId) throw new Error('Invalid QR data');
      
      const ticket = await ticketRepository.getTicketById(data.ticketId);
      if (!ticket) throw new Error('Ticket not found');
      
      return { isValid: true, ticket };
    } catch (err) {
      return {
        isValid: false,
        error: err instanceof Error ? err : new Error('Verification failed')
      };
    }
  }, []);

  // Subscription logic (fixed async handling)
  useEffect(() => {
    let isMounted = true;

    const loadAndSubscribe = async () => {
      await loadTickets();
      
      const unsubscribe = ticketRepository.subscribe((eventType, ticket) => {
        if (!isMounted || !ticket) return;

        switch (eventType) {
          case 'create':
            setTickets(prev => {
              if (prev.some(t => t.ticketId === ticket.ticketId)) return prev;
              const updated = [...prev, ticket];
              return updated.sort((a, b) => {
                const timeA = a.timestamp || new Date(a.date + ' ' + a.time).getTime();
                const timeB = b.timestamp || new Date(b.date + ' ' + b.time).getTime();
                return timeB - timeA;
              });
            });
            break;
          case 'update':
            setTickets(prev => 
              prev.map(t => t.ticketId === ticket.ticketId ? ticket : t)
            );
            break;
          case 'delete':
            setTickets(prev => 
              prev.filter(t => t.ticketId !== ticket.ticketId)
            );
            break;
          case 'load':
            loadTickets();
            break;
        }
      });

      return unsubscribe;
    };

    const cleanupPromise = loadAndSubscribe();

    return () => {
      isMounted = false;
      cleanupPromise.then(unsubscribe => unsubscribe?.());
    };
  }, [loadTickets]);

  return {
    tickets,
    loading,
    error,
    loadTickets,
    fetchTicketsByCode,
    createTicket,
    // Wrap to preserve repository context (avoid losing `this` when passed as prop)
    updateTicket: useCallback(async (ticket: Ticket) => {
      return ticketRepository.updateTicket(ticket);
    }, []),
    deleteTicket: useCallback(async (ticketId: string) => {
      return ticketRepository.deleteTicket(ticketId);
    }, []),
    getTicketById: ticketRepository.getTicketById,
    filterTickets,
    verifyQRCode
  };
}