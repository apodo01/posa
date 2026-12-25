import React, { useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  NativeModules,
  PermissionsAndroid,
  Platform,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import PeripheralList from '../../components/PeripheralList';
import { AppPalette } from '@/constants/Colors';

interface Peripheral {
  name?: string;
  localName?: string;
  rssi: number;
  id: string;
}

type BlePrinterModule = typeof import('@poriyaalar/react-native-thermal-receipt-printer').BLEPrinter;

function getBlePrinter(): BlePrinterModule {
  if (Platform.OS === 'web' || !NativeModules.RNBLEPrinter) {
    throw new Error('Bluetooth printing is unavailable in this app build. Use a native build with the printer module installed.');
  }
  return require('@poriyaalar/react-native-thermal-receipt-printer').BLEPrinter as BlePrinterModule;
}

async function requestBlePermissions(): Promise<void> {
  if (Platform.OS !== 'android') return;
  const permissions = Number(Platform.Version) >= 31
    ? [PermissionsAndroid.PERMISSIONS.BLUETOOTH_SCAN, PermissionsAndroid.PERMISSIONS.BLUETOOTH_CONNECT]
    : [PermissionsAndroid.PERMISSIONS.ACCESS_FINE_LOCATION];
  const results = await PermissionsAndroid.requestMultiple(permissions);
  if (permissions.some(permission => results[permission] !== PermissionsAndroid.RESULTS.GRANTED)) {
    throw new Error('Bluetooth permission was denied.');
  }
}

export default function BleScreen() {
  const [devices, setDevices] = useState<Peripheral[]>([]);
  const [connectedDevice, setConnectedDevice] = useState<Peripheral | null>(null);
  const [isScanning, setIsScanning] = useState(false);
  const [isConnecting, setIsConnecting] = useState(false);

  const startScan = async () => {
    setIsScanning(true);
    try {
      const printer = getBlePrinter();
      await requestBlePermissions();
      await printer.init();
      const list = await printer.getDeviceList();
      const discovered: Peripheral[] = Array.isArray(list)
        ? list.map((d: any) => ({
            id: d.inner_mac_address || d.address || String(Math.random()),
            name: d.device_name || 'Bluetooth Device',
            localName: d.device_name,
            rssi: -50,
          }))
        : [];

      setDevices(discovered);
      if (discovered.length === 0) {
        Alert.alert('Scan Complete', 'No nearby Bluetooth devices found. Ensure Bluetooth and Location permissions are granted.');
      }
    } catch (err) {
      console.warn('[BLE] Scan failed:', err);
      Alert.alert('Scan Failed', err instanceof Error ? err.message : 'Failed to scan for Bluetooth devices');
    } finally {
      setIsScanning(false);
    }
  };

  const handleConnect = async (device: Peripheral) => {
    setIsConnecting(true);
    try {
      const printer = getBlePrinter();
      await requestBlePermissions();
      await printer.connectPrinter(device.id);
      setConnectedDevice(device);
      Alert.alert('Connected', `Successfully connected to ${device.name || device.id}`);
    } catch (err) {
      console.error('[BLE] Connect error:', err);
      Alert.alert('Connection Error', err instanceof Error ? err.message : 'Could not connect to device');
    } finally {
      setIsConnecting(false);
    }
  };

  const handleDisconnect = async () => {
    try {
      const printer = getBlePrinter();
      if (typeof printer.closeConn === 'function') {
        await printer.closeConn();
      }
    } catch (e) {
      console.warn('[BLE] Disconnect notice:', e);
    }
    setConnectedDevice(null);
    Alert.alert('Disconnected', 'Device disconnected.');
  };

  return (
    <SafeAreaView style={styles.container} edges={['left', 'right', 'bottom']}>
      <View style={styles.content}>
        <View style={styles.header}>
          <Text style={styles.subtitle}>Scan and connect to Bluetooth peripherals and POS printers</Text>
        </View>

        {connectedDevice && (
          <View style={styles.connectedBanner}>
            <View style={{ flex: 1 }}>
              <Text style={styles.connectedTitle}>Connected Device</Text>
              <Text style={styles.connectedName}>{connectedDevice.name || connectedDevice.id}</Text>
            </View>
            <TouchableOpacity style={styles.disconnectBtn} onPress={handleDisconnect}>
              <Text style={styles.disconnectText}>Disconnect</Text>
            </TouchableOpacity>
          </View>
        )}

        <View style={styles.actionRow}>
          <TouchableOpacity
            style={[styles.scanButton, isScanning && styles.scanButtonDisabled]}
            onPress={startScan}
            disabled={isScanning || isConnecting}
          >
            {isScanning ? (
              <ActivityIndicator color={AppPalette.surface} size="small" />
            ) : (
              <Text style={styles.scanButtonText}>Scan for Devices</Text>
            )}
          </TouchableOpacity>
        </View>

        {isConnecting && (
          <View style={styles.loadingRow}>
            <ActivityIndicator color={AppPalette.primary} size="small" />
            <Text style={styles.loadingText}>Connecting to device...</Text>
          </View>
        )}

        <View style={styles.listContainer}>
          {devices.length === 0 && !isScanning ? (
            <View style={styles.emptyContainer}>
              <Text style={styles.emptyText}>No devices discovered yet.</Text>
              <Text style={styles.emptyHint}>Tap Scan for Devices to begin discovery.</Text>
            </View>
          ) : (
            <PeripheralList peripherals={devices} onConnect={handleConnect} />
          )}
        </View>
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: AppPalette.background,
  },
  content: {
    flex: 1,
    width: '100%',
    maxWidth: 900,
    alignSelf: 'center',
    padding: 16,
  },
  header: {
    marginBottom: 16,
  },
  subtitle: {
    fontSize: 14,
    color: AppPalette.mutedText,
    marginTop: 4,
  },
  connectedBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: AppPalette.successLight,
    borderColor: AppPalette.successLight,
    borderWidth: 1,
    borderRadius: 8,
    padding: 12,
    marginBottom: 16,
  },
  connectedTitle: {
    fontSize: 12,
    color: AppPalette.success,
    fontWeight: '600',
  },
  connectedName: {
    fontSize: 16,
    color: AppPalette.success,
    fontWeight: 'bold',
  },
  disconnectBtn: {
    backgroundColor: AppPalette.danger,
    paddingVertical: 6,
    paddingHorizontal: 12,
    borderRadius: 6,
  },
  disconnectText: {
    color: AppPalette.surface,
    fontWeight: '600',
    fontSize: 13,
  },
  actionRow: {
    marginBottom: 16,
  },
  scanButton: {
    backgroundColor: AppPalette.primary,
    paddingVertical: 12,
    borderRadius: 8,
    alignItems: 'center',
    justifyContent: 'center',
  },
  scanButtonDisabled: {
    backgroundColor: AppPalette.disabled,
  },
  scanButtonText: {
    color: AppPalette.surface,
    fontWeight: '700',
    fontSize: 16,
  },
  loadingRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    marginBottom: 12,
  },
  loadingText: {
    color: AppPalette.primary,
    fontWeight: '500',
  },
  listContainer: {
    flex: 1,
  },
  emptyContainer: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingTop: 40,
  },
  emptyText: {
    fontSize: 16,
    color: AppPalette.mutedText,
    fontWeight: '500',
  },
  emptyHint: {
    fontSize: 13,
    color: AppPalette.mutedText,
    marginTop: 4,
  },
});
