import React, { useState } from 'react';
import { Alert, ActivityIndicator, ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { useThermalPrinter } from '@/hooks/useThermalPrinter';
import PrinterDeviceList from '@/components/PrinterDeviceList';
import { AppPalette } from '@/constants/Colors';

export default function PrinterSettingsScreen() {
  const [isLoading, setIsLoading] = useState(false);

  // Thermal printer hook
  const {
    devices,
    connectToDevice,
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
    } else {
      setIsLoading(true);
      try {
        await scanDevices();
      } catch (error) {
        Alert.alert('Error', 'Failed to scan for printers: ' + (error instanceof Error ? error.message : String(error)));
      } finally {
        setIsLoading(false);
      }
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
              {connectedDevice ? 'Disconnect Printer' : 'Scan & Connect Printer'}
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

      {!connectedDevice && <PrinterDeviceList devices={devices} connecting={isConnecting} onConnect={connectToDevice} />}

      <View style={styles.infoContainer}>
        <Text style={styles.infoTitle}>Instructions:</Text>
        <Text style={styles.infoText}>
          1. Make sure your thermal printer is turned on and in pairing mode{'\n'}
          2. Tap Scan & Connect Printer to find available devices{'\n'}
          3. Select your printer from the list{'\n'}
          4. Use Test Print to verify the connection{'\n'}
          5. The printer will be used for ticket printing in the main app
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
