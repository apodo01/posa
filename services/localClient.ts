// src/services/localClient.ts
import { useEffect, useState } from 'react';
import { Platform } from 'react-native';

export function useLocalClient(serverIp: string) {
  const [isConnected, setIsConnected] = useState(false);

  // Register device with main tablet
  const registerDevice = async (deviceInfo: {
    id: string;
    name: string;
    type: 'display' | 'printer';
  }) => {
    try {
      const response = await fetch(`http://${serverIp}:8080/register`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(deviceInfo)
      });

      if (!response.ok) throw new Error('Registration failed');
      setIsConnected(true);
    } catch (error) {
      console.error('Registration error:', error);
      setIsConnected(false);
    }
  };

  // Start listening for data
  const startListening = (onDataReceived: (data: any) => void) => {
    // This would be implemented using your HTTP server on Tablet B
    // Similar to useLocalServer but simpler endpoint:
    // POST /receive - handles incoming data
  };

  return { registerDevice, startListening, isConnected };
}