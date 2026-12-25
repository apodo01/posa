import React, { useEffect, useState, useCallback, useRef } from 'react';
import {
  broadcastService,
  isLocalNetworkUrl,
  SocketIOTransport,
  HTTPTransport,
  NoopTransport,
  type BroadcastPayload,
} from '@/services/broadcastService';
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as SecureStore from 'expo-secure-store';
import { Alert, ScrollView, StyleSheet, Text, TextInput, TouchableOpacity, View } from 'react-native';
import config from '@/config';
import { AppPalette } from '@/constants/Colors';
import { authStore } from '@/services/auth/store';

type DeviceMode = 'emitter' | 'receiver';
type TransportType = 'socketio' | 'http' | 'noop';

interface DisplayMessage {
  type: BroadcastPayload['type'];
  value: string;
  timestamp: number;
}

function adaptUrlForTransport(currentUrl: string, target: TransportType): string {
  if (target === 'noop') return currentUrl;
  try {
    const parsed = new URL(currentUrl.trim());
    let protocol = parsed.protocol;
    let port = parsed.port;
    if (target === 'socketio') {
      if (protocol === 'http:') protocol = 'ws:';
      if (protocol === 'https:') protocol = 'wss:';
      if (port === String(config.HTTP_PORT)) {
        port = String(config.SOCKETIO_PORT);
      }
    } else {
      if (protocol === 'ws:') protocol = 'http:';
      if (protocol === 'wss:') protocol = 'https:';
      if (port === String(config.SOCKETIO_PORT)) {
        port = String(config.HTTP_PORT);
      }
    }
    const host = port ? `${parsed.hostname}:${port}` : parsed.hostname;
    const path = parsed.pathname === '/' ? '' : parsed.pathname;
    return `${protocol}//${host}${path}${parsed.search}`;
  } catch {
    return currentUrl;
  }
}

