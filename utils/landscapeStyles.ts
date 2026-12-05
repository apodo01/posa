import React from 'react';
import { StyleSheet, Dimensions } from 'react-native';

export const createLandscapeStyles = (width: number, height: number) => {
  return StyleSheet.create({
    containerLandscape: {
      flexDirection: 'row',
      justifyContent: 'space-around',
      alignItems: 'center',
      paddingHorizontal: width * 0.05,
      flexWrap: 'wrap',
      flex: 1,
    },
    buttonLandscape: {
      width: width > 600 ? '28%' : '45%',
      height: height > 400 ? '80%' : '60%',
      minHeight: 120, // ensure minimum height
      marginVertical: 8,
      marginHorizontal: 8,
      borderRadius: 16,
      justifyContent: 'center',
      alignItems: 'center',
      elevation: 4,
      shadowColor: '#000',
      shadowOffset: { width: 0, height: 2 },
      shadowOpacity: 0.25,
      shadowRadius: 3.84,
    },
    buttonTextLandscape: {
      fontSize: width > 600 ? 18 : 14,
      fontWeight: '700',
      marginTop: 6,
      color: '#fff',
      textAlign: 'center',
    },
  });
};

// Export icon size as a function of width
export const getIconLandscapeSize = (width: number) => {
  if (width > 800) return 48;
  if (width > 600) return 40;
  return 32;
};

// Default export - React component for the route
export default function LandscapeStylesScreen() {
  return null; // This component doesn't render anything, it's just for the utility functions
}
