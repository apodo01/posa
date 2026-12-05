import React, { useState, useEffect } from 'react';
import { StyleSheet, View } from 'react-native';
import { ThemedText } from '../ThemedText';
import { AppPalette } from '@/constants/Colors';

/**
 * DateTimeHeader component displays the current date and time
 * and updates automatically every second.
 * Date and time are displayed on a single line.
 */
export function DateTimeHeader({ compact = false }: { compact?: boolean }) {
  // State to store the current date and time
  const [currentDateTime, setCurrentDateTime] = useState(new Date());

  // Effect to update the time every second
  useEffect(() => {
    // Set up an interval to update the time every second
    const intervalId = setInterval(() => {
      setCurrentDateTime(new Date());
    }, 1000);

    // Clean up the interval when the component unmounts
    return () => clearInterval(intervalId);
  }, []);

  // Format the date and time as strings
  const formattedDate = currentDateTime.toLocaleDateString(undefined, {
    weekday: 'long',
    year: 'numeric',
    month: 'long',
    day: 'numeric',
  });
  
  const formattedTime = currentDateTime.toLocaleTimeString();

  // Combine date and time with a space in between
  const dateTimeString = `${formattedDate} ${formattedTime}`;

  return (
    <View style={[styles.container, compact && styles.compactContainer]}>
      <ThemedText 
        style={[styles.dateTimeText, compact && styles.compactDateTimeText]}
        numberOfLines={1}
        ellipsizeMode="tail"
      >
        {dateTimeString}
      </ThemedText>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    alignItems: 'center',
    paddingVertical: 8, // Reduced from 10 to save space
    paddingHorizontal: 4, // Added horizontal padding
    marginTop: 12, // Added margin to move date-time line down from top edge
    borderBottomWidth: 1,
    borderBottomColor: AppPalette.borderLight,
    backgroundColor: 'transparent',
    width: '100%', // Ensure full width
  },
  compactContainer: {
    paddingVertical: 2,
    marginTop: 0,
  },
  dateTimeText: {
    fontSize: 16, // Reduced from 18 to save space
    fontWeight: 'bold',
    textAlign: 'center', // Ensure text is centered
  },
  compactDateTimeText: {
    fontSize: 14,
  },
});