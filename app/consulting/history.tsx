import { TicketDisplay } from '@/components/TicketDisplay';
import { useTickets } from '@/hooks/useTickets';
import { Ticket } from '@/models/Ticket';
import { router } from 'expo-router';
import React from 'react';
import {
    RefreshControl,
    ScrollView,
    StyleSheet,
    Text
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { AppPalette } from '@/constants/Colors';

export default function TicketHistoryScreen() {
  const { tickets, loading, error, loadTickets, deleteTicket } = useTickets();

  // Handle modify ticket
  const handleModifyTicket = (ticket: Ticket) => {
    router.push({
      pathname: '/(tabs)',
      params: { ticketId: ticket.ticketId, ticket: JSON.stringify(ticket) }
    });
  };

  return (
    <SafeAreaView style={styles.container} edges={['left', 'right', 'bottom']}>
      <ScrollView 
        contentContainerStyle={styles.content}
        refreshControl={
          <RefreshControl
            refreshing={loading}
            onRefresh={loadTickets}
            colors={[AppPalette.primary]}
            tintColor={AppPalette.primary}
          />
        }
      >
        {tickets.length === 0 ? (
          <Text style={styles.emptyText}>No tickets yet.</Text>
        ) : (
          tickets.map((ticket) => (
            <TicketDisplay
              key={ticket.ticketId}
              ticket={ticket}
              onModify={handleModifyTicket}
              onDelete={deleteTicket}
            />
          ))
        )}
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: AppPalette.background,
  },
  content: {
    padding: 16,
    width: '100%',
    maxWidth: 960,
    alignSelf: 'center',
  },
  emptyText: {
    color: AppPalette.mutedText,
    fontStyle: 'italic',
    textAlign: 'center',
    marginTop: 20,
  },
});
