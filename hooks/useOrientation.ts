import { useState, useEffect } from 'react';
import { Dimensions } from 'react-native';
import * as ScreenOrientation from 'expo-screen-orientation';

type OrientationType = 'portrait' | 'landscape';

export function useOrientation() {
  const [orientation, setOrientation] = useState<OrientationType>(
    getOrientation()
  );

  function getOrientation(): OrientationType {
    const { width, height } = Dimensions.get('window');
    return width < height ? 'portrait' : 'landscape';
  }

  useEffect(() => {
    // Function to update orientation state
    function updateOrientation() {
      const currentOrientation = getOrientation();
      setOrientation(currentOrientation);
    }

    // Set up event listener for dimension changes
    const subscription = Dimensions.addEventListener('change', updateOrientation);

    // Also listen to ScreenOrientation changes for more reliability
    ScreenOrientation.addOrientationChangeListener(() => {
      updateOrientation();
    });

    // Initial check
    updateOrientation();

    // Clean up
    return () => {
      subscription.remove();
      ScreenOrientation.removeOrientationChangeListeners();
    };
  }, []);

  return orientation;
}