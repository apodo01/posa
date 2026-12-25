import { TicketDisplay } from '@/components/TicketDisplay';
import { useTicketHistory } from '@/hooks/useTicketHistory';
import { useScreenContentWidth } from '@/hooks/useScreenContentWidth';
import { ticketRepository } from '@/data/ticketRepository';
import type { Ticket } from '@/models/Ticket';
import { Ionicons } from '@expo/vector-icons';
import { router } from 'expo-router';
import React, { useCallback } from 'react';
import {
  ActivityIndicator,
  FlatList,
  Platform,
  RefreshControl,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { AppPalette } from '@/constants/Colors';
import { historyColumns } from '@/utils/responsiveLayout';

const MemoTicketDisplay = React.memo(TicketDisplay);

const modifyTicket = (ticket: Ticket) => {
  // Pass only ticketId — the editor loads the authoritative record from SQLite.
  router.push({
    pathname: '/(tabs)',
    params: { ticketId: ticket.ticketId },
  });
};

const deleteTicket = (ticketId: string) => {
  void ticketRepository.deleteTicket(ticketId).catch(error => {
    console.error('Failed to delete ticket:', error);
  });
};

export default function TicketHistoryScreen() {
  const {
    tickets,
    initialLoading,
    refreshing,
    loadingMore,
    error,
    refresh,
    loadMore,
    searchQuery,
    setSearchQuery,
  } = useTicketHistory();
  const columns = historyColumns(useScreenContentWidth());

  const renderItem = useCallback(({ item }: { item: Ticket }) => (
    <View style={{ width: `${100 / columns}%`, padding: 6 }}>
      <MemoTicketDisplay ticket={item} onModify={modifyTicket} onDelete={deleteTicket} />
    </View>
  ), [columns]);

  const handleEndReached = useCallback(() => {
    void loadMore();
  }, [loadMore]);

  const listFooter = loadingMore ? (
    <View style={styles.footer}>
      <ActivityIndicator size="small" color={AppPalette.primary} />
    </View>
  ) : error && tickets.length > 0 ? (
    <Text style={styles.emptyText}>{error}</Text>
  ) : undefined;

  return (
    <SafeAreaView style={styles.container} edges={['left', 'right', 'bottom']}>
      <View style={styles.searchRow}>
        <View style={styles.searchBox}>
          <Ionicons name="search-outline" size={18} color={AppPalette.mutedText} />
          <TextInput
            value={searchQuery}
            onChangeText={setSearchQuery}
            placeholder="Search by ID or date (e.g. 23/12/2026)"
            placeholderTextColor={AppPalette.mutedText}
            style={styles.searchInput}
            returnKeyType="search"
            autoCorrect={false}
            autoCapitalize="none"
          />
          {searchQuery.length > 0 && (
            <TouchableOpacity
              accessibilityRole="button"
              accessibilityLabel="Clear search"
              onPress={() => setSearchQuery('')}
              hitSlop={8}
            >
              <Ionicons name="close-circle" size={18} color={AppPalette.mutedText} />
            </TouchableOpacity>
          )}
        </View>
      </View>
      {initialLoading ? (
        <View style={styles.center}><ActivityIndicator size="large" color={AppPalette.primary} /></View>
      ) : (
        <FlatList
          key={columns}
          numColumns={columns}
          style={styles.list}
          data={tickets}
          keyExtractor={item => item.ticketId}
          renderItem={renderItem}
          contentContainerStyle={styles.content}
          initialNumToRender={Math.max(6, columns * 3)}
          maxToRenderPerBatch={columns * 3}
          updateCellsBatchingPeriod={50}
          windowSize={5}
          removeClippedSubviews={Platform.OS === 'android'}
          keyboardShouldPersistTaps="handled"
          onEndReached={handleEndReached}
          onEndReachedThreshold={0.5}
          refreshControl={
            <RefreshControl
              refreshing={refreshing}
              onRefresh={refresh}
              colors={[AppPalette.primary]}
              tintColor={AppPalette.primary}
            />
          }
          ListEmptyComponent={
            <Text style={styles.emptyText}>
              {error || (searchQuery.trim() ? 'No matching tickets.' : 'No tickets yet.')}
            </Text>
          }
          ListFooterComponent={listFooter}
        />
      )}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: AppPalette.background },
  searchRow: {
    paddingHorizontal: 16,
    paddingTop: 10,
    paddingBottom: 6,
    width: '100%',
    maxWidth: 960,
    alignSelf: 'center',
  },
  searchBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: AppPalette.surface,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: AppPalette.borderLight,
    paddingHorizontal: 12,
    height: 42,
  },
  searchInput: {
    flex: 1,
    color: AppPalette.text,
    fontSize: 14,
    paddingVertical: 0,
  },
  list: { flex: 1 },
  center: { flex: 1, justifyContent: 'center', alignItems: 'center' },
  content: { paddingHorizontal: 16, paddingBottom: 16, paddingTop: 6, width: '100%', maxWidth: 960, alignSelf: 'center' },
  footer: { paddingVertical: 16, alignItems: 'center' },
  emptyText: { color: AppPalette.mutedText, fontStyle: 'italic', textAlign: 'center', marginTop: 20 },
});
