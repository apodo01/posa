import { useState } from 'react';
import { NativeModules, PermissionsAndroid, Platform } from 'react-native';
import type { Ticket } from '../models/Ticket';
import { createTicketQrPayload } from '../services/qrService';

type BlePrinter = typeof import('@poriyaalar/react-native-thermal-receipt-printer').BLEPrinter;

function getBlePrinter(): BlePrinter {
  if (Platform.OS === 'web' || !NativeModules.RNBLEPrinter) {
    throw new Error('Bluetooth printing is unavailable in this app build. Use a native build with the printer module installed.');
  }
  return require('@poriyaalar/react-native-thermal-receipt-printer').BLEPrinter as BlePrinter;
}

async function requestPrinterPermissions(): Promise<void> {
  if (Platform.OS !== 'android') return;
  const permissions = Number(Platform.Version) >= 31
    ? [PermissionsAndroid.PERMISSIONS.BLUETOOTH_SCAN, PermissionsAndroid.PERMISSIONS.BLUETOOTH_CONNECT]
    : [PermissionsAndroid.PERMISSIONS.ACCESS_FINE_LOCATION];
  const results = await PermissionsAndroid.requestMultiple(permissions);
  if (permissions.some(permission => results[permission] !== PermissionsAndroid.RESULTS.GRANTED)) {
    throw new Error('Bluetooth printer permission was denied.');
  }
}

function printTextAsync(printer: BlePrinter, text: string): Promise<void> {
  return new Promise((resolve, reject) => {
    printer.printText(text, { keepConnection: true }, () => resolve(), reject);
  });
}

export interface PrinterDevice {
  device_name: string;
  inner_mac_address: string;
}

export const useThermalPrinter = () => {
  const [devices, setDevices] = useState<PrinterDevice[]>([]);
  const [connectedDevice, setConnectedDevice] = useState<PrinterDevice | null>(null);
  const [isScanning, setIsScanning] = useState(false);
  const [isConnecting, setIsConnecting] = useState(false);

  const scanDevices = async () => {
    setIsScanning(true);
    try {
      const printer = getBlePrinter();
      await requestPrinterPermissions();
      await printer.init();
      const deviceList = await printer.getDeviceList();
      setDevices(deviceList);
      // Don't auto-connect, let user choose which device
    } catch (error) {
      console.error('Error scanning devices:', error);
      throw error;
    } finally {
      setIsScanning(false);
    }
  };

  const connectToDevice = async (device: PrinterDevice) => {
    setIsConnecting(true);
    try {
      const printer = getBlePrinter();
      await requestPrinterPermissions();
      await printer.connectPrinter(device.inner_mac_address);
      setConnectedDevice(device);
    } catch (error) {
      console.error('Error connecting to device:', error);
      throw error;
    } finally {
      setIsConnecting(false);
    }
  };

  const disconnect = async () => {
    try {
      await getBlePrinter().closeConn();
      setConnectedDevice(null);
    } catch (error) {
      console.error('Error disconnecting:', error);
      throw error;
    }
  };

  const printTicket = async (ticket: Ticket) => {
    if (!connectedDevice) {
      throw new Error('No printer connected');
    }

    try {
      const printer = getBlePrinter();
      // Print header
      await printTextAsync(printer, '<CB>=== TICKET ===</CB>\n');
      await printTextAsync(printer, `Ticket ID: ${ticket.ticketId}\n`);
      await printTextAsync(printer, `Date: ${ticket.date}${ticket.dateTo ? ` → ${ticket.dateTo}` : ''} ${ticket.time}\n`);
      await printTextAsync(printer, '------------------------\n');

      // Print items - use for...of to properly await async operations
      if (ticket.items && ticket.items.length > 0) {
        for (const item of ticket.items) {
          if (item.number && item.price > 0) {
            await printTextAsync(printer, `${item.number.padEnd(10)} ${item.price.toFixed(2)} DH\n`);
          }
        }
      } else if (ticket.numbers && ticket.prices) {
        // Handle legacy format (numbers/prices arrays)
        for (let i = 0; i < ticket.numbers.length; i++) {
          const number = ticket.numbers[i];
          const price = parseFloat(ticket.prices[i] || '0');
          if (number && price > 0) {
            await printTextAsync(printer, `${number.padEnd(10)} ${price.toFixed(2)} DH\n`);
          }
        }
      }

      await printTextAsync(printer, '------------------------\n');
      await printTextAsync(printer, `<CB><B>Total: ${ticket.total} DH</B></CB>\n`);

      if (ticket.userName) {
        await printTextAsync(printer, `User: ${ticket.userName}\n`);
      }
      if (ticket.code) {
        await printTextAsync(printer, `Code: ${ticket.code}\n`);
      }

      const qrPayload = createTicketQrPayload(ticket);
      await printTextAsync(printer, `QR data: ${qrPayload}\n\n`);
    } catch (error) {
      console.error('Error printing ticket:', error);
      throw error;
    }
  };

  return {
    devices,
    connectedDevice,
    isScanning,
    isConnecting,
    scanDevices,
    connectToDevice,
    disconnect,
    printTicket,
  };
};
