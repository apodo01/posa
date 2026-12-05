import MonthlyAgenda from '@/components/MonthlyAgenda';
import React from 'react';
import { StyleSheet } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { AppPalette } from '@/constants/Colors';

export default function Ra9mRabee7Screen() {

  return (
    <SafeAreaView style={styles.container} edges={['left', 'right', 'bottom']}>
      <MonthlyAgenda 
        onNumberAdded={(date, number) => {
          console.log('Number added:', date, number);
          // Trigger a refresh of the current date's payout calculation
          // This will cause the PriceDistribution component to reload the winning number
          // and recalculate payouts
        }}
      />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: AppPalette.background,
  },
});
