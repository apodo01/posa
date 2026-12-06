import React, { useEffect, useState, useCallback, useRef } from 'react';
import { io, Socket } from 'socket.io-client';
import { broadcastService, isLocalNetworkUrl, SocketIOTransport, HTTPTransport, NoopTransport } from '@/services/broadcastService';
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as SecureStore from 'expo-secure-store';
import { Alert, Button, ScrollView, StyleSheet, Text, TextInput, TouchableOpacity, View } from 'react-native';
import config from '@/config';
import { AppPalette } from '@/constants/Colors';
import { authStore } from '@/services/auth/store';

// Message types for two-device communication
type MessageType = 'random-number' | 'ticket-status' | 'winning-number' | 'device-info' | 'heartbeat' | 'live-input' | 'scan-result';

interface WebSocketMessage {
  type: MessageType;
  value: string;
  timestamp: number;
}

type DeviceMode = 'emitter' | 'receiver';

export default function WebsoketScreen() {
  // Device configuration
  const [deviceMode, setDeviceMode] = useState<DeviceMode>('emitter');

  // Connection settings - opt-in local network only
  const [serverUrl, setServerUrl] = useState(config.SOCKETIO_SERVER_URL);
  const [channel, setChannel] = useState(config.DEFAULT_CHANNEL);
  const [pairingToken, setPairingToken] = useState('');
  const deviceIdRef = useRef<string>('');

  const getRelayDeviceId = useCallback(() => {
    if (!deviceIdRef.current) {
      deviceIdRef.current =
        authStore.getSession().deviceId || `device-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    }
    return deviceIdRef.current;
  }, []);

  // Message data
  const [randomNumber, setRandomNumber] = useState<string>('');
  const [receivedMessages, setReceivedMessages] = useState<WebSocketMessage[]>([]);
  const [customMessage, setCustomMessage] = useState('');

  // Transport configuration - simplified to Socket.IO as primary
  const [transportType, setTransportType] = useState<'socketio' | 'http' | 'noop'>('socketio');
  const [connectionStatus, setConnectionStatus] = useState<'connecting' | 'connected' | 'disconnected' | 'error'>('disconnected');

  // Socket.IO client state
  const [socket, setSocket] = useState<Socket | null>(null);

  // Polling state for HTTP receiver
  const [lastTimestamp, setLastTimestamp] = useState(0);
  const [pollingInterval, setPollingInterval] = useState<ReturnType<typeof setTimeout> | null>(null);

  // Subscribe to broadcastService for all received data
  useEffect(() => {
    const unsubscribe = broadcastService.subscribe((payload) => {
      // Convert broadcastService payload to WebSocketMessage format for UI display
      const message: WebSocketMessage = {
        type: payload.type as MessageType,
        value: payload.type === 'randomNumber' ? payload.number :
               payload.type === 'scanResult' ? (payload.message ?? JSON.stringify({
                 ticketId: payload.ticketId,
                 isWin: payload.isWin,
                 payout: payload.payout,
                 at: payload.at
               })) :
               payload.type === 'liveInput' ? JSON.stringify({
                 items: payload.items,
                 at: payload.at
               }) : 'Unknown data',
        timestamp: payload.at
      };

      setReceivedMessages(prev => [...prev.slice(-9), message]);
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
        if (savedUrl) setServerUrl(savedUrl);
        if (savedChannel) setChannel(savedChannel);
        if (savedToken) setPairingToken(savedToken);
      } catch {}
    })();
  }, []);

  const savePairing = async () => {
    try {
      await Promise.all([
        AsyncStorage.setItem('pairing:url', serverUrl),
        AsyncStorage.setItem('pairing:channel', channel),
        pairingToken.trim()
          ? SecureStore.setItemAsync('pairing:token', pairingToken.trim())
          : SecureStore.deleteItemAsync('pairing:token'),
      ]);
    } catch {}
  };

  // Server URL validation (local network only + pairing key required)
  const validateServerUrl = useCallback((url: string): { isValid: boolean; error?: string } => {
    if (!url.trim()) {
      return { isValid: false, error: 'Server URL is required' };
    }

    try {
      const urlObj = new URL(url);

      // Check protocol
      if (!['http:', 'https:', 'ws:', 'wss:'].includes(urlObj.protocol)) {
        return { isValid: false, error: 'URL must start with http://, https://, ws://, or wss://' };
      }

      // Check hostname
      if (!urlObj.hostname) {
        return { isValid: false, error: 'Invalid hostname in URL' };
      }

      // Check port if specified
      if (urlObj.port && (parseInt(urlObj.port) < 1 || parseInt(urlObj.port) > 65535)) {
        return { isValid: false, error: 'Port must be between 1-65535' };
      }

      if (!isLocalNetworkUrl(url)) {
        return { isValid: false, error: 'Only local network addresses (e.g., 192.168.x.x, 10.x.x.x, localhost) are allowed' };
      }

      if (!pairingToken.trim()) {
        return { isValid: false, error: 'Pairing key is required so only Device A and Device B share this connection' };
      }

      return { isValid: true };
    } catch {
      return { isValid: false, error: 'Invalid URL format' };
    }
  }, [pairingToken]);

  // Test server connectivity
  const testServerConnection = async (url: string): Promise<{ success: boolean; error?: string }> => {
    try {
      const urlObj = new URL(url);
      const httpProtocol = urlObj.protocol === 'wss:' ? 'https:' : urlObj.protocol === 'ws:' ? 'http:' : urlObj.protocol;
      const healthUrl = `${httpProtocol}//${urlObj.host}/health`;

      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), 5000); // 5 second timeout

      const response = await fetch(healthUrl, {
        method: 'GET',
        signal: controller.signal,
        headers: {
          'Accept': 'application/json',
          'Authorization': `Bearer ${pairingToken.trim()}`,
        },
      });

      clearTimeout(timeoutId);

      if (response.ok) {
        return { success: true };
      } else {
        return { success: false, error: `Server responded with status ${response.status}` };
      }
    } catch (error: any) {
      if (error.name === 'AbortError') {
        return { success: false, error: 'Connection timeout - server may be unreachable' };
      }
      return { success: false, error: `Connection failed: ${error.message}` };
    }
  };

  // Connect to Socket.IO server
  const connectSocket = useCallback(() => {
    if (socket?.connected) return;

    const validation = validateServerUrl(serverUrl);
    if (!validation.isValid) {
      Alert.alert('Cannot Connect', validation.error);
      return;
    }

    setConnectionStatus('connecting');

    try {
      const newSocket = io(serverUrl, {
        auth: {
          token: pairingToken.trim(),
        },
        query: {
          channel: channel,
          deviceId: getRelayDeviceId(),
        },
        transports: ['websocket']
      });

      newSocket.on('connect', () => {
        setConnectionStatus('connected');
        console.log('Socket.IO connected');
      });

      newSocket.on('disconnect', () => {
        setConnectionStatus('disconnected');
        console.log('Socket.IO disconnected');
      });

      newSocket.on('broadcast', (data: WebSocketMessage) => {
        setReceivedMessages(prev => [...prev.slice(-9), data]);

        // Bridge inbound messages to broadcastService
        try {
          if (data.type === 'random-number') {
            broadcastService.publish({ type: 'randomNumber', number: data.value, at: data.timestamp }).catch(() => {});
          } else if (data.type === 'scan-result') {
            const parsed = JSON.parse(data.value);
            if (parsed && typeof parsed === 'object') {
              broadcastService.publish({
                type: 'scanResult',
                ticketId: parsed.ticketId,
                message: typeof parsed.message === 'string' ? parsed.message : undefined,
                isWin: typeof parsed.isWin === 'boolean' || parsed.isWin === null
                  ? parsed.isWin
                  : undefined,
                payout: typeof parsed.payout === 'number' ? parsed.payout : undefined,
                at: Number(parsed.at) || data.timestamp
              }).catch(() => {});
            }
          } else if (data.type === 'live-input') {
            const parsed = JSON.parse(data.value);
            if (parsed && Array.isArray(parsed.items)) {
              const items = parsed.items
                .map((it: any) => ({ number: String(it?.number ?? ''), price: Number(it?.price ?? 0) }))
                .filter((it: any) => it.number && !isNaN(it.price) && it.price > 0);
              broadcastService.publish({ type: 'liveInput', items, at: Number(parsed.at) || data.timestamp }).catch(() => {});
            }
          }
        } catch {}
      });

      setSocket(newSocket);
    } catch (error) {
      console.error('Socket.IO connection failed:', error);
      setConnectionStatus('error');
    }
  }, [serverUrl, channel, pairingToken, socket, validateServerUrl, getRelayDeviceId]);

  const disconnectSocket = useCallback(() => {
    if (socket) {
      socket.disconnect();
      setSocket(null);
      setConnectionStatus('disconnected');
    }
  }, [socket]);

  // Test server connectivity
  const testServerConnectivity = async () => {
    const validation = validateServerUrl(serverUrl);
    if (!validation.isValid) {
      Alert.alert('Invalid Server URL', validation.error);
      return false;
    }

    const testResult = await testServerConnection(serverUrl);
    if (!testResult.success) {
      Alert.alert('Server Unreachable', testResult.error || 'Cannot connect to server');
      return false;
    }

    return true;
  };

  // HTTP polling for receiver mode
  useEffect(() => {
    if (deviceMode === 'receiver' && transportType === 'http') {
      if (!isLocalNetworkUrl(serverUrl) || !pairingToken.trim()) {
        return;
      }
      const poll = async () => {
        try {
          const baseHttpUrl = serverUrl.replace('ws://', 'http://').replace('wss://', 'https://');
          const response = await fetch(
            `${baseHttpUrl}/broadcasts?since=${lastTimestamp}&channel=${encodeURIComponent(channel)}`,
            {
              headers: {
                Authorization: `Bearer ${pairingToken.trim()}`,
                'x-device-id': getRelayDeviceId(),
              },
            },
          );
          if (response.ok) {
            const broadcasts: any[] = await response.json();
            console.log('HTTP Polling: Received broadcasts:', broadcasts.length);

            broadcasts.forEach(broadcast => {
              if (broadcast.at > lastTimestamp) {
                console.log('Processing broadcast:', broadcast.type, broadcast);
                // Bridge to broadcastService
                try {
                  broadcastService.publish(broadcast);
                  setLastTimestamp(Math.max(lastTimestamp, broadcast.at));
                } catch (error) {
                  console.error('Failed to bridge broadcast:', error);
                }
              }
            });
          } else {
            console.error('HTTP polling failed:', response.status);
          }
        } catch (error) {
          console.error('HTTP polling error:', error);
        }
      };

      // Start polling
      poll(); // Initial poll
      const interval = setInterval(poll, 2000); // Poll every 2 seconds
      setPollingInterval(interval);

      return () => {
        if (interval) clearInterval(interval);
        setPollingInterval(null);
      };
    } else {
      // Stop polling if not in receiver mode or HTTP not connected
      if (pollingInterval) {
        clearInterval(pollingInterval);
        setPollingInterval(null);
      }
    }
  }, [deviceMode, transportType, serverUrl, lastTimestamp]);

  // Send device info when connected
  useEffect(() => {
    if (connectionStatus === 'connected' && socket) {
      const deviceInfo: WebSocketMessage = {
        type: 'device-info',
        value: JSON.stringify({
          deviceId: 'react-native-device',
          platform: 'react-native',
          timestamp: Date.now()
        }),
        timestamp: Date.now()
      };

      socket.emit('broadcast', deviceInfo);
    }
  }, [connectionStatus, socket]);

  // Send heartbeat every 30 seconds
  useEffect(() => {
    if (connectionStatus === 'connected' && socket) {
      const interval = setInterval(() => {
        const heartbeat: WebSocketMessage = {
          type: 'heartbeat',
          value: deviceMode,
          timestamp: Date.now()
        };
        socket.emit('broadcast', heartbeat);
      }, 30000);
      return () => clearInterval(interval);
    }
  }, [connectionStatus, socket, deviceMode]);

  // Generate random number
  const generateRandomNumber = () => {
    const num = Math.floor(Math.random() * 200) + 1;
    return num.toString().padStart(3, '0');
  };

  const handleGenerateRandomNumber = (): string => {
    const result = generateRandomNumber();
    setRandomNumber(result);

    // Broadcast via broadcastService
    try {
      broadcastService.publish({ type: 'randomNumber', number: result, at: Date.now() });
    } catch {}

    return result;
  };

  const handleSendTicketStatus = (isWinner: boolean) => {
    const statusMessage = isWinner ? 'Ticket Winner!' : 'Ticket Not Winner';

    // Send via broadcastService
    try {
      broadcastService.publish({
        type: 'randomNumber',
        number: statusMessage,
        at: Date.now()
      });
    } catch {}
  };

  const handleSendCustomMessage = () => {
    if (!customMessage.trim()) return;

    // Send via broadcastService
    try {
      broadcastService.publish({
        type: 'randomNumber',
        number: customMessage,
        at: Date.now()
      });
    } catch {}

    setCustomMessage('');
  };

  const configureTransport = () => {
    Alert.alert(
      'Configure Transport',
      'Choose transport method for cross-device communication:',
      [
        {
          text: 'Socket.IO (Real-time)',
          onPress: async () => {
            const isReachable = await testServerConnectivity();
            if (!isReachable) return;

            try {
              const socketTransport = new SocketIOTransport(
                serverUrl,
                getRelayDeviceId(),
                channel,
                pairingToken.trim(),
              );
              broadcastService.setTransport(socketTransport);
              setTransportType('socketio');
              Alert.alert('Socket.IO Configured', `Connected to: ${serverUrl}`);
            } catch (error) {
              Alert.alert('Socket.IO Error', error instanceof Error ? error.message : 'Failed to connect to Socket.IO server');
            }
          }
        },
        {
          text: 'HTTP Polling',
          onPress: async () => {
            const isReachable = await testServerConnectivity();
            if (!isReachable) return;

            try {
              const httpTransport = new HTTPTransport(
                serverUrl.replace('ws://', 'http://').replace('wss://', 'https://'),
                channel,
                pairingToken.trim(),
                getRelayDeviceId(),
              );
              broadcastService.setTransport(httpTransport);
              setTransportType('http');
              Alert.alert('HTTP Configured', `Using HTTP server: ${serverUrl}`);
            } catch (error) {
              Alert.alert('HTTP Error', error instanceof Error ? error.message : 'Failed to configure HTTP transport');
            }
          }
        },
        {
          text: 'Local Only (Demo)',
          onPress: () => {
            broadcastService.setTransport(new NoopTransport());
            setTransportType('noop');
            Alert.alert('Local Mode', 'Using in-memory transport (same device only)');
          }
        },
        { text: 'Cancel', style: 'cancel' }
      ]
    );
  };

  const getTransportStatus = () => {
    const status = broadcastService.getTransportStatus();
    return status.length > 0 ? status[0] : { type: 'unknown', status: 'unknown' };
  };

  const getTransportStatusColor = (transport: 'socketio' | 'http' | 'noop') => {
    const status = getTransportStatus();
    if (status.type.toLowerCase().includes(transport)) {
      return status.status === 'connected' ? AppPalette.success : AppPalette.danger;
    }
    return AppPalette.mutedText;
  };

  const formatTimestamp = (timestamp: number) => {
    return new Date(timestamp).toLocaleTimeString();
  };

  const getMessageColor = (type: MessageType) => {
    switch (type) {
      case 'random-number': return AppPalette.primary;
      case 'winning-number': return AppPalette.success;
      case 'ticket-status': return AppPalette.primary;
      case 'live-input': return AppPalette.primaryDark;
      case 'scan-result': return AppPalette.primary;
      default: return AppPalette.mutedText;
    }
  };

  return (
    <ScrollView style={styles.container} contentContainerStyle={styles.content}>
      {/* Device Configuration */}
      <View style={styles.section}>
        <Text style={styles.sectionTitle}>Device Configuration</Text>
        <View style={styles.row}>
          <Text style={styles.label}>Mode:</Text>
          <Button
            title={deviceMode === 'emitter' ? 'Switch to Receiver' : 'Switch to Emitter'}
            onPress={() => setDeviceMode(prev => prev === 'emitter' ? 'receiver' : 'emitter')}
          />
        </View>
        <Text style={styles.deviceInfo}>Device ID: Auto-generated</Text>
        <Text style={styles.deviceInfo}>Current Mode: {deviceMode.toUpperCase()}</Text>
        <Text style={styles.deviceInfo}>Connection Status: {connectionStatus.toUpperCase()}</Text>
      </View>

      {/* Server Configuration */}
      <View style={styles.section}>
        <Text style={styles.sectionTitle}>Server Configuration</Text>
        <View style={styles.urlRow}>
          <Text style={styles.label}>Server URL:</Text>
          <TextInput
            style={[styles.input, styles.urlInput]}
            value={serverUrl}
            onChangeText={setServerUrl}
            placeholder="ws://192.168.1.100:8080"
          />
        </View>
        <View style={styles.urlRow}>
          <Text style={styles.label}>Channel:</Text>
          <TextInput
            style={[styles.input, styles.urlInput]}
            value={channel}
            onChangeText={setChannel}
            placeholder="default"
          />
        </View>
        <View style={styles.urlRow}>
          <Text style={styles.label}>Pairing Key:</Text>
          <TextInput
            style={[styles.input, styles.urlInput]}
            value={pairingToken}
            onChangeText={setPairingToken}
            placeholder="Shared secret key"
            secureTextEntry
            autoCapitalize="none"
            autoCorrect={false}
          />
        </View>
        <TouchableOpacity style={styles.button} onPress={testServerConnectivity}>
          <Text style={styles.buttonText}>Test Connection</Text>
        </TouchableOpacity>
      </View>

      {/* Connection Controls */}
      <View style={styles.section}>
        <Text style={styles.sectionTitle}>Connection Controls</Text>
        <View style={styles.row}>
          <Button
            title={connectionStatus === 'connected' ? 'Disconnect' : 'Connect'}
            onPress={connectionStatus === 'connected' ? disconnectSocket : connectSocket}
            color={connectionStatus === 'connected' ? AppPalette.danger : AppPalette.success}
          />
        </View>
        <TouchableOpacity style={styles.button} onPress={savePairing}>
          <Text style={styles.buttonText}>Save Pairing</Text>
        </TouchableOpacity>
      </View>

      {/* Transport Configuration */}
      <View style={styles.section}>
        <Text style={styles.sectionTitle}>Broadcast Transport Configuration</Text>
        <Text style={styles.deviceInfo}>Current Transport: {transportType.toUpperCase()}</Text>

        <View style={styles.transportSelector}>
          <TouchableOpacity
            style={[styles.transportOption, transportType === 'socketio' && styles.transportOptionActive]}
            onPress={() => setTransportType('socketio')}
          >
            <Text style={[styles.transportOptionText, transportType === 'socketio' && styles.transportOptionTextActive]}>
              🌐 Socket.IO (Real-time)
            </Text>
          </TouchableOpacity>
          <TouchableOpacity
            style={[styles.transportOption, transportType === 'http' && styles.transportOptionActive]}
            onPress={() => setTransportType('http')}
          >
            <Text style={[styles.transportOptionText, transportType === 'http' && styles.transportOptionTextActive]}>
              📡 HTTP Polling
            </Text>
          </TouchableOpacity>
          <TouchableOpacity
            style={[styles.transportOption, transportType === 'noop' && styles.transportOptionActive]}
            onPress={() => setTransportType('noop')}
          >
            <Text style={[styles.transportOptionText, transportType === 'noop' && styles.transportOptionTextActive]}>
              💻 Local Only (Demo)
            </Text>
          </TouchableOpacity>
        </View>

        {/* Socket.IO Configuration */}
        {transportType === 'socketio' && (
          <View style={styles.transportConfig}>
            <Text style={styles.configTitle}>Socket.IO Settings</Text>
            <Text style={styles.configDescription}>
              Configure Socket.IO transport for real-time communication
            </Text>
            <TouchableOpacity
              style={[styles.button, { backgroundColor: AppPalette.primary }]}
              onPress={configureTransport}
            >
              <Text style={styles.buttonText}>
                Configure Socket.IO Transport
              </Text>
            </TouchableOpacity>
          </View>
        )}

        {/* HTTP Configuration */}
        {transportType === 'http' && (
          <View style={styles.transportConfig}>
            <Text style={styles.configTitle}>HTTP Settings</Text>
            <Text style={styles.configDescription}>
              Configure HTTP transport for polling-based communication
            </Text>
            <TouchableOpacity
              style={[styles.button, { backgroundColor: AppPalette.success }]}
              onPress={configureTransport}
            >
              <Text style={styles.buttonText}>
                Configure HTTP Transport
              </Text>
            </TouchableOpacity>
            {deviceMode === 'receiver' && (
              <Text style={styles.deviceInfo}>
                Polling Status: {pollingInterval ? 'Active' : 'Inactive'}
              </Text>
            )}
          </View>
        )}

        <Text style={styles.deviceInfo}>
          Status: {getTransportStatus().type} ({getTransportStatus().status})
        </Text>
      </View>

      {deviceMode === 'emitter' && (
        <>
          {/* Random Number Generator */}
          <View style={[styles.section, styles.randomNumberContainer]}>
            <Text style={styles.sectionTitle}>Random Number Generator</Text>
            <View style={styles.randomDisplay}>
              <Text style={styles.displayedNumber}>
                {randomNumber || '---'}
              </Text>
            </View>
            <View style={styles.row}>
              <Button
                title="Generate Random Number"
                onPress={handleGenerateRandomNumber}
                color={AppPalette.primary}
              />
            </View>
          </View>

          {/* Ticket Status */}
          <View style={styles.section}>
            <Text style={styles.sectionTitle}>Ticket Status</Text>
            <View style={styles.row}>
              <Button
                title="Ticket Winner"
                onPress={() => handleSendTicketStatus(true)}
                color={AppPalette.success}
              />
              <View style={{ width: 8 }} />
              <Button
                title="Ticket Not Winner"
                onPress={() => handleSendTicketStatus(false)}
                color={AppPalette.danger}
              />
            </View>

            <Text style={styles.label}>Custom Message:</Text>
            <View style={styles.row}>
              <TextInput
                style={styles.input}
                value={customMessage}
                onChangeText={setCustomMessage}
                placeholder="Enter custom message"
              />
              <Button
                title="Send"
                onPress={handleSendCustomMessage}
              />
            </View>
          </View>
        </>
      )}

      {/* Messages Display */}
      <View style={styles.section}>
        <Text style={styles.sectionTitle}>
          {deviceMode === 'receiver' ? 'Received Messages' : 'Sent Messages Log'}
        </Text>
        {deviceMode === 'receiver' && transportType === 'http' && (
          <Text style={styles.deviceInfo}>
            HTTP Polling: Active (checking every 2 seconds)
          </Text>
        )}
        {receivedMessages.length === 0 ? (
          <Text style={styles.noMessages}>No messages received yet...</Text>
        ) : (
          receivedMessages.slice().reverse().map((msg, index) => (
            <View key={`${msg.timestamp}-${index}`} style={styles.messageContainer}>
              <View style={styles.messageHeader}>
                <Text style={[styles.messageType, { color: getMessageColor(msg.type) }]}>
                  {msg.type.toUpperCase()}
                </Text>
                <Text style={styles.messageTime}>{formatTimestamp(msg.timestamp)}</Text>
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
    marginBottom: 20,
    padding: 20,
    backgroundColor: AppPalette.primaryLight,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: AppPalette.primarySelected,
    alignItems: 'center',
  },
  sectionTitle: {
    fontSize: 18,
    fontWeight: 'bold',
    marginBottom: 12,
    color: AppPalette.text,
  },
  sectionSubtitle: {
    fontSize: 14,
    color: AppPalette.mutedText,
    marginBottom: 16,
    textAlign: 'center',
    fontStyle: 'italic',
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
  autoSyncInfo: {
    marginTop: 12,
    alignItems: 'center',
  },
  syncText: {
    fontSize: 12,
    color: AppPalette.mutedText,
    marginVertical: 2,
  },
  rangeText: {
    fontSize: 12,
    color: AppPalette.mutedText,
    marginVertical: 2,
  },
  deviceInfo: {
    fontSize: 14,
    color: AppPalette.mutedText,
    marginVertical: 2,
  },
  connectedDevices: {
    fontSize: 14,
    color: AppPalette.success,
    fontWeight: 'bold',
    marginTop: 8,
  },
  label: {
    fontWeight: 'bold',
    marginTop: 8,
    marginRight: 8,
  },
  status: {
    marginTop: 8,
    fontWeight: 'bold',
  },
  error: {
    color: AppPalette.danger,
    marginTop: 4,
  },
  row: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    marginVertical: 8,
  },
  input: {
    flex: 1,
    borderWidth: 1,
    borderColor: AppPalette.border,
    borderRadius: 4,
    padding: 8,
    backgroundColor: AppPalette.surface,
    marginRight: 8,
    minWidth: 60,
  },
  urlRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    marginTop: 8,
    marginBottom: 8,
  },
  urlInput: {
    width: 140,
    maxWidth: '100%',
    minWidth: 80,
  },
  message: {
    minHeight: 20,
    marginVertical: 8,
    color: AppPalette.text,
  },
  generatedNumber: {
    fontSize: 22,
    color: AppPalette.primary,
    fontWeight: 'bold',
    marginTop: 12,
    marginBottom: 2,
    textAlign: 'center',
  },
  receivedNumber: {
    fontSize: 20,
    color: AppPalette.success,
    fontWeight: 'bold',
    marginTop: 8,
    textAlign: 'center',
  },
  noMessages: {
    fontSize: 16,
    color: AppPalette.mutedText,
    textAlign: 'center',
    fontStyle: 'italic',
    marginVertical: 20,
  },
  messageContainer: {
    backgroundColor: AppPalette.surface,
    padding: 12,
    marginVertical: 4,
    borderRadius: 8,
    borderLeftWidth: 4,
    borderLeftColor: AppPalette.primary,
    shadowColor: '#000',
    shadowOffset: {
      width: 0,
      height: 1,
    },
    shadowOpacity: 0.1,
    shadowRadius: 2,
    elevation: 2,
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
    textTransform: 'uppercase',
  },
  messageTime: {
    fontSize: 12,
    color: AppPalette.mutedText,
  },
  messageValue: {
    fontSize: 18,
    fontWeight: 'bold',
    marginVertical: 4,
  },
  messageDevice: {
    fontSize: 12,
    color: AppPalette.mutedText,
    fontStyle: 'italic',
  },
  button: {
    backgroundColor: AppPalette.primary,
    paddingHorizontal: 16,
    paddingVertical: 12,
    borderRadius: 8,
    alignItems: 'center',
    marginVertical: 8,
  },
  buttonText: {
    color: AppPalette.surface,
    fontSize: 16,
    fontWeight: 'bold',
  },
  transportSelector: {
    flexDirection: 'row',
    marginBottom: 16,
    gap: 8,
  },
  transportOption: {
    flex: 1,
    padding: 12,
    borderRadius: 8,
    backgroundColor: AppPalette.borderLight,
    alignItems: 'center',
    borderWidth: 1,
    borderColor: AppPalette.border,
  },
  transportOptionContent: {
    alignItems: 'center',
    gap: 8,
  },
  statusIndicator: {
    width: 12,
    height: 12,
    borderRadius: 6,
    backgroundColor: AppPalette.disabled,
  },
  transportOptionActive: {
    backgroundColor: AppPalette.primary,
    borderColor: AppPalette.primary,
  },
  transportOptionText: {
    fontSize: 12,
    fontWeight: '600',
    color: AppPalette.mutedText,
    textAlign: 'center',
  },
  transportOptionTextActive: {
    color: AppPalette.surface,
  },
  transportConfig: {
    backgroundColor: AppPalette.surface,
    padding: 16,
    borderRadius: 8,
    marginTop: 8,
    borderWidth: 1,
    borderColor: AppPalette.borderLight,
  },
  configTitle: {
    fontSize: 16,
    fontWeight: 'bold',
    marginBottom: 12,
    color: AppPalette.text,
  },
  configHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 12,
  },
  serverConnection: {
    backgroundColor: AppPalette.surface,
    padding: 12,
    borderRadius: 8,
    marginVertical: 8,
    borderWidth: 1,
    borderColor: AppPalette.borderLight,
  },
  serverHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 8,
  },
  serverTitle: {
    fontSize: 16,
    fontWeight: 'bold',
    color: AppPalette.text,
  },
  configDescription: {
    fontSize: 14,
    color: AppPalette.mutedText,
    marginBottom: 16,
    textAlign: 'center',
    fontStyle: 'italic',
  },
});
