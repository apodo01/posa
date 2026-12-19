import { ticketRepository } from '@/data/ticketRepository';
import type { Ticket, TicketItem } from '@/models/Ticket';
import { ra9mRabee7Service } from '@/services/ra9mRabee7Service';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { MaterialIcons } from '@expo/vector-icons';
import { Camera, CameraView } from 'expo-camera';
import { useRouter } from 'expo-router';
import React, { useEffect, useRef, useState } from 'react';
import { Alert, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { broadcastService, type ScanResultPayload } from '@/services/broadcastService';
import { useOrientation } from '@/hooks/useOrientation';
import { AppPalette } from '@/constants/Colors';
import {
  isValidTicketId,
  ticketFromQrPayload,
  ticketItemsFromQrPayload,
} from '@/services/qrService';

// ----- Soft security helpers (backward-compatible) -----
type EncodingGlobals = typeof globalThis & {
  atob?: (data: string) => string;
  TextEncoder?: new () => { encode(data: string): Uint8Array };
};

// Constant-time string equality to avoid timing leaks
function constantTimeEq(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let res = 0;
  for (let i = 0; i < a.length; i++) {
    res |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return res === 0;
}

// Best-effort base64 decoder using atob if available
function base64ToUint8Array(b64: string): Uint8Array | null {
  try {
    // React Native may not have atob; skip if missing
    const atobFn = (globalThis as EncodingGlobals).atob;
    if (!atobFn) return null;
    const bin = atobFn(b64);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return bytes;
  } catch {
    return null;
  }
}

// Parse PEM public key to ArrayBuffer
function pemToArrayBuffer(pem: string): ArrayBuffer | null {
  try {
    const m = pem.replace(/-----[^-]+-----/g, '').replace(/\s+/g, '');
    const arr = base64ToUint8Array(m);
    return arr ? (arr.buffer as ArrayBuffer) : null;
  } catch {
    return null;
  }
}

// Optional ECDSA P-256 SHA-256 signature verification (soft: skip if crypto not available)
async function verifySignatureECDSA(payloadCanon: string, sigB64: string, publicKeyPem: string): Promise<boolean> {
  try {
    const subtle = (globalThis as any).crypto?.subtle;
    if (!subtle) return false; // not enforced, just soft verification
    const keyBuf = pemToArrayBuffer(publicKeyPem);
    if (!keyBuf) return false;
    const key = await subtle.importKey(
      'spki',
      keyBuf,
      { name: 'ECDSA', namedCurve: 'P-256' },
      false,
      ['verify']
    );
    const sig = base64ToUint8Array(sigB64);
    if (!sig) return false;
    const TextEncoderConstructor = (globalThis as EncodingGlobals).TextEncoder;
    if (!TextEncoderConstructor) return false;
    const enc = new TextEncoderConstructor();
    return await subtle.verify({ name: 'ECDSA', hash: 'SHA-256' }, key, sig, enc.encode(payloadCanon));
  } catch {
    return false;
  }
}

export default function QrScreen() {
  const orientation = useOrientation();
  const [hasPermission, setHasPermission] = useState<boolean | null>(null);
  const [scanned, setScanned] = useState(false);
  const [cameraActive, setCameraActive] = useState(false);
  const [resultText, setResultText] = useState<string>('');
  const [resultTimestamp, setResultTimestamp] = useState<string>('');
  const [lastTicket, setLastTicket] = useState<Ticket | null>(null);
  const [reusableItems, setReusableItems] = useState<TicketItem[] | null>(null);
  const router = useRouter();
  const [isWin, setIsWin] = useState<boolean | null>(null);
  const [payoutAmount, setPayoutAmount] = useState<number | null>(null);

  // Soft security configs
  const SCHEMA_PREFIX = 'SQR1:'; // Secure QR v1 (optional)
  const DUP_WINDOW_MS = 8000; // suppress duplicate scans within 8s
  // Placeholder public key (set a real PEM when emitter starts signing)
  const PUBLIC_KEY_PEM = '';
  const recentScanCacheRef = useRef<Map<string, number>>(new Map());

  // Basic guards to reduce abuse surface
  const isLikelyUrl = (s: string) => /^(https?:\/\/|mailto:|ftp:\/\/|tel:|javascript:|data:|file:)/i.test(s.trim());
  const MAX_QR_LENGTH = 2048; // hard cap to avoid huge inputs
  const normalizeTicketDate = (date: string): string | null => {
    if (/^\d{4}-\d{2}-\d{2}$/.test(date)) return date;
    const dayFirst = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(date);
    if (!dayFirst) return null;
    const [, day, month, year] = dayFirst;
    const parsed = new Date(Number(year), Number(month) - 1, Number(day));
    if (
      parsed.getFullYear() !== Number(year) ||
      parsed.getMonth() !== Number(month) - 1 ||
      parsed.getDate() !== Number(day)
    ) {
      return null;
    }
    return `${year}-${month.padStart(2, '0')}-${day.padStart(2, '0')}`;
  };
  const sanitizeText = (t: string) => (isLikelyUrl(t) || /:\/\//i.test(t)) ? 'Ticket Machi Diali' : t;
  const publishScanResult = async (
    message: string,
    details: Omit<ScanResultPayload, 'type' | 'message' | 'at'> = {},
  ) => {
    try {
      await broadcastService.publish({
        type: 'scanResult',
        message,
        ...details,
        at: Date.now(),
      });
    } catch (error) {
      console.warn('Failed to broadcast QR scan result', error);
    }
  };
  const showScanMessage = async (
    message: string,
    details: Omit<ScanResultPayload, 'type' | 'message' | 'at'> = {},
  ) => {
    setResultText(message);
    await publishScanResult(message, details);
  };

  // Permission handling
  useEffect(() => {
    (async () => {
      const { status } = await Camera.requestCameraPermissionsAsync();
      setHasPermission(status === 'granted');
    })();
  }, []);

  const handleBarcodeScanned = async ({ data }: { data: string }) => {
    setScanned(true);
    setCameraActive(false); // Auto-off after scan
    setLastTicket(null);
    setReusableItems(null);

    try {
      // 1) coarse input checks
      if (!data || typeof data !== 'string' || data.length > MAX_QR_LENGTH || isLikelyUrl(data)) {
        await showScanMessage('Ticket Machi Diali');
        setResultTimestamp(new Date().toLocaleString());
        setLastTicket(null);
        setIsWin(null);
        setPayoutAmount(null);
        return;
      }

      // 2) Support schema prefix and parse JSON safely
      let payload: any = null;
      let raw = data;
      if (raw.startsWith(SCHEMA_PREFIX)) raw = raw.slice(SCHEMA_PREFIX.length);
      try {
        payload = JSON.parse(raw);
      } catch {
        await showScanMessage('Ticket Machi Diali');
        setResultTimestamp(new Date().toLocaleString());
        setLastTicket(null);
        setIsWin(null);
        setPayoutAmount(null);
        return;
      }

      if (!payload || typeof payload !== 'object') {
        await showScanMessage('Ticket Machi Diali');
        setResultTimestamp(new Date().toLocaleString());
        setLastTicket(null);
        setIsWin(null);
        setPayoutAmount(null);
        return;
      }

      // 2b) Auto-pairing QR support: accept versatile schemas
      // Accepted examples:
      // { "type": "pair", "url": "ws://ip:8080", "channel": "pos-123", "deviceId": "companion-1" }
      // { "pairing": true, "relayUrl": "ws://ip:8080", "channel": "..." }
      try {
        const candidateUrl: string | undefined =
          typeof payload.url === 'string' ? payload.url :
          (typeof payload.relayUrl === 'string' ? payload.relayUrl : undefined);
        const isPairing = payload.type === 'pair' || payload.pairing === true || !!candidateUrl;
        if (isPairing && candidateUrl && /^wss?:\/\//i.test(candidateUrl)) {
          const nextChannel: string = typeof payload.channel === 'string' && payload.channel.trim() ? payload.channel.trim() : 'default';
          const nextDeviceId: string = typeof payload.deviceId === 'string' && payload.deviceId.trim() ? payload.deviceId.trim() : `device-${Date.now()}`;
          await Promise.all([
            AsyncStorage.setItem('pairing:url', candidateUrl),
            AsyncStorage.setItem('pairing:channel', nextChannel),
            AsyncStorage.setItem('pairing:deviceId', nextDeviceId),
          ]);
          await showScanMessage('Paired successfully');
          setResultTimestamp(new Date().toLocaleString());
          setLastTicket(null);
          setIsWin(null);
          setPayoutAmount(null);
          // Navigate to WebSocket screen for immediate connection
          try { router.push('/screens/websoket'); } catch {}
          return;
        }
      } catch {}

      // 3) Strictly whitelist accepted fields
      const payloadTicketIdRaw: string | undefined = typeof payload.ticketId === 'string' ? payload.ticketId : undefined;
      const payloadCodeRaw: string | undefined =
        typeof payload.code === 'string' ? payload.code :
        (typeof payload.reference === 'string' ? payload.reference : undefined);
      const payloadTimestamp: number | undefined = typeof payload.timestamp === 'number' ? payload.timestamp : undefined;
      const payloadDate: string | undefined = typeof payload.date === 'string' ? payload.date : undefined;
      const payloadSig: string | undefined = typeof payload.sig === 'string' ? payload.sig : undefined;
      // Canonicalize/trim to defeat whitespace/unicode tricks
      const payloadTicketId = payloadTicketIdRaw ? String(payloadTicketIdRaw).trim() : undefined;
      const payloadCode = payloadCodeRaw ? String(payloadCodeRaw).trim() : undefined;

      // Must have valid ticketId format
      if (!payloadTicketId || !isValidTicketId(payloadTicketId)) {
        await showScanMessage('Ticket Machi Diali');
        setResultTimestamp(new Date().toLocaleString());
        setLastTicket(null);
        setIsWin(null);
        setPayoutAmount(null);
        return;
      }

      // 3b) Duplicate-scan suppression (soft)
      try {
        const now = Date.now();
        const lastAt = recentScanCacheRef.current.get(payloadTicketId) || 0;
        if (now - lastAt < DUP_WINDOW_MS) {
          // Ignore rapid repeats silently
          return;
        }
        recentScanCacheRef.current.set(payloadTicketId, now);
        // Bound the cache size
        if (recentScanCacheRef.current.size > 100) {
          // remove oldest
          let oldestKey: string | null = null;
          let oldestVal = Number.MAX_SAFE_INTEGER;
          for (const [k, v] of recentScanCacheRef.current.entries()) {
            if (v < oldestVal) { oldestVal = v; oldestKey = k; }
          }
          if (oldestKey) recentScanCacheRef.current.delete(oldestKey);
        }
      } catch {}

      // Optional fields sanity checks
      if (payloadDate && !normalizeTicketDate(payloadDate)) {
        await showScanMessage('Ticket Machi Diali');
        setResultTimestamp(new Date().toLocaleString());
        setLastTicket(null);
        setIsWin(null);
        setPayoutAmount(null);
        return;
      }

      const qrItems = ticketItemsFromQrPayload(payload);
      if (qrItems) setReusableItems(qrItems);

      // Optional signature verification (soft, no behavior change on failure)
      let isVerified = false;
      try {
        if (payloadSig && PUBLIC_KEY_PEM) {
          const canon = [payloadTicketId, payloadDate || '', String(payloadTimestamp || ''), payloadCode || ''].join('|');
          isVerified = await verifySignatureECDSA(canon, payloadSig, PUBLIC_KEY_PEM);
        }
      } catch {}

      // Fetch ticket by ticketId from repository
      let ticket: Ticket | undefined;
      try {
        const all = await ticketRepository.getAllTickets();
        ticket = all.find(t => t.ticketId === payloadTicketId);
      } catch (e) {
        console.warn('Failed to load tickets for QR check', e);
      }

      if (!ticket) {
        // Unknown or fake ticket id
        await showScanMessage('Ticket Machi Diali');
        setResultTimestamp(new Date().toLocaleString());
        setLastTicket(null);
        setIsWin(null);
        setPayoutAmount(null);
        return;
      }

      // Ownership/match checks (basic anti-fraud)
      if (!constantTimeEq(payloadTicketId, String(ticket.ticketId || '').trim())) {
        await showScanMessage('Ticket Machi Diali');
        setResultTimestamp(new Date().toLocaleString());
        setLastTicket(null);
        setIsWin(null);
        setPayoutAmount(null);
        return;
      }
      if (payloadCode && !constantTimeEq(payloadCode, String(ticket.code || '').trim())) {
        await showScanMessage('Ticket Machi Diali');
        setResultTimestamp(new Date().toLocaleString());
        setLastTicket(null);
        setIsWin(null);
        setPayoutAmount(null);
        return;
      }
      if (payloadTimestamp && ticket.timestamp && Math.abs(payloadTimestamp - ticket.timestamp) > 1000 * 60 * 60 * 24 * 30) {
        // If provided, timestamp must be reasonably close (30 days window)
        await showScanMessage('Ticket Machi Diali');
        setResultTimestamp(new Date().toLocaleString());
        setLastTicket(null);
        setIsWin(null);
        setPayoutAmount(null);
        return;
      }

      const ticketFromQr = ticketFromQrPayload(ticket, payload);
      if (!ticketFromQr) {
        await showScanMessage('Ticket Machi Diali');
        setResultTimestamp(new Date().toLocaleString());
        setLastTicket(null);
        setIsWin(null);
        setPayoutAmount(null);
        return;
      }
      ticket = ticketFromQr;
      setReusableItems(
        qrItems ??
          (ticket.items && ticket.items.length > 0
            ? ticket.items.map(item => ({ number: String(item.number), price: Number(item.price) }))
            : ticket.numbers.map((number, index) => ({
                number: String(number),
                price: Number(ticket!.prices[index] || '0'),
                }))),
      );

      // Always display timestamp (prefer ticket.timestamp, fallback to payload.timestamp)
      const tsSource = (ticket.timestamp ?? payloadTimestamp);
      const tsText = tsSource ? new Date(tsSource).toLocaleString() : new Date().toLocaleString();
      setResultTimestamp(tsText);
      // Determine winning number for the ticket date (ISO YYYY-MM-DD)
      const dateISO = normalizeTicketDate((ticket.date || payloadDate || '').toString());
      let winningNumber: string | null = null;
      try {
        if (dateISO) {
          const [y, m] = dateISO.split('-').map((v: string) => Number(v));
          if (!isNaN(y) && !isNaN(m)) {
            const agenda = await ra9mRabee7Service.getMonthlyAgenda(m, y);
            const match = agenda.numbers.find((n: any) => {
              try {
                // Compare local date parts only to avoid timezone shifts
                const storedDateStr = typeof n.date === 'string' ? n.date.slice(0, 10) : '';
                return storedDateStr === dateISO;
              } catch {
                return false;
              }
            });
            winningNumber = match ? match.number : null;
          }
        }
      } catch (e) {
        console.warn('Failed to load winning number for QR check', e);
      }
      const items = (ticket.items && ticket.items.length > 0)
        ? ticket.items.map(i => ({ number: String(i.number).trim(), price: Number(i.price) }))
        : ticket.numbers.map((num, idx) => ({ number: String(num).trim(), price: Number(ticket!.prices[idx] || '0') }));
      const totalStake = items.reduce((sum, item) => sum + (Number(item.price) || 0), 0);
      if (!winningNumber) {
        await showScanMessage('باقي ملعبت', {
          ticketId: ticket.ticketId,
          isWin: null,
          items,
          totalStake,
        });
        setLastTicket(ticket);
        setIsWin(null);
        setPayoutAmount(null);
        // continue to allow 3awdom even if no winning number yet
        return;
      }

      // Compute payout for this single ticket (mirror PriceDistribution logic)
      const norm = (s: string) => s.padStart(3, '0');
      const wn = norm(winningNumber);
      let payout = 0;
      for (const it of items) {
        if (!it.number || !it.price || isNaN(it.price) || it.price <= 0) continue;
        const tn = norm(it.number);
        if (tn === wn) payout += it.price * 100;
        else if (tn.slice(-2) === wn.slice(-2)) payout += it.price * 20;
      }

      if (payout > 0) {
        setResultText(`Ticket wins: ${payout.toFixed(2)} DH`);
        setIsWin(true);
        setPayoutAmount(payout);
        await publishScanResult(`Ticket Raba7: ${payout.toFixed(2)} DH`, {
          ticketId: ticket.ticketId,
          isWin: true,
          payout,
          winningNumber,
          items,
          totalStake,
        });
      } else {
        setResultText('Ticket Marab7chi');
        setIsWin(false);
        setPayoutAmount(0);
        await publishScanResult('Ticket Marab7chi', {
          ticketId: ticket.ticketId,
          isWin: false,
          payout: 0,
          winningNumber,
          items,
          totalStake,
        });
      }
      // Keep last valid ticket for prefill action
      setLastTicket(ticket);
    } catch (err) {
      console.warn('Invalid QR payload', err);
      // Display external QR content and timestamp instead of failing silently
      await showScanMessage('Ticket Machi Diali');
      setResultTimestamp(new Date().toLocaleString());
      // do not show the content to avoid potential phishing/leakage
      setLastTicket(null);
      setIsWin(null);
      setPayoutAmount(null);
    }
  };

  // Permission states
  if (hasPermission === null) return <View style={styles.center}><Text>Requesting camera access...</Text></View>;
  if (hasPermission === false) return <View style={styles.center}><Text style={styles.error}>Camera permission denied</Text></View>;

  return (
    <View style={styles.container}>
      {/* Result Panel - positioned a bit down from top */}
      <View style={[styles.resultPanel, orientation === 'landscape' && styles.resultPanelLandscape]}>
        {!!resultText && (
          <Text style={[styles.resultText, isWin === true ? styles.winText : isWin === false ? styles.loseText : null]}>
            {isWin === true && payoutAmount != null ? `Ticket Raba7: ${payoutAmount.toFixed(2)} DH` : sanitizeText(resultText)}
          </Text>
        )}
        {!!resultTimestamp && (
          <Text style={styles.timestampText}>Timestamp: {resultTimestamp}</Text>
        )}
      </View>
      {/* Camera View (only when active) */}
      {cameraActive && (
        <CameraView
          style={StyleSheet.absoluteFill}
          onBarcodeScanned={scanned ? undefined : handleBarcodeScanned}
          barcodeScannerSettings={{ barcodeTypes: ['qr'] }}
          active={true}
        />
      )}

      {/* Status Bar */}
      <View style={styles.statusBar}>
        <Text style={styles.statusText}>
          Camera: {cameraActive ? 'ON' : 'OFF'}
        </Text>
      </View>

      {/* Control Buttons - centered in the middle of the page */}
      <View pointerEvents="box-none" style={[styles.controls, orientation === 'landscape' && styles.controlsLandscape]}>
        {/* Toggle Button */}
        <TouchableOpacity
          style={[styles.button, cameraActive ? styles.buttonOff : styles.buttonOn]}
          onPress={() => setCameraActive(!cameraActive)}
        >
          <MaterialIcons 
            name={cameraActive ? 'flash-off' : 'qr-code-scanner'} 
            size={28} 
            color={AppPalette.surface}
          />
          <Text style={styles.buttonText}>
            {cameraActive ? 'STOP SCANNING' : 'START SCANNING'}
          </Text>
        </TouchableOpacity>

        {/* Scan Again (shows only after first scan) */}
        {scanned && (
          <TouchableOpacity
            style={[styles.button, styles.scanAgainButton]}
            onPress={() => {
              setScanned(false);
              setCameraActive(true);
              setLastTicket(null);
              setReusableItems(null);
            }}
          >
            <Text style={styles.buttonText}>SCAN NEW CODE</Text>
          </TouchableOpacity>
        )}

        {/* 3awdom: Prefill HomeScreen with items only */}
        {(lastTicket || reusableItems?.some(item => item.number.trim() && item.price > 0)) && (
          <TouchableOpacity
            style={[styles.button, styles.reuseButton]}
            onPress={() => {
              Alert.alert(
                '3awdom',
                'Prefill items in Home and create a new ticket?',
                [
                  { text: 'No', style: 'cancel' },
                  {
                    text: 'Yes',
                    onPress: () => {
                      try {
                        const items = reusableItems?.length
                          ? reusableItems
                          : lastTicket?.items && lastTicket.items.length > 0
                            ? lastTicket.items.map(item => ({ number: String(item.number), price: Number(item.price) }))
                            : (lastTicket?.numbers || []).map((number, index) => ({
                                number: String(number),
                                price: Number(lastTicket?.prices[index] || '0'),
                              }));
                        // Filter valid
                        const validItems = items.filter(i => i.number && !isNaN(i.price) && i.price > 0).slice(0, 10);
                        const payload = JSON.stringify(validItems);
                        router.push({ pathname: '/(tabs)', params: { prefillItems: payload } });
                      } catch (e) {
                        console.warn('Failed to navigate with prefill items', e);
                        Alert.alert('Error', 'Failed to send items to Home screen.');
                      }
                    },
                  },
                ],
                { cancelable: true }
              );
            }}
          >
            <Text style={styles.buttonText}>3awdom</Text>
          </TouchableOpacity>
        )}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: AppPalette.background,
  },
  resultPanel: {
    marginTop: 60,
    paddingHorizontal: 16,
    paddingVertical: 12,
    backgroundColor: AppPalette.surface,
    borderBottomWidth: 1,
    borderBottomColor: AppPalette.borderLight,
    alignSelf: 'stretch',
  },
  resultPanelLandscape: {
    marginTop: 40,
    paddingVertical: 8,
  },
  resultText: {
    fontSize: 18,
    fontWeight: '700',
    color: AppPalette.text,
    marginBottom: 6,
  },
  timestampText: {
    fontSize: 14,
    color: AppPalette.mutedText,
  },
  center: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
  },
  error: {
    color: AppPalette.danger,
  },
  statusBar: {
    padding: 10,
    backgroundColor: 'rgba(0,0,0,0.7)',
  },
  statusText: {
    color: AppPalette.surface,
    textAlign: 'center',
    fontWeight: 'bold',
  },
  controls: {
    position: 'absolute',
    top: 0,
    bottom: 0,
    left: 0,
    right: 0,
    justifyContent: 'center',
    alignItems: 'center',
    gap: 15,
  },
  controlsLandscape: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    padding: 12,
  },
  button: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 12,
    paddingHorizontal: 25,
    borderRadius: 30,
    gap: 10,
  },
  buttonOn: {
    backgroundColor: AppPalette.primary,
  },
  buttonOff: {
    backgroundColor: AppPalette.danger,
  },
  scanAgainButton: {
    backgroundColor: AppPalette.primary,
  },
  reuseButton: {
    backgroundColor: AppPalette.primaryDark,
  },
  buttonText: {
    color: AppPalette.surface,
    fontWeight: '600',
  },
  winText: {
    color: AppPalette.success,
    fontWeight: '800',
  },
  loseText: {
    color: AppPalette.danger,
    fontWeight: '700',
  },
});
