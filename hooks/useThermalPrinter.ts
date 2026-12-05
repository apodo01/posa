import { useState } from 'react';

const RNPrinter = require('@poriyaalar/react-native-thermal-receipt-printer').default;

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
      const deviceList = await RNPrinter.getDeviceList();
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
      await RNPrinter.connectPrinter(device.inner_mac_address, device.device_name);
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
      await RNPrinter.closeConn();
      setConnectedDevice(null);
    } catch (error) {
      console.error('Error disconnecting:', error);
      throw error;
    }
  };

  const printTicket = async (ticket: any) => {
    if (!connectedDevice) {
      throw new Error('No printer connected');
    }

    try {
      // Print header
      await RNPrinter.printText('<CB>=== TICKET ===</CB>\n');
      await RNPrinter.printText(`Ticket ID: ${ticket.ticketId}\n`);
      await RNPrinter.printText(`Date: ${ticket.date} ${ticket.time}\n`);
      await RNPrinter.printText('------------------------\n');

      // Print items - use for...of to properly await async operations
      if (ticket.items && ticket.items.length > 0) {
        for (const item of ticket.items) {
          if (item.number && item.price > 0) {
            await RNPrinter.printText(`${item.number.padEnd(10)} ${item.price.toFixed(2)} DH\n`);
          }
        }
      } else if (ticket.numbers && ticket.prices) {
        // Handle legacy format (numbers/prices arrays)
        for (let i = 0; i < ticket.numbers.length; i++) {
          const number = ticket.numbers[i];
          const price = parseFloat(ticket.prices[i] || '0');
          if (number && price > 0) {
            await RNPrinter.printText(`${number.padEnd(10)} ${price.toFixed(2)} DH\n`);
          }
        }
      }

      await RNPrinter.printText('------------------------\n');
      await RNPrinter.printText(`<CB><B>Total: ${ticket.total} DH</B></CB>\n`);

      if (ticket.userName) {
        await RNPrinter.printText(`User: ${ticket.userName}\n`);
      }
      if (ticket.code) {
        await RNPrinter.printText(`Code: ${ticket.code}\n`);
        // Print QR code for the ticket code (if method exists)
        try {
          if (typeof RNPrinter.printQRCode === 'function') {
            await RNPrinter.printQRCode(ticket.code);
          } else {
            // Fallback: Print QR code reference as text
            await RNPrinter.printText(`QR Code: ${ticket.code}\n`);
          }
        } catch (qrError) {
          console.warn('[ThermalPrinter] QR code printing not available:', qrError);
          await RNPrinter.printText(`QR Code: ${ticket.code}\n`);
        }
      }

      await RNPrinter.printText('\n\n');
      
      // Attempt to cut paper (if method exists)
      try {
        if (typeof RNPrinter.cutPaper === 'function') {
          await RNPrinter.cutPaper();
        }
      } catch (cutError) {
        // Not critical if paper cut is not supported
        console.warn('[ThermalPrinter] Paper cut not available:', cutError);
      }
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
