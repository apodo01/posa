import React from 'react';
import { Alert, Text, TouchableOpacity, View } from 'react-native';
import type { PrinterDevice } from '../hooks/useThermalPrinter';

interface Props {
  devices: PrinterDevice[];
  connecting: boolean;
  onConnect: (device: PrinterDevice) => Promise<void>;
}

export default function PrinterDeviceList({ devices, connecting, onConnect }: Props) {
  if (!devices.length) return null;
  return (
    <View style={{ gap: 8, marginVertical: 12 }}>
      <Text>Select a printer</Text>
      {devices.map(device => (
        <TouchableOpacity
          key={device.inner_mac_address}
          disabled={connecting}
          style={{ padding: 12, borderWidth: 1, borderColor: '#888', borderRadius: 8 }}
          onPress={() => {
            void onConnect(device).catch(error => {
              Alert.alert('Printer connection failed', error instanceof Error ? error.message : String(error));
            });
          }}
        >
          <Text>{device.device_name || 'Bluetooth printer'}</Text>
          <Text>{device.inner_mac_address}</Text>
        </TouchableOpacity>
      ))}
    </View>
  );
}