export default function WebsoketScreen() {
  const [deviceMode, setDeviceMode] = useState<DeviceMode>('emitter');
  const [transportType, setTransportType] = useState<TransportType>('socketio');
  const [serverUrl, setServerUrl] = useState(config.SOCKETIO_SERVER_URL);
  const [channel, setChannel] = useState(config.DEFAULT_CHANNEL);
  const [pairingToken, setPairingToken] = useState('');
  const [transportStatus, setTransportStatus] = useState<{ type: string; status: string }>({
    type: 'NoopTransport',
    status: 'connected',
  });

  const [randomNumber, setRandomNumber] = useState('');
  const [customMessage, setCustomMessage] = useState('');
  const [receivedMessages, setReceivedMessages] = useState<DisplayMessage[]>([]);
  const deviceIdRef = useRef<string>('');

  const getRelayDeviceId = useCallback(() => {
    if (!deviceIdRef.current) {
      deviceIdRef.current =
        authStore.getSession().deviceId || `device-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    }
    return deviceIdRef.current;
  }, []);

  const refreshTransportStatus = useCallback(() => {
    const status = broadcastService.getTransportStatus();
    setTransportStatus(status.length > 0 ? status[0] : { type: 'unknown', status: 'unknown' });
  }, []);

  // Poll the active broadcastService transport status for UI feedback
  useEffect(() => {
    refreshTransportStatus();
    const interval = setInterval(refreshTransportStatus, 1000);
    return () => clearInterval(interval);
  }, [refreshTransportStatus]);

  // Subscribe to broadcastService messages
  useEffect(() => {
    const unsubscribe = broadcastService.subscribe((payload) => {
      const value =
        payload.type === 'randomNumber'
          ? payload.number
          : payload.type === 'scanResult'
            ? (payload.message ?? JSON.stringify({
                ticketId: payload.ticketId,
                isWin: payload.isWin,
                payout: payload.payout,
              }))
            : JSON.stringify({ items: payload.items });

      setReceivedMessages(prev => [
        ...prev.slice(-9),
        { type: payload.type, value, timestamp: payload.at },
      ]);
    });

    return unsubscribe;
  }, []);

  // Load saved pairing on mount
  useEffect(() => {
    (async () => {
      try {
        const [savedUrl, savedChannel, savedToken] = await Promise.all([
          AsyncStorage.getItem('pairing:url'),
          AsyncStorage.getItem('pairing:channel'),
          SecureStore.getItemAsync('pairing:token'),
        ]);
        if (savedUrl) {
          setServerUrl(savedUrl);
          if (savedUrl.includes(`:${config.HTTP_PORT}`)) {
            setTransportType('http');
          }
        }
        if (savedChannel) setChannel(savedChannel);
        if (savedToken) setPairingToken(savedToken);
      } catch {}
    })();
  }, []);

  const savePairing = useCallback(async (showFeedback = false) => {
    try {
      await Promise.all([
        AsyncStorage.setItem('pairing:url', serverUrl.trim()),
        AsyncStorage.setItem('pairing:channel', channel.trim() || config.DEFAULT_CHANNEL),
        pairingToken.trim()
          ? SecureStore.setItemAsync('pairing:token', pairingToken.trim())
          : SecureStore.deleteItemAsync('pairing:token'),
      ]);
      if (showFeedback) {
        Alert.alert('Saved', 'Pairing settings saved on this device.');
      }
    } catch {
      if (showFeedback) {
        Alert.alert('Error', 'Could not save pairing settings.');
      }
    }
  }, [serverUrl, channel, pairingToken]);

  const validateRelayConfig = useCallback((url: string, token: string): { isValid: boolean; error?: string } => {
    const trimmedUrl = url.trim();
    if (!trimmedUrl) {
      return { isValid: false, error: 'Server URL is required.' };
    }
    try {
      const urlObj = new URL(trimmedUrl);
      if (!['http:', 'https:', 'ws:', 'wss:'].includes(urlObj.protocol)) {
        return { isValid: false, error: 'URL must start with http://, https://, ws://, or wss://.' };
      }
      if (!urlObj.hostname) {
        return { isValid: false, error: 'Invalid hostname in URL.' };
      }
      if (urlObj.port && (parseInt(urlObj.port, 10) < 1 || parseInt(urlObj.port, 10) > 65535)) {
        return { isValid: false, error: 'Port must be between 1 and 65535.' };
      }
      if (!isLocalNetworkUrl(trimmedUrl)) {
        return { isValid: false, error: 'Only local network addresses (e.g., 192.168.x.x, 10.x.x.x, localhost) are allowed.' };
      }
      if (!token.trim()) {
        return { isValid: false, error: 'Pairing key is required so only Device A and Device B share this channel.' };
      }
      return { isValid: true };
    } catch {
      return { isValid: false, error: 'Invalid URL format.' };
    }
  }, []);

  const testServerConnection = useCallback(async (url: string, token: string): Promise<{ success: boolean; error?: string }> => {
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 5000);
    try {
      const urlObj = new URL(url.trim());
      const httpProtocol =
        urlObj.protocol === 'wss:' ? 'https:' : urlObj.protocol === 'ws:' ? 'http:' : urlObj.protocol;
      const healthUrl = `${httpProtocol}//${urlObj.host}/health`;

      const response = await fetch(healthUrl, {
        method: 'GET',
        signal: controller.signal,
        headers: {
          Accept: 'application/json',
          Authorization: `Bearer ${token.trim()}`,
        },
      });

      if (response.ok) return { success: true };
      return { success: false, error: `Server responded with status ${response.status}` };
    } catch (error: any) {
      if (error?.name === 'AbortError') {
        return { success: false, error: 'Connection timeout — server may be unreachable.' };
      }
      return { success: false, error: `Connection failed: ${error?.message || String(error)}` };
    } finally {
      clearTimeout(timeoutId);
    }
  }, []);

  const handleSelectTransport = (next: TransportType) => {
    setTransportType(next);
    setServerUrl(prev => adaptUrlForTransport(prev, next));
  };

  const handleTestConnectivity = async () => {
    if (transportType === 'noop') {
      Alert.alert('Local Only', 'No remote server is used in Local Only mode.');
      return;
    }
    const validation = validateRelayConfig(serverUrl, pairingToken);
    if (!validation.isValid) {
      Alert.alert('Invalid Configuration', validation.error);
      return;
    }
    const result = await testServerConnection(serverUrl, pairingToken);
    if (result.success) {
      Alert.alert('Connection OK', `Reached ${serverUrl.trim()}`);
    } else {
      Alert.alert('Server Unreachable', result.error || 'Cannot connect to server.');
    }
  };

  const handleConnect = async () => {
    if (transportType === 'noop') {
      broadcastService.setTransport(new NoopTransport());
      refreshTransportStatus();
      Alert.alert('Local Only', 'Using in-memory transport (this device only).');
      return;
    }

    const validation = validateRelayConfig(serverUrl, pairingToken);
    if (!validation.isValid) {
      Alert.alert('Cannot Connect', validation.error);
      return;
    }

    const cleanUrl = serverUrl.trim();
    const cleanChannel = channel.trim() || config.DEFAULT_CHANNEL;
    const cleanToken = pairingToken.trim();

    const reachable = await testServerConnection(cleanUrl, cleanToken);
    if (!reachable.success) {
      Alert.alert('Server Unreachable', reachable.error || 'Cannot connect to server.');
      return;
    }

    try {
      if (transportType === 'socketio') {
        broadcastService.setTransport(
          new SocketIOTransport(cleanUrl, getRelayDeviceId(), cleanChannel, cleanToken),
        );
      } else {
        const httpUrl = cleanUrl.replace(/^ws:\/\//i, 'http://').replace(/^wss:\/\//i, 'https://');
        broadcastService.setTransport(
          new HTTPTransport(httpUrl, cleanChannel, cleanToken, getRelayDeviceId()),
        );
      }
      await savePairing(false);
      refreshTransportStatus();
      Alert.alert(
        transportType === 'socketio' ? 'Socket.IO Connected' : 'HTTP Polling Active',
        `Channel: ${cleanChannel}\nURL: ${cleanUrl}`,
      );
    } catch (error) {
      Alert.alert('Connection Error', error instanceof Error ? error.message : 'Failed to connect.');
    }
  };

  const handleDisconnect = () => {
    broadcastService.setTransport(new NoopTransport());
    refreshTransportStatus();
  };

  const handleGenerateRandomNumber = () => {
    const result = (Math.floor(Math.random() * 200) + 1).toString().padStart(3, '0');
    setRandomNumber(result);
    void broadcastService.publish({ type: 'randomNumber', number: result, at: Date.now() });
  };

  const handleSendCustomMessage = () => {
    const trimmed = customMessage.trim();
    if (!trimmed) return;
    void broadcastService.publish({ type: 'randomNumber', number: trimmed, at: Date.now() });
    setCustomMessage('');
  };

  const getMessageColor = (type: BroadcastPayload['type']) => {
    switch (type) {
      case 'randomNumber': return AppPalette.primary;
      case 'liveInput': return AppPalette.primaryDark;
      case 'scanResult': return AppPalette.success;
      default: return AppPalette.mutedText;
    }
  };

  const isRemoteActive = transportStatus.type !== 'NoopTransport' && transportStatus.type !== 'unknown';
  const urlPlaceholder =
    transportType === 'http' ? config.HTTP_SERVER_URL : config.SOCKETIO_SERVER_URL;

  return (
    <ScrollView style={styles.container} contentContainerStyle={styles.content}>
      {/* Role & Status */}
      <View style={styles.section}>
        <Text style={styles.sectionTitle}>Device Role</Text>
        <View style={styles.selectorRow}>
          <TouchableOpacity
            style={[styles.selectorOption, deviceMode === 'emitter' && styles.selectorOptionActive]}
            onPress={() => setDeviceMode('emitter')}
          >
            <Text style={[styles.selectorText, deviceMode === 'emitter' && styles.selectorTextActive]}>
              Emitter (A)
            </Text>
          </TouchableOpacity>
          <TouchableOpacity
            style={[styles.selectorOption, deviceMode === 'receiver' && styles.selectorOptionActive]}
            onPress={() => setDeviceMode('receiver')}
          >
            <Text style={[styles.selectorText, deviceMode === 'receiver' && styles.selectorTextActive]}>
              Receiver (B)
            </Text>
          </TouchableOpacity>
        </View>
        <Text style={styles.hintText}>
          Both Emitter (A) and Receiver (B) must connect to the same URL, port, channel, and pairing key.
        </Text>
        <Text style={styles.statusInfo}>
          Active Transport: {transportStatus.type} ({transportStatus.status.toUpperCase()})
        </Text>
      </View>

      {/* Manual Pairing Configuration */}
      <View style={styles.section}>
        <Text style={styles.sectionTitle}>Manual Pairing</Text>

        <View style={styles.selectorRow}>
          <TouchableOpacity
            style={[styles.selectorOption, transportType === 'socketio' && styles.selectorOptionActive]}
            onPress={() => handleSelectTransport('socketio')}
          >
            <Text style={[styles.selectorText, transportType === 'socketio' && styles.selectorTextActive]}>
              Socket.IO ({config.SOCKETIO_PORT})
            </Text>
          </TouchableOpacity>
          <TouchableOpacity
            style={[styles.selectorOption, transportType === 'http' && styles.selectorOptionActive]}
            onPress={() => handleSelectTransport('http')}
          >
            <Text style={[styles.selectorText, transportType === 'http' && styles.selectorTextActive]}>
              HTTP ({config.HTTP_PORT})
            </Text>
          </TouchableOpacity>
          <TouchableOpacity
            style={[styles.selectorOption, transportType === 'noop' && styles.selectorOptionActive]}
            onPress={() => handleSelectTransport('noop')}
          >
            <Text style={[styles.selectorText, transportType === 'noop' && styles.selectorTextActive]}>
              Local Only
            </Text>
          </TouchableOpacity>
        </View>

        {transportType !== 'noop' && (
          <>
            <View style={styles.fieldGroup}>
              <Text style={styles.label}>Server URL</Text>
              <TextInput
                style={styles.input}
                value={serverUrl}
                onChangeText={setServerUrl}
                placeholder={urlPlaceholder}
                placeholderTextColor={AppPalette.mutedText}
                autoCapitalize="none"
                autoCorrect={false}
              />
            </View>
            <View style={styles.fieldGroup}>
              <Text style={styles.label}>Channel (2 devices per channel)</Text>
              <TextInput
                style={styles.input}
                value={channel}
                onChangeText={setChannel}
                placeholder={config.DEFAULT_CHANNEL}
                placeholderTextColor={AppPalette.mutedText}
                autoCapitalize="none"
                autoCorrect={false}
              />
            </View>
            <View style={styles.fieldGroup}>
              <Text style={styles.label}>Pairing Key</Text>
              <TextInput
                style={styles.input}
                value={pairingToken}
                onChangeText={setPairingToken}
                placeholder="Shared secret key from relay server"
                placeholderTextColor={AppPalette.mutedText}
                secureTextEntry
                autoCapitalize="none"
                autoCorrect={false}
              />
            </View>
          </>
        )}

        <View style={styles.buttonGroup}>
          <TouchableOpacity
            style={[styles.button, isRemoteActive ? styles.disconnectButton : styles.connectButton]}
            onPress={isRemoteActive ? handleDisconnect : () => { void handleConnect(); }}
          >
            <Text style={styles.buttonText}>
              {isRemoteActive ? 'Disconnect' : 'Connect'}
            </Text>
          </TouchableOpacity>

          {transportType !== 'noop' && (
            <View style={styles.secondaryButtons}>
              <TouchableOpacity
                style={[styles.button, styles.secondaryButton]}
                onPress={() => { void handleTestConnectivity(); }}
              >
                <Text style={styles.buttonText}>Test Connection</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={[styles.button, styles.secondaryButton]}
                onPress={() => { void savePairing(true); }}
              >
                <Text style={styles.buttonText}>Save Pairing</Text>
              </TouchableOpacity>
            </View>
          )}
        </View>
      </View>

      {/* Emitter Controls */}
      {deviceMode === 'emitter' && (
        <>
          <View style={[styles.section, styles.randomNumberContainer]}>
            <Text style={styles.sectionTitle}>Random Number Generator</Text>
            <View style={styles.randomDisplay}>
              <Text style={styles.displayedNumber}>{randomNumber || '---'}</Text>
            </View>
            <TouchableOpacity style={[styles.button, styles.fullWidth]} onPress={handleGenerateRandomNumber}>
              <Text style={styles.buttonText}>Generate Random Number</Text>
            </TouchableOpacity>
          </View>

          <View style={styles.section}>
            <Text style={styles.sectionTitle}>Custom Message</Text>
            <View style={styles.inlineRow}>
              <TextInput
                style={[styles.input, styles.inlineInput]}
                value={customMessage}
                onChangeText={setCustomMessage}
                placeholder="Enter custom message"
                placeholderTextColor={AppPalette.mutedText}
              />
              <TouchableOpacity style={[styles.button, styles.inlineButton]} onPress={handleSendCustomMessage}>
                <Text style={styles.buttonText}>Send</Text>
              </TouchableOpacity>
            </View>
          </View>
        </>
      )}

      {/* Messages Log */}
      <View style={styles.section}>
        <Text style={styles.sectionTitle}>
          {deviceMode === 'receiver' ? 'Received Messages' : 'Messages Log'}
        </Text>
        {receivedMessages.length === 0 ? (
          <Text style={styles.noMessages}>No messages yet...</Text>
        ) : (
          receivedMessages.slice().reverse().map((msg, index) => (
            <View key={`${msg.timestamp}-${index}`} style={styles.messageContainer}>
              <View style={styles.messageHeader}>
                <Text style={[styles.messageType, { color: getMessageColor(msg.type) }]}>
                  {msg.type.toUpperCase()}
                </Text>
                <Text style={styles.messageTime}>{new Date(msg.timestamp).toLocaleTimeString()}</Text>
              </View>
              <Text style={[styles.messageValue, { color: getMessageColor(msg.type) }]}>
                {msg.value}
              </Text>
            </View>
          ))
        )}
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: AppPalette.background,
  },
  content: {
    flexGrow: 1,
    width: '100%',
    maxWidth: 960,
    alignSelf: 'center',
    padding: 16,
  },
  section: {
    marginBottom: 20,
    padding: 16,
    backgroundColor: AppPalette.surface,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: AppPalette.borderLight,
  },
  randomNumberContainer: {
    padding: 20,
    backgroundColor: AppPalette.primaryLight,
    borderRadius: 12,
    borderColor: AppPalette.primarySelected,
    alignItems: 'center',
  },
  sectionTitle: {
    fontSize: 18,
    fontWeight: 'bold',
    marginBottom: 12,
    color: AppPalette.text,
  },
  selectorRow: {
    flexDirection: 'row',
    gap: 8,
    marginBottom: 12,
  },
  selectorOption: {
    flex: 1,
    paddingVertical: 10,
    paddingHorizontal: 8,
    borderRadius: 8,
    backgroundColor: AppPalette.borderLight,
    alignItems: 'center',
    borderWidth: 1,
    borderColor: AppPalette.border,
  },
  selectorOptionActive: {
    backgroundColor: AppPalette.primary,
    borderColor: AppPalette.primary,
  },
  selectorText: {
    fontSize: 12,
    fontWeight: '600',
    color: AppPalette.mutedText,
    textAlign: 'center',
  },
  selectorTextActive: {
    color: AppPalette.surface,
  },
  hintText: {
    fontSize: 13,
    color: AppPalette.mutedText,
    marginBottom: 6,
  },
  statusInfo: {
    fontSize: 14,
    fontWeight: '600',
    color: AppPalette.text,
    marginTop: 4,
  },
  fieldGroup: {
    marginBottom: 12,
  },
  label: {
    fontWeight: '600',
    color: AppPalette.text,
    marginBottom: 4,
  },
  input: {
    borderWidth: 1,
    borderColor: AppPalette.border,
    borderRadius: 6,
    paddingHorizontal: 10,
    paddingVertical: 9,
    backgroundColor: AppPalette.surface,
    color: AppPalette.text,
  },
  buttonGroup: {
    marginTop: 4,
    gap: 8,
  },
  secondaryButtons: {
    flexDirection: 'row',
    gap: 8,
  },
  button: {
    backgroundColor: AppPalette.primary,
    paddingHorizontal: 16,
    paddingVertical: 12,
    borderRadius: 8,
    alignItems: 'center',
    justifyContent: 'center',
  },
  secondaryButton: {
    flex: 1,
    backgroundColor: AppPalette.primaryDark,
  },
  connectButton: {
    backgroundColor: AppPalette.success,
  },
  disconnectButton: {
    backgroundColor: AppPalette.danger,
  },
  fullWidth: {
    alignSelf: 'stretch',
  },
  buttonText: {
    color: AppPalette.surface,
    fontSize: 15,
    fontWeight: 'bold',
  },
  randomDisplay: {
    backgroundColor: AppPalette.surface,
    padding: 20,
    borderRadius: 8,
    marginBottom: 16,
    minWidth: 120,
    alignItems: 'center',
    borderWidth: 1,
    borderColor: AppPalette.primarySelected,
  },
  displayedNumber: {
    fontSize: 32,
    fontWeight: 'bold',
    color: AppPalette.primary,
    fontFamily: 'monospace',
  },
  inlineRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  inlineInput: {
    flex: 1,
  },
  inlineButton: {
    paddingHorizontal: 20,
  },
  noMessages: {
    fontSize: 15,
    color: AppPalette.mutedText,
    textAlign: 'center',
    fontStyle: 'italic',
    marginVertical: 16,
  },
  messageContainer: {
    backgroundColor: AppPalette.surface,
    padding: 12,
    marginVertical: 4,
    borderRadius: 8,
    borderLeftWidth: 4,
    borderLeftColor: AppPalette.primary,
    borderWidth: 1,
    borderColor: AppPalette.borderLight,
  },
  messageHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 4,
  },
  messageType: {
    fontSize: 12,
    fontWeight: 'bold',
  },
  messageTime: {
    fontSize: 12,
    color: AppPalette.mutedText,
  },
  messageValue: {
    fontSize: 16,
    fontWeight: 'bold',
  },
});
