import DateTimePicker from '@react-native-community/datetimepicker';
import React, { useEffect, useState } from 'react';
import { ActivityIndicator, Alert, ScrollView, StyleSheet, Switch, Text, TouchableOpacity, View } from 'react-native';
import { setReceiverFullscreen, useReceiverFullscreen } from '@/services/receiverDisplaySettings';
import { authStore } from '../../services/auth/store';
import { useTickets } from '../../hooks/useTickets';
import { useThermalPrinter } from '../../hooks/useThermalPrinter';
import PrinterDeviceList from '../../components/PrinterDeviceList';
import { AppPalette } from '@/constants/Colors';

export default function OtherSettingsScreen() {
  const [fetchLoading, setFetchLoading] = useState(false);
  const [showDatePicker, setShowDatePicker] = useState(false);
  const [selectedDate, setSelectedDate] = useState(new Date());
  const isAdmin = authStore.getSession().role === 'admin';
  const receiverFullscreen = useReceiverFullscreen();
  const { fetchTicketsByCode } = useTickets();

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

  useEffect(() => {
    const id = setInterval(() => {
      void authStore.tick();
    }, 1000);
    return () => clearInterval(id);
  }, []);

  const handleFetchTickets = async () => {
    try {
      setFetchLoading(true);
      // Get current user's code from session
      const session = authStore.getSession();
      const userCode = session.code;

      if (!userCode) {
        Alert.alert('Error', 'No user code found in session');
        return;
      }

      console.log(`Fetching tickets for code ${userCode} on ${selectedDate.toLocaleDateString()}`);
      const result = await fetchTicketsByCode(userCode, selectedDate);

      Alert.alert(
        'Success',
        `Fetched ${result.fetched} tickets from Supabase\nStored ${result.stored} tickets locally`
      );
    } catch (error) {
      console.error('Error fetching tickets:', error);
      const message = error instanceof Error ? error.message : 'Unknown error';
      Alert.alert('Error', `Failed to fetch tickets: ${message}`);
    } finally {
      setFetchLoading(false);
    }
  };

  const handlePrinterAction = async () => {
    try {
      if (connectedDevice) await disconnect();
      else await scanDevices();
    } catch (error) {
      Alert.alert('Printer error', error instanceof Error ? error.message : String(error));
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
      <View style={styles.receiverSetting}>
        <View style={styles.receiverSettingText}>
          <Text style={styles.receiverSettingTitle}>Receiver full screen</Text>
          <Text style={styles.subtitle}>Hide navigation and the status bar on this device when Receiver is open.</Text>
        </View>
        <Switch
          accessibilityLabel="Receiver full screen"
          value={receiverFullscreen}
          onValueChange={value => {
            void setReceiverFullscreen(value).catch(() => Alert.alert('Settings', 'Could not save this preference.'));
          }}
        />
      </View>
      <View style={styles.buttonContainer}>
        <Text style={styles.fetchDescription}>
          Fetch {isAdmin ? 'tickets' : 'your tickets'} for a selected date.
        </Text>
        <TouchableOpacity
          style={styles.dateButton}
          onPress={() => setShowDatePicker(true)}
          disabled={fetchLoading}
        >
          <Text style={styles.dateButtonText}>{selectedDate.toLocaleDateString()}</Text>
        </TouchableOpacity>
        {showDatePicker && (
          <DateTimePicker
            value={selectedDate}
            mode="date"
            display="calendar"
            onValueChange={(_event, date) => {
              setShowDatePicker(false);
              setSelectedDate(date);
            }}
            onDismiss={() => setShowDatePicker(false)}
          />
        )}
        <TouchableOpacity
          style={[styles.fetchButton, fetchLoading && styles.disabledButton]}
          onPress={handleFetchTickets}
          disabled={fetchLoading}
        >
          {fetchLoading ? (
            <View style={styles.buttonContent}>
              <ActivityIndicator size="small" color={AppPalette.surface} />
              <Text style={styles.buttonText}>Fetching...</Text>
            </View>
          ) : (
            <Text style={styles.buttonText}>FETCH TICKETS</Text>
          )}
        </TouchableOpacity>
      </View>

      {isAdmin ? (
        <View>
          {/* Thermal Printer Section */}
          <View style={styles.printerContainer}>
            <View style={styles.printerStatusContainer}>
              <Text style={styles.printerStatusText}>
                Printer: {connectedDevice ? `Connected (${connectedDevice.device_name})` : 'Not Connected'}
              </Text>
              {connectedDevice && (
                <TouchableOpacity
                  style={styles.testPrintButton}
                  onPress={() => {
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
                    printTicket(testTicket).then(() => {
                      Alert.alert('Success', 'Test ticket printed!');
                    }).catch((error) => {
                      Alert.alert('Error', 'Failed to print test ticket: ' + error.message);
                    });
                  }}
                >
                  <Text style={styles.testPrintButtonText}>Test Print</Text>
                </TouchableOpacity>
              )}
            </View>
            <TouchableOpacity
              style={styles.printerButton}
              onPress={() => { void handlePrinterAction(); }}
              disabled={isScanning || isConnecting}
            >
              <Text style={styles.printerButtonText}>
                {isScanning ? 'Scanning...' : isConnecting ? 'Connecting...' : connectedDevice ? 'Disconnect' : 'Connect Printer'}
              </Text>
            </TouchableOpacity>
            {!connectedDevice && <PrinterDeviceList devices={devices} connecting={isConnecting} onConnect={connectToDevice} />}
          </View>
        </View>
      ) : (
        <Text style={styles.subtitle}>Printer settings require admin access.</Text>
      )}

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
    padding: 12,
    paddingTop: 8,
    paddingBottom: 24,
  },
  subtitle: { fontSize: 14, color: AppPalette.mutedText },
  receiverSetting: {
    flexDirection: 'row', alignItems: 'center', gap: 12, padding: 16, marginBottom: 16,
    borderRadius: 8, backgroundColor: AppPalette.surface,
  },
  receiverSettingText: { flex: 1, gap: 4 },
  receiverSettingTitle: { fontSize: 16, fontWeight: '700', color: AppPalette.text },
  buttonContainer: {
    marginTop: 4,
    paddingHorizontal: 16,
  },
  fetchDescription: {
    fontSize: 14,
    color: AppPalette.mutedText,
    marginBottom: 10,
  },
  dateButton: {
    borderWidth: 1,
    borderColor: AppPalette.border,
    borderRadius: 8,
    backgroundColor: AppPalette.surface,
    paddingVertical: 10,
    paddingHorizontal: 12,
    marginBottom: 10,
  },
  dateButtonText: {
    color: AppPalette.text,
    fontSize: 16,
  },
  fetchButton: {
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
  printerContainer: {
    marginTop: 30,
    paddingHorizontal: 16,
    paddingVertical: 12,
    backgroundColor: AppPalette.primaryLight,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: AppPalette.primarySelected,
    flexDirection: 'column',
    alignItems: 'stretch',
  },
  printerStatusContainer: {
    flex: 1,
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    alignItems: 'center',
  },
  printerStatusText: {
    fontSize: 14,
    fontWeight: 'bold',
    color: AppPalette.primary,
    flex: 1,
  },
  testPrintButton: {
    paddingVertical: 4,
    paddingHorizontal: 8,
    borderRadius: 4,
    backgroundColor: AppPalette.success,
    borderWidth: 1,
    borderColor: AppPalette.success,
    marginLeft: 8,
  },
  testPrintButtonText: {
    fontSize: 12,
    fontWeight: 'bold',
    color: AppPalette.surface,
    textAlign: 'center',
  },
  printerButton: {
    paddingVertical: 6,
    paddingHorizontal: 12,
    borderRadius: 6,
    backgroundColor: AppPalette.primary,
    borderWidth: 1,
    borderColor: AppPalette.primaryDark,
    marginTop: 10,
  },
  printerButtonText: {
    fontSize: 14,
    fontWeight: 'bold',
    color: AppPalette.surface,
    textAlign: 'center',
  },
});
