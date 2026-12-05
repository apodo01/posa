import { broadcastService, type BroadcastPayload } from '@/services/broadcastService';
import React, { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Alert, StyleSheet, Text, TouchableOpacity, useWindowDimensions, View } from 'react-native';
import { useOrientation } from '@/hooks/useOrientation';
import type { BlePeerSnapshot } from '@/services/blePeerTransport';
import { AppPalette } from '@/constants/Colors';

type BlePeerTransport = typeof import('@/services/blePeerTransport')['blePeerTransport'];

export default function ReceiverScreen() {
  const orientation = useOrientation();
  const { width } = useWindowDimensions();
  const [last, setLast] = useState<BroadcastPayload | null>(broadcastService.getLast());
  const [ble, setBle] = useState<BlePeerSnapshot>({ mode: null, status: 'idle', peers: [] });
  const blePeerTransportRef = useRef<BlePeerTransport | null>(null);
  const blePeerTransportPromiseRef = useRef<Promise<BlePeerTransport> | null>(null);
  const bleStatusUnsubscribeRef = useRef<(() => void) | null>(null);
  const isLandscape = orientation === 'landscape';
  const isWideLandscape = orientation === 'landscape' && width > 800;

  const loadBlePeerTransport = async (): Promise<BlePeerTransport> => {
    if (blePeerTransportRef.current) {
      return blePeerTransportRef.current;
    }

    if (!blePeerTransportPromiseRef.current) {
      blePeerTransportPromiseRef.current = import('@/services/blePeerTransport')
        .then(({ blePeerTransport }) => {
          blePeerTransportRef.current = blePeerTransport;
          bleStatusUnsubscribeRef.current = blePeerTransport.subscribeStatus(setBle);
          return blePeerTransport;
        })
        .catch(error => {
          blePeerTransportPromiseRef.current = null;
          throw error;
        });
    }

    return blePeerTransportPromiseRef.current;
  };

  useEffect(() => {
    const unsub = broadcastService.subscribe((p) => setLast(p));
    return unsub;
  }, []);

  useEffect(() => () => bleStatusUnsubscribeRef.current?.(), []);

  const reportError = (error: unknown) => {
    const message = error instanceof Error ? error.message : String(error);
    setBle({ mode: null, status: 'error', error: message, peers: [] });
    Alert.alert('BLE connection failed', message);
  };

  const startEmitter = async () => {
    setBle({ mode: 'emitter', status: 'starting', peers: [] });
    try {
      await (await loadBlePeerTransport()).startEmitter();
    } catch (error) {
      reportError(error);
    }
  };

  const scanForEmitters = async () => {
    setBle({ mode: 'receiver', status: 'starting', peers: [] });
    try {
      await (await loadBlePeerTransport()).scanForEmitters();
    } catch (error) {
      reportError(error);
    }
  };

  const connectToEmitter = async (peerId: string) => {
    try {
      await (await loadBlePeerTransport()).connectToEmitter(peerId);
    } catch (error) {
      reportError(error);
    }
  };

  const disconnect = async () => {
    try {
      await blePeerTransportRef.current?.disconnect();
    } catch (error) {
      reportError(error);
    }
  };

  const isBusy = ble.status === 'starting' || ble.status === 'scanning' || ble.status === 'connecting';
  const emitterActive = ble.mode === 'emitter' && (ble.status === 'advertising' || ble.status === 'connected');
  const receiverActive = ble.mode === 'receiver' && ble.status === 'connected';
  const statusText = ble.status === 'advertising'
    ? 'Ready — scan for this device from Device B.'
    : ble.status === 'scanning'
      ? 'Searching nearby for an emitter…'
      : ble.status === 'connecting'
        ? 'Connecting to the emitter…'
        : ble.status === 'connected'
          ? ble.mode === 'emitter' ? 'Receiver connected.' : 'Connected to emitter.'
          : ble.status === 'error'
            ? ble.error
            : 'Not connected';

  return (
    <View style={[styles.container, isLandscape && styles.containerLandscape]}>
      <View style={styles.content}>
        <Text style={[styles.title, isLandscape && styles.titleLandscape]}>
        📡 Two-device BLE link
      </Text>

      <Text style={[styles.transportInfo, isLandscape && styles.transportInfoLandscape]}>
        Android only · No internet or computer required
      </Text>

      <View style={styles.pairCard}>
        <Text style={styles.pairTitle}>Choose this phone&apos;s role</Text>
        <Text style={styles.pairStatus}>{statusText}</Text>
        <View style={styles.pairActions}>
          <TouchableOpacity
            accessibilityRole="button"
            style={[styles.pairButton, isBusy && styles.pairButtonDisabled]}
            onPress={startEmitter}
            disabled={isBusy || emitterActive}
          >
            <Text style={styles.pairButtonText}>
              {ble.mode === 'emitter' && ble.status === 'advertising' ? 'Emitter ready' : 'Start emitter'}
            </Text>
          </TouchableOpacity>
          <TouchableOpacity
            accessibilityRole="button"
            style={[styles.pairButton, styles.receiverButton, isBusy && styles.pairButtonDisabled]}
            onPress={scanForEmitters}
            disabled={isBusy || receiverActive}
          >
            <Text style={styles.pairButtonText}>
              {ble.status === 'scanning' ? 'Scanning…' : 'Find emitter'}
            </Text>
          </TouchableOpacity>
        </View>
        {ble.peers.map(peer => (
          <TouchableOpacity
            key={peer.id}
            accessibilityRole="button"
            style={styles.peerButton}
            onPress={() => connectToEmitter(peer.id)}
            disabled={isBusy || ble.status === 'connected'}
          >
            <Text style={styles.peerName}>{peer.name || 'S Device'}</Text>
            <Text style={styles.peerDetail}>Tap to connect · {peer.rssi} dBm</Text>
          </TouchableOpacity>
        ))}
        {isBusy && <ActivityIndicator style={styles.pairSpinner} color={AppPalette.primary} />}
        {ble.error && <Text style={styles.pairError}>{ble.error}</Text>}
        {ble.status !== 'idle' && (
          <TouchableOpacity style={styles.disconnectButton} onPress={disconnect}>
            <Text style={styles.disconnectButtonText}>Stop / disconnect</Text>
          </TouchableOpacity>
        )}
      </View>

      {!last ? (
        <View style={[styles.emptyState, isLandscape && styles.emptyStateLandscape]}>
          <Text style={[styles.empty, isLandscape && styles.emptyLandscape]}>
            📭 No data received yet...
          </Text>
          <Text style={[styles.emptySubtext, isLandscape && styles.emptySubtextLandscape]}>
            Start the emitter on one phone and find it from the other.
          </Text>
        </View>
      ) : last.type === 'scanResult' ? (
        <View style={[styles.card, isLandscape && styles.cardLandscape]}>
          <Text style={[styles.label, isLandscape && styles.labelLandscape]}>
            🎫 Scan Result
          </Text>
          <Text style={[
            styles.value,
            isLandscape && styles.valueLandscape,
            last.isWin === true
              ? styles.winValue
              : last.isWin === false
                ? styles.loseValue
                : { color: AppPalette.primary }
          ]}>
            {last.message ||
              (last.isWin === true
                ? '🎉 WINNER!'
                : last.isWin === false
                  ? '❌ NOT WINNER'
                  : 'Scan result')}
          </Text>
          {typeof last.payout === 'number' && (
            <Text style={[styles.meta, isLandscape && styles.metaLandscape]}>
              💰 Payout: {last.payout.toFixed(2)} DH
            </Text>
          )}
          {last.ticketId && (
            <Text style={[styles.meta, isLandscape && styles.metaLandscape]}>
              🆔 Ticket: {last.ticketId}
            </Text>
          )}
          <Text style={[styles.timestamp, isLandscape && styles.timestampLandscape]}>
            ⏰ {new Date(last.at).toLocaleString()}
          </Text>
        </View>
      ) : last.type === 'randomNumber' ? (
        <View style={[styles.card, isLandscape && styles.cardLandscape]}>
          <Text style={[styles.label, isLandscape && styles.labelLandscape]}>
            🎲 Random Number
          </Text>
          <Text style={[styles.number, isLandscape && styles.numberLandscape]}>
            {last.number}
          </Text>
          <Text style={[styles.timestamp, isLandscape && styles.timestampLandscape]}>
            ⏰ {new Date(last.at).toLocaleString()}
          </Text>
        </View>
      ) : last.type === 'liveInput' ? (
        <View style={[styles.card, isLandscape && styles.cardLandscape]}>
          <Text style={[styles.label, isLandscape && styles.labelLandscape]}>
            📝 Live Ticket Input
          </Text>
          {last.items.length === 0 ? (
            <Text style={[styles.empty, isLandscape && styles.emptyLandscape]}>
              No entries yet...
            </Text>
          ) : (
            <View style={[styles.liveInputContainer, isLandscape && styles.liveInputLandscape]}>
              {last.items.map((item, idx) => (
                <View key={idx} style={[styles.itemRow, isLandscape && styles.itemRowLandscape]}>
                  <Text style={[styles.itemNumber, isLandscape && styles.itemNumberLandscape]}>
                    #{item.number}
                  </Text>
                  <Text style={[styles.itemPrice, isLandscape && styles.itemPriceLandscape]}>
                    {Number(item.price).toFixed(2)} DH
                  </Text>
                  {item.isComplete && (
                    <Text style={[styles.completeBadge, isLandscape && styles.completeBadgeLandscape]}>
                      ✓ Complete
                    </Text>
                  )}
                </View>
              ))}
              <View style={[styles.totalBar, isLandscape && styles.totalBarLandscape]}>
                <Text style={[styles.totalLabel, isLandscape && styles.totalLabelLandscape]}>
                  💰 Total
                </Text>
                <Text style={[styles.totalValue, isLandscape && styles.totalValueLandscape]}>
                  {last.items.reduce((s, it) => s + (Number(it.price) || 0), 0).toFixed(2)} DH
                </Text>
              </View>
            </View>
          )}
          <Text style={[styles.timestamp, isLandscape && styles.timestampLandscape]}>
            ⏰ {new Date(last.at).toLocaleString()}
          </Text>
        </View>
      ) : null}

        <View style={[styles.footer, isLandscape && styles.footerLandscape]}>
          <Text style={[styles.note, isLandscape && styles.noteLandscape]}>
            🔄 Real-time sync via broadcastService
          </Text>
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: AppPalette.background, padding: 16 },
  content: { flex: 1, width: '100%', maxWidth: 1200, alignSelf: 'center' },
  title: { fontSize: 20, fontWeight: 'bold', marginBottom: 12 },
  transportInfo: { fontSize: 14, color: AppPalette.mutedText, marginBottom: 16, textAlign: 'center' },
  pairCard: { backgroundColor: AppPalette.surface, borderRadius: 10, padding: 14, marginBottom: 16, borderWidth: 1, borderColor: AppPalette.borderLight },
  pairTitle: { fontSize: 16, fontWeight: '700', color: AppPalette.text, marginBottom: 6 },
  pairStatus: { color: AppPalette.mutedText, marginBottom: 10 },
  pairActions: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  pairButton: { flex: 1, minWidth: 140, backgroundColor: AppPalette.primary, padding: 11, borderRadius: 7, alignItems: 'center' },
  receiverButton: { backgroundColor: AppPalette.primaryDark },
  pairButtonDisabled: { opacity: 0.6 },
  pairButtonText: { color: AppPalette.surface, fontWeight: '700' },
  pairSpinner: { marginTop: 10 },
  peerButton: { marginTop: 10, padding: 10, backgroundColor: AppPalette.surface, borderRadius: 7, borderWidth: 1, borderColor: AppPalette.borderLight },
  peerName: { fontWeight: '700', color: AppPalette.text },
  peerDetail: { marginTop: 2, color: AppPalette.mutedText, fontSize: 12 },
  pairError: { color: AppPalette.danger, marginTop: 8 },
  disconnectButton: { alignSelf: 'flex-start', marginTop: 10, paddingVertical: 6, paddingHorizontal: 10, backgroundColor: AppPalette.borderLight, borderRadius: 6 },
  disconnectButtonText: { color: AppPalette.text, fontWeight: '600' },
  empty: { color: AppPalette.mutedText },
  card: { backgroundColor: AppPalette.surface, padding: 16, borderRadius: 8, borderWidth: 1, borderColor: AppPalette.borderLight },
  label: { fontSize: 16, fontWeight: 'bold', marginBottom: 6 },
  value: { fontSize: 18, fontWeight: 'bold', color: AppPalette.success },
  winValue: { color: AppPalette.success },
  loseValue: { color: AppPalette.danger },
  number: { fontSize: 36, fontWeight: 'bold', color: AppPalette.primary },
  meta: { color: AppPalette.mutedText, marginTop: 4 },
  timestamp: { color: AppPalette.mutedText, marginTop: 4, fontSize: 12 },
  note: { marginTop: 16, color: AppPalette.mutedText, fontStyle: 'italic' },
  row: { fontSize: 16, color: AppPalette.text },
  totalBar: { marginTop: 8, paddingTop: 8, borderTopWidth: 1, borderTopColor: AppPalette.borderLight, flexDirection: 'row', justifyContent: 'space-between' },
  totalLabel: { fontSize: 16, fontWeight: '700', color: AppPalette.text },
  totalValue: { fontSize: 16, fontWeight: '700', color: AppPalette.text },
  // Header styles
  header: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 16 },
  configButton: { backgroundColor: AppPalette.primary, paddingHorizontal: 12, paddingVertical: 8, borderRadius: 6 },
  configButtonText: { color: AppPalette.surface, fontWeight: 'bold', fontSize: 14 },
  // Status bar
  statusBar: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 16, padding: 12, backgroundColor: AppPalette.surface, borderRadius: 8 },
  statusText: { fontSize: 14, fontWeight: '600' },
  statusIndicator: { fontSize: 14, fontWeight: 'bold' },
  // Empty state
  emptyState: { flex: 1, justifyContent: 'center', alignItems: 'center' },
  emptySubtext: { color: AppPalette.mutedText, marginTop: 8, textAlign: 'center' },
  emptyHint: { color: AppPalette.mutedText, marginTop: 16, textAlign: 'center', fontSize: 12 },
  // Live input styles
  liveInputContainer: { marginTop: 8 },
  itemRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingVertical: 4 },
  itemNumber: { fontSize: 16, fontWeight: '600' },
  itemPrice: { fontSize: 16, fontWeight: '600', color: AppPalette.success },
  completeBadge: { fontSize: 12, color: AppPalette.success, fontWeight: 'bold' },
  // Landscape styles
  containerLandscape: {
    flex: 1,
    backgroundColor: AppPalette.background,
    padding: 24,
    paddingHorizontal: 32,
  },
  titleLandscape: {
    fontSize: 24,
    fontWeight: 'bold',
    marginBottom: 16,
  },
  transportInfoLandscape: {
    fontSize: 16,
    color: AppPalette.mutedText,
    marginBottom: 20,
    textAlign: 'center',
  },
  emptyLandscape: {
    color: AppPalette.mutedText,
    fontSize: 18,
  },
  cardLandscape: {
    backgroundColor: AppPalette.surface,
    padding: 24,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: AppPalette.borderLight,
    marginBottom: 16,
  },
  labelLandscape: {
    fontSize: 18,
    fontWeight: 'bold',
    marginBottom: 8,
  },
  valueLandscape: {
    fontSize: 20,
    fontWeight: 'bold',
    color: AppPalette.success,
  },
  winValueLandscape: {
    color: AppPalette.success,
  },
  loseValueLandscape: {
    color: AppPalette.danger,
  },
  numberLandscape: {
    fontSize: 42,
    fontWeight: 'bold',
    color: AppPalette.primary,
    marginBottom: 8,
  },
  metaLandscape: {
    color: AppPalette.mutedText,
    marginTop: 6,
    fontSize: 15,
  },
  timestampLandscape: {
    color: AppPalette.mutedText,
    marginTop: 6,
    fontSize: 13,
  },
  noteLandscape: {
    marginTop: 20,
    color: AppPalette.mutedText,
    fontStyle: 'italic',
    fontSize: 15,
  },
  rowLandscape: {
    fontSize: 18,
    color: AppPalette.text,
  },
  totalBarLandscape: {
    marginTop: 12,
    paddingTop: 12,
    borderTopWidth: 1,
    borderTopColor: AppPalette.borderLight,
    flexDirection: 'row',
    justifyContent: 'space-between',
  },
  totalLabelLandscape: {
    fontSize: 18,
    fontWeight: '700',
    color: AppPalette.text,
  },
  totalValueLandscape: {
    fontSize: 18,
    fontWeight: '700',
    color: AppPalette.text,
  },
  // Header landscape
  headerLandscape: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 20,
  },
  configButtonLandscape: {
    backgroundColor: AppPalette.primary,
    paddingHorizontal: 16,
    paddingVertical: 10,
    borderRadius: 8,
  },
  configButtonTextLandscape: {
    color: AppPalette.surface,
    fontWeight: 'bold',
    fontSize: 16,
  },
  // Status bar landscape
  statusBarLandscape: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 20,
    padding: 16,
    backgroundColor: AppPalette.surface,
    borderRadius: 10,
  },
  statusTextLandscape: {
    fontSize: 16,
    fontWeight: '600',
  },
  statusIndicatorLandscape: {
    fontSize: 16,
    fontWeight: 'bold',
  },
  // Empty state landscape
  emptyStateLandscape: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
  },
  emptySubtextLandscape: {
    color: AppPalette.mutedText,
    marginTop: 12,
    textAlign: 'center',
    fontSize: 16,
  },
  emptyHintLandscape: {
    color: AppPalette.mutedText,
    marginTop: 20,
    textAlign: 'center',
    fontSize: 14,
  },
  // Live input landscape
  liveInputLandscape: {
    gap: 8,
    marginBottom: 8,
  },
  itemRowLandscape: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingVertical: 6,
  },
  itemNumberLandscape: {
    fontSize: 18,
    fontWeight: '600',
  },
  itemPriceLandscape: {
    fontSize: 18,
    fontWeight: '600',
    color: AppPalette.success,
  },
  completeBadgeLandscape: {
    fontSize: 14,
    color: AppPalette.success,
    fontWeight: 'bold',
  },
  // Footer styles
  footer: { marginTop: 20, alignItems: 'center' },
  footerLandscape: { marginTop: 24, alignItems: 'center' },
});
