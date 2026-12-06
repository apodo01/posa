import { AppPalette } from '@/constants/Colors';
import { CloudSync } from '@/services/cloudSync';
import { broadcastService, type BroadcastPayload, type LiveInputItem } from '@/services/broadcastService';
import { ra9mRabee7Service } from '@/services/ra9mRabee7Service';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { useFocusEffect } from 'expo-router';
import {
  Animated,
  ScrollView,
  StyleSheet,
  Text,
  View,
  useWindowDimensions,
} from 'react-native';

const DISPLAY_TIMEOUT_MS = 20_000;

type AgendaNumber = { date: string; number: string; timestamp?: number };

function hasLiveTicketContent(items: LiveInputItem[]): boolean {
  return items.some(item =>
    item.number.trim().length > 0 || (Number.isFinite(Number(item.price)) && Number(item.price) > 0),
  );
}

function isDisplayPayload(payload: BroadcastPayload | null): payload is Exclude<BroadcastPayload, { type: 'randomNumber' }> {
  if (!payload || payload.type === 'randomNumber') return false;
  if (payload.type === 'liveInput') return hasLiveTicketContent(payload.items);
  return true;
}

function formatPrice(price: number): string {
  return (Number.isFinite(Number(price)) ? Number(price) : 0).toFixed(2);
}

export default function ReceiverScreen() {
  const { width, height } = useWindowDimensions();
  const isLandscape = width > height;
  const isWide = width >= 700;
  const [last, setLast] = useState<Exclude<BroadcastPayload, { type: 'randomNumber' }> | null>(null);
  const [winningNumber, setWinningNumber] = useState<AgendaNumber | null>(null);
  const pulse = useRef(new Animated.Value(0.94)).current;

  useFocusEffect(useCallback(() => {
    // Reuse the latest live ticket when switching screens; ignore expired customer data.
    const previous = broadcastService.getLast();
    setLast(
      isDisplayPayload(previous) && Date.now() - previous.at < DISPLAY_TIMEOUT_MS
        ? previous
        : null,
    );
    const unsubscribe = broadcastService.subscribe(payload => {
      if (isDisplayPayload(payload)) setLast(payload);
      else setLast(null);
    });
    return unsubscribe;
  }, []));

  useEffect(() => {
    if (!last) return;
    const remaining = Math.max(0, DISPLAY_TIMEOUT_MS - (Date.now() - last.at));
    const timeout = setTimeout(() => setLast(null), remaining);
    return () => clearTimeout(timeout);
  }, [last]);

  useEffect(() => {
    let active = true;
    const refreshWinningNumber = async () => {
      const latest = await ra9mRabee7Service.getMostRecentNumber();
      if (active) setWinningNumber(latest);
    };

    void refreshWinningNumber();
    const unsubscribe = CloudSync.subscribeToAgendaChanges(change => {
      if (!change?.date) return;
      if (change.eventType === 'DELETE') {
        void refreshWinningNumber();
      } else if (change.number) {
        setWinningNumber({ date: `${change.date.slice(0, 10)}T00:00:00`, number: change.number, timestamp: Date.now() });
      }
    });

    return () => {
      active = false;
      unsubscribe();
    };
  }, []);

  useEffect(() => {
    const animation = Animated.loop(
      Animated.sequence([
        Animated.timing(pulse, { toValue: 1.04, duration: 850, useNativeDriver: true }),
        Animated.timing(pulse, { toValue: 0.94, duration: 850, useNativeDriver: true }),
      ]),
    );
    animation.start();
    return () => animation.stop();
  }, [pulse, winningNumber?.number, last?.at]);

  const contentMaxWidth = isWide ? 1180 : 680;
  const numberFontSize = Math.min(240, Math.max(68, Math.min(width * 0.28, height * 0.38)));
  const activeLiveInput = last?.type === 'liveInput' ? last : null;
  const activeScanResult = last?.type === 'scanResult' ? last : null;
  const items = activeLiveInput?.items ?? activeScanResult?.items ?? [];
  const totalStake = activeScanResult?.totalStake ?? items.reduce((sum, item) => sum + (Number(item.price) || 0), 0);
  const resultTitle = activeScanResult
    ? activeScanResult.isWin === true
      ? 'WINNER'
      : activeScanResult.isWin === false
        ? 'NOT A WINNER'
        : activeScanResult.message || 'RESULT'
    : null;
  const shownWinningNumber = activeScanResult ? activeScanResult.winningNumber : winningNumber?.number;

  return (
    <View style={styles.screen}>
      <ScrollView
        contentContainerStyle={[
          styles.scrollContent,
          { padding: width < 380 ? 12 : isLandscape ? 22 : 16, minHeight: Math.max(0, height - 8) },
        ]}
        showsVerticalScrollIndicator={false}
      >
        <View
          style={[
            styles.panel,
            { maxWidth: contentMaxWidth },
            isLandscape && isWide ? styles.panelLandscape : null,
          ]}
        >
          <View style={[styles.hero, isLandscape && isWide ? styles.heroLandscape : null]}>
            {(activeLiveInput || activeScanResult) && (
              <Text style={styles.sectionLabel}>
                {activeLiveInput ? 'CURRENT TICKET' : 'TICKET RESULT'}
              </Text>
            )}

            {activeLiveInput ? (
              <Text style={[styles.heroWord, isLandscape && styles.heroWordLandscape]}>LIVE</Text>
            ) : activeScanResult ? (
              <Text
                adjustsFontSizeToFit
                numberOfLines={2}
                style={[
                  styles.heroWord,
                  isLandscape && styles.heroWordLandscape,
                  activeScanResult.isWin === true
                    ? styles.winText
                    : activeScanResult.isWin === false
                      ? styles.lossText
                      : styles.neutralText,
                ]}
              >
                {resultTitle}
              </Text>
            ) : shownWinningNumber ? (
              <Animated.Text
                adjustsFontSizeToFit
                numberOfLines={1}
                style={[styles.winningNumber, { fontSize: numberFontSize, transform: [{ scale: pulse }] }]}
              >
                {shownWinningNumber}
              </Animated.Text>
            ) : (
              <Text style={styles.waitingMark}>—</Text>
            )}

            {activeLiveInput ? (
              <Text style={styles.subLabel}>Numbers and prices</Text>
            ) : activeScanResult ? (
              <>
                {typeof activeScanResult.payout === 'number' && activeScanResult.isWin === true && (
                  <Text style={styles.payout}>{formatPrice(activeScanResult.payout)} DH</Text>
                )}
                {typeof activeScanResult.payout === 'number' && activeScanResult.isWin === false && (
                  <Text style={styles.payoutMuted}>0.00 DH</Text>
                )}
                {activeScanResult.message && activeScanResult.isWin == null && (
                  <Text style={styles.resultMessage}>{activeScanResult.message}</Text>
                )}
              </>
            ) : winningNumber ? (
              <Text style={styles.subLabel}>
                {new Date(winningNumber.date).toLocaleDateString()}
              </Text>
            ) : (
              <Text style={styles.subLabel}>No winning number yet</Text>
            )}
          </View>

          {(activeLiveInput || activeScanResult) && (
            <View style={[styles.details, isLandscape && isWide ? styles.detailsLandscape : null]}>
              {activeScanResult && shownWinningNumber && (
                <View style={styles.winningNumberRow}>
                  <Text style={styles.detailLabel}>Winning number</Text>
                  <Text style={styles.winningNumberSmall}>{shownWinningNumber}</Text>
                </View>
              )}

              {items.length > 0 ? (
                <View style={styles.itemList}>
                  {items.map((item, index) => (
                    <View key={`${item.number}-${index}`} style={styles.itemRow}>
                      <Text style={styles.itemNumber}>{item.number || '—'}</Text>
                      <Text style={styles.itemPrice}>
                        {Number.isFinite(Number(item.price)) && Number(item.price) > 0
                          ? `${formatPrice(item.price)} DH`
                          : '—'}
                      </Text>
                    </View>
                  ))}
                </View>
              ) : (
                <Text style={styles.emptyItems}>No ticket entries</Text>
              )}

              <View style={styles.totalRow}>
                <Text style={styles.totalLabel}>TOTAL STAKE</Text>
                <Text style={styles.totalValue}>{formatPrice(totalStake)} DH</Text>
              </View>
              {activeScanResult?.ticketId && (
                <Text style={styles.ticketId}>Ticket {activeScanResult.ticketId}</Text>
              )}
            </View>
          )}
        </View>
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: '#081626' },
  scrollContent: { flexGrow: 1, width: '100%', alignItems: 'center', justifyContent: 'center' },
  panel: {
    width: '100%',
    flexGrow: 1,
    justifyContent: 'center',
    gap: 14,
    alignSelf: 'center',
  },
  panelLandscape: { flexDirection: 'row', alignItems: 'stretch' },
  hero: {
    flexGrow: 1,
    minHeight: 240,
    justifyContent: 'center',
    alignItems: 'center',
    padding: 18,
    borderRadius: 22,
    backgroundColor: '#10263b',
    borderWidth: 1,
    borderColor: '#1c3a54',
  },
  heroLandscape: { flex: 1.1, minHeight: 0 },
  sectionLabel: {
    color: '#a9c2d8',
    fontSize: 14,
    fontWeight: '800',
    letterSpacing: 2,
    textAlign: 'center',
  },
  winningNumber: {
    color: '#ffffff',
    fontWeight: '900',
    letterSpacing: 4,
    textAlign: 'center',
    textShadowColor: '#39a8ff',
    textShadowOffset: { width: 0, height: 0 },
    textShadowRadius: 24,
    marginVertical: 8,
  },
  heroWord: {
    color: '#ffffff',
    fontSize: 48,
    fontWeight: '900',
    textAlign: 'center',
    marginVertical: 8,
  },
  heroWordLandscape: { fontSize: 42 },
  winText: { color: '#66e0a3' },
  lossText: { color: '#ff8b8b' },
  neutralText: { color: '#ffffff' },
  waitingMark: { color: '#ffffff', fontSize: 76, fontWeight: '300', marginVertical: 8 },
  subLabel: { color: '#b7c9d8', fontSize: 16, textAlign: 'center', marginTop: 6 },
  payout: { color: '#74e5ac', fontSize: 26, fontWeight: '800', textAlign: 'center', marginTop: 4 },
  payoutMuted: { color: '#d5e0e9', fontSize: 24, fontWeight: '700', textAlign: 'center', marginTop: 4 },
  resultMessage: { color: '#dbe8f2', fontSize: 19, fontWeight: '700', textAlign: 'center', marginTop: 6 },
  details: {
    flexGrow: 1,
    padding: 18,
    borderRadius: 22,
    backgroundColor: AppPalette.surface,
    borderWidth: 1,
    borderColor: AppPalette.borderLight,
    justifyContent: 'center',
  },
  detailsLandscape: { flex: 0.9 },
  winningNumberRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingBottom: 12,
    marginBottom: 6,
    borderBottomWidth: 1,
    borderBottomColor: AppPalette.borderLight,
  },
  detailLabel: { color: AppPalette.mutedText, fontSize: 15, fontWeight: '600' },
  winningNumberSmall: { color: AppPalette.primary, fontSize: 25, fontWeight: '900', letterSpacing: 2 },
  itemList: { gap: 2 },
  itemRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 8,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: AppPalette.borderLight,
  },
  itemNumber: { color: AppPalette.text, fontSize: 24, fontWeight: '800', letterSpacing: 1 },
  itemPrice: { color: AppPalette.success, fontSize: 20, fontWeight: '700' },
  emptyItems: { color: AppPalette.mutedText, fontSize: 16, textAlign: 'center', paddingVertical: 16 },
  totalRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingTop: 14,
    marginTop: 8,
    borderTopWidth: 1,
    borderTopColor: AppPalette.borderLight,
  },
  totalLabel: { color: AppPalette.mutedText, fontSize: 13, fontWeight: '800', letterSpacing: 1 },
  totalValue: { color: AppPalette.text, fontSize: 22, fontWeight: '900' },
  ticketId: { color: AppPalette.mutedText, fontSize: 12, marginTop: 10, textAlign: 'right' },
});
