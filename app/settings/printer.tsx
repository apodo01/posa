import React, { useState } from 'react';
import {
  Alert,
  ActivityIndicator,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { useThermalPrinter } from '@/hooks/useThermalPrinter';
import PrinterDeviceList from '@/components/PrinterDeviceList';
import { AppPalette } from '@/constants/Colors';

type PrinterMode = 'ble' | 'net';

export default function PrinterSettingsScreen() {
  const [isLoading, setIsLoading] = useState(false);
  const [mode, setMode] = useState<PrinterMode>('ble');
  const [printerHost, setPrinterHost] = useState('');
  const [printerPort, setPrinterPort] = useState('9100');

  // Thermal printer hook
  const {
    devices,
    connectToDevice,
    connectToNetworkPrinter,
    connectedDevice,
    isScanning,
    isConnecting,
    scanDevices,
    disconnect,
    printTicket,
  } = useThermalPrinter();

  const handleConnect = async () => {
    if (connectedDevice) {
      setIsLoading(true);
      try {
        await disconnect();
        Alert.alert('Success', 'Printer disconnected successfully');
      } catch (error) {
        Alert.alert('Error', 'Failed to disconnect printer: ' + (error instanceof Error ? error.message : String(error)));
      } finally {
        setIsLoading(false);
      }
      return;
    }

    setIsLoading(true);
    try {
      if (mode === 'net') {
        const parsedPort = Number(printerPort.trim() || '9100');
        await connectToNetworkPrinter(printerHost, parsedPort);
        Alert.alert('Success', `Connected to LAN printer ${printerHost.trim()}:${parsedPort}`);
      } else {
        await scanDevices();
      }
    } catch (error) {
      const action = mode === 'net' ? 'connect to printer' : 'scan for printers';
      Alert.alert('Error', `Failed to ${action}: ` + (error instanceof Error ? error.message : String(error)));
    } finally {
      setIsLoading(false);
    }
  };

  const handleTestPrint = async () => {
    if (!connectedDevice) {
      Alert.alert('Error', 'No printer connected');
      return;
    }

    setIsLoading(true);
    try {
      const testTicket = {
        ticketId: 'TEST-001',
        date: new Date().toLocaleDateString(),
        time: new Date().toLocaleTimeString(),
        items: [
          { number: '01', price: 10 },
          { number: '02', price: 20 },
        ],
        numbers: ['01', '02'],
        prices: ['10', '20'],
        total: '30.00',
        userName: 'Test User',
        code: '12345',
      };

      await printTicket(testTicket);
      Alert.alert('Success', 'Test ticket printed successfully!');
    } catch (error) {
      Alert.alert('Error', 'Failed to print test ticket: ' + (error instanceof Error ? error.message : String(error)));
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <ScrollView
      style={styles.container}
      contentContainerStyle={styles.content}
      keyboardShouldPersistTaps="handled"
      keyboardDismissMode="on-drag"
      showsVerticalScrollIndicator
    >
      <View style={styles.statusContainer}>
        <Text style={styles.statusText}>
          Status: {connectedDevice ? `Connected (${connectedDevice.device_name})` : 'Not Connected'}
        </Text>
      </View>

      {!connectedDevice && (
        <View style={styles.modeSelector}>
          <TouchableOpacity
            style={[styles.modeOption, mode === 'ble' && styles.modeOptionActive]}
            onPress={() => setMode('ble')}
          >
            <Text style={[styles.modeOptionText, mode === 'ble' && styles.modeOptionTextActive]}>
              Bluetooth
            </Text>
          </TouchableOpacity>
          <TouchableOpacity
            style={[styles.modeOption, mode === 'net' && styles.modeOptionActive]}
            onPress={() => setMode('net')}
          >
            <Text style={[styles.modeOptionText, mode === 'net' && styles.modeOptionTextActive]}>
              Local IP (LAN)
            </Text>
          </TouchableOpacity>
        </View>
      )}

      {!connectedDevice && mode === 'net' && (
        <View style={styles.netConfigContainer}>
          <View style={styles.fieldGroup}>
            <Text style={styles.fieldLabel}>Printer IP Address</Text>
            <TextInput
              style={styles.input}
              value={printerHost}
              onChangeText={setPrinterHost}
              placeholder="192.168.1.50"
              placeholderTextColor={AppPalette.mutedText}
              autoCapitalize="none"
              autoCorrect={false}
              keyboardType="numbers-and-punctuation"
            />
          </View>
          <View style={styles.fieldGroup}>
            <Text style={styles.fieldLabel}>Port</Text>
            <TextInput
              style={styles.input}
              value={printerPort}
              onChangeText={setPrinterPort}
              placeholder="9100"
              placeholderTextColor={AppPalette.mutedText}
              keyboardType="number-pad"
            />
          </View>
        </View>
      )}

      <View style={styles.buttonContainer}>
        <TouchableOpacity
          style={[styles.button, (isScanning || isConnecting || isLoading) && styles.disabledButton]}
          onPress={handleConnect}
          disabled={isScanning || isConnecting || isLoading}
        >
          {isLoading ? (
            <View style={styles.buttonContent}>
              <ActivityIndicator size="small" color={AppPalette.surface} />
              <Text style={styles.buttonText}>
                {connectedDevice ? 'Disconnecting...' : isScanning ? 'Scanning...' : 'Connecting...'}
              </Text>
            </View>
          ) : (
            <Text style={styles.buttonText}>
              {connectedDevice
                ? 'Disconnect Printer'
                : mode === 'net'
                  ? 'Connect Printer'
                  : 'Scan & Connect Printer'}
            </Text>
          )}
        </TouchableOpacity>

        {connectedDevice && (
          <TouchableOpacity
            style={[styles.button, styles.testButton, isLoading && styles.disabledButton]}
            onPress={handleTestPrint}
            disabled={isLoading}
          >
            <Text style={styles.buttonText}>Test Print</Text>
          </TouchableOpacity>
        )}
      </View>

      {!connectedDevice && mode === 'ble' && (
        <PrinterDeviceList devices={devices} connecting={isConnecting} onConnect={connectToDevice} />
      )}

      <View style={styles.infoContainer}>
        <Text style={styles.infoTitle}>Instructions:</Text>
        <Text style={styles.infoText}>
          {mode === 'net'
            ? (
              '1. Connect the printer and this device to the same local Wi-Fi/LAN\n' +
              '2. Enter the printer local IP address and port (usually 9100)\n' +
              '3. Tap Connect Printer\n' +
              '4. Use Test Print to verify the connection'
            )
            : (
              '1. Make sure your thermal printer is turned on and in pairing mode\n' +
              '2. Tap Scan & Connect Printer to find available devices\n' +
              '3. Select your printer from the list\n' +
              '4. Use Test Print to verify the connection\n' +
              '5. The printer will be used for ticket printing in the main app'
            )}
        </Text>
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
    maxWidth: 760,
    alignSelf: 'center',
    padding: 16,
    paddingBottom: 24,
  },
  statusContainer: {
    backgroundColor: AppPalette.primaryLight,
    padding: 16,
    borderRadius: 8,
    marginBottom: 20,
    borderWidth: 1,
    borderColor: AppPalette.primarySelected,
  },
  statusText: {
    fontSize: 16,
    fontWeight: 'bold',
    color: AppPalette.primary,
    textAlign: 'center',
  },
  modeSelector: {
    flexDirection: 'row',
    gap: 8,
    marginBottom: 16,
  },
  modeOption: {
    flex: 1,
    paddingVertical: 10,
    borderRadius: 8,
    backgroundColor: AppPalette.borderLight,
    alignItems: 'center',
    borderWidth: 1,
    borderColor: AppPalette.border,
  },
  modeOptionActive: {
    backgroundColor: AppPalette.primary,
    borderColor: AppPalette.primary,
  },
  modeOptionText: {
    fontSize: 14,
    fontWeight: '600',
    color: AppPalette.mutedText,
  },
  modeOptionTextActive: {
    color: AppPalette.surface,
  },
  netConfigContainer: {
    backgroundColor: AppPalette.surface,
    padding: 16,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: AppPalette.borderLight,
    marginBottom: 16,
    gap: 12,
  },
  fieldGroup: {
    gap: 4,
  },
  fieldLabel: {
    fontSize: 14,
    fontWeight: '600',
    color: AppPalette.text,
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
  buttonContainer: {
    gap: 12,
    marginBottom: 20,
  },
  button: {
    backgroundColor: AppPalette.primary,
    paddingVertical: 12,
    paddingHorizontal: 20,
    borderRadius: 8,
    alignItems: 'center',
    justifyContent: 'center',
    elevation: 2,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.25,
    shadowRadius: 4,
  },
  testButton: {
    backgroundColor: AppPalette.success,
  },
  disabledButton: {
    backgroundColor: AppPalette.disabled,
    elevation: 0,
    shadowOpacity: 0,
  },
  buttonContent: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
  },
  buttonText: {
    color: AppPalette.surface,
    fontSize: 16,
    fontWeight: '600',
  },
  infoContainer: {
    backgroundColor: AppPalette.surface,
    padding: 16,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: AppPalette.borderLight,
  },
  infoTitle: {
    fontSize: 16,
    fontWeight: 'bold',
    marginBottom: 8,
    color: AppPalette.text,
  },
  infoText: {
    fontSize: 14,
    lineHeight: 20,
    color: AppPalette.mutedText,
  },
});
