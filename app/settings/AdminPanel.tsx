import React, { useState } from 'react';
import { View, Text, Button, ActivityIndicator, Alert } from 'react-native';
import { CloudSync } from '@/services/cloudSync';
import { ticketRepository } from '@/data/ticketRepository';
import { AppPalette } from '@/constants/Colors';

export default function AdminPanel() {
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const fetchMissingTickets = async () => {
    setLoading(true);
    setError(null);

    try {
      // Fetch tickets for current user from Supabase
      const cloudTickets = await CloudSync.getAllTicketsFromCloud();

      // Add missing tickets to local storage
      const addedCount = await ticketRepository.addTicketsIfNotExist(cloudTickets);

      Alert.alert('Success', `Added ${addedCount} missing tickets from cloud.`);
    } catch (err) {
      const errorMessage = err instanceof Error ? err.message : 'Unknown error';
      setError(errorMessage);
      Alert.alert('Error', errorMessage);
    } finally {
      setLoading(false);
    }
  };

  return (
    <View style={{ flex: 1, padding: 16, backgroundColor: AppPalette.background }}>
      <Text style={{ marginBottom: 16 }}>
        Fetch missing tickets from Supabase for the current user.
      </Text>
      {loading ? (
        <ActivityIndicator size="large" />
      ) : (
        <Button title="Fetch Missing Tickets" onPress={fetchMissingTickets} />
      )}
      {error && (
        <Text style={{ color: AppPalette.danger, marginTop: 16 }}>
          Error: {error}
        </Text>
      )}
    </View>
  );
}
