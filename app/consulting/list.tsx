import React from 'react';
import { StyleSheet, View } from 'react-native';
import PriceDistribution from '@/components/PriceDistribution';
import { AppPalette } from '@/constants/Colors';

export default function ListScreen() {
  const date = new Date();

  return (
    <View style={styles.container}>
      <PriceDistribution date={date} />
    </View>
  );
  
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: AppPalette.background,
  },
});// Test modification Thu Jul 31 04:40:11 PM +01 2025
