import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { AppPalette } from '@/constants/Colors';

// Minimal placeholder for future admin features. Only rendered after admin auth.
export default function AdminPanel() {
  return (
    <View style={styles.card}>
      <Text style={styles.title}>Admin Controls</Text>
      <Text style={styles.note}>Admin features will appear here after successful admin authentication.</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  card: { marginTop: 16, backgroundColor: AppPalette.surface, borderRadius: 8, padding: 12, borderWidth: 1, borderColor: AppPalette.borderLight },
  title: { fontSize: 16, fontWeight: '800', marginBottom: 6, color: AppPalette.text },
  note: { color: AppPalette.mutedText },
});
