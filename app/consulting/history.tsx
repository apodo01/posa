import { TicketDisplay } from '@/components/TicketDisplay';
import { useTicketHistory } from '@/hooks/useTicketHistory';
import { useScreenContentWidth } from '@/hooks/useScreenContentWidth';
import { ticketRepository } from '@/data/ticketRepository';
import type { Ticket } from '@/models/Ticket';
import { router } from 'expo-router';
import React, { useCallback } from 'react';
import {
  ActivityIndicator, FlatList, RefreshControl, StyleSheet, Text, View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { AppPalette } from '@/constants/Colors';
import { historyColumns } from '@/utils/responsiveLayout';

const MemoTicketDisplay = React.memo(TicketDisplay);

const modifyTicket = (ticket: Ticket) => {
  router.push({
    pathname: '/(tabs)',
    params: { ticketId: ticket.ticketId, ticket: JSON.stringify(ticket) },
  });
};

const deleteTicket = (ticketId: string) => {
  void ticketRepository.deleteTicket(ticketId).catch(error => {
    console.error('Failed to delete ticket:', error);
  });
};

export default function TicketHistoryScreen() {
  const { tickets, initialLoading, refreshing, error, refresh, loadMore } = useTicketHistory();
  const columns = historyColumns(useScreenContentWidth());
  const renderItem = useCallback(({ item }: { item: Ticket }) => (
    <View style={{ width: `${100 / columns}%`, padding: 6 }}>
      <MemoTicketDisplay ticket={item} onModify={modifyTicket} onDelete={deleteTicket} />
    </View>
  ), [columns]);

  return (
    <SafeAreaView style={styles.container} edges={['left', 'right', 'bottom']}>
      {initialLoading ? (
        <View style={styles.center}><ActivityIndicator size="large" /></View>
      ) : (
        <FlatList
          key={columns}
          numColumns={columns}
          style={styles.list}
          data={tickets}
          keyExtractor={item => item.ticketId}
          renderItem={renderItem}
          contentContainerStyle={styles.content}
          initialNumToRender={6}
          maxToRenderPerBatch={6}
          windowSize={5}
          onEndReached={() => { void loadMore(); }}
          onEndReachedThreshold={0.5}
          refreshControl={
            <RefreshControl refreshing={refreshing} onRefresh={refresh}
              colors={[AppPalette.primary]} tintColor={AppPalette.primary} />
          }
          ListEmptyComponent={<Text style={styles.emptyText}>{error || 'No tickets yet.'}</Text>}
          ListFooterComponent={error && tickets.length > 0 ? <Text style={styles.emptyText}>{error}</Text> : undefined}
        />
      )}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: AppPalette.background },
  list: { flex: 1 },
  center: { flex: 1, justifyContent: 'center', alignItems: 'center' },
  content: { padding: 16, width: '100%', maxWidth: 960, alignSelf: 'center' },
  emptyText: { color: AppPalette.mutedText, fontStyle: 'italic', textAlign: 'center', marginTop: 20 },
});
