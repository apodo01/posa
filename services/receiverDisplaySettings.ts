import AsyncStorage from '@react-native-async-storage/async-storage';
import { useSyncExternalStore } from 'react';

const key = 'receiver:fullscreen';
let enabled = false;
let changed = false;
const listeners = new Set<() => void>();

function notify() {
  listeners.forEach(listener => listener());
}

void AsyncStorage.getItem(key).then(value => {
  if (!changed && value === 'true') {
    enabled = true;
    notify();
  }
}).catch(error => console.warn('Could not load Receiver display settings', error));

export function useReceiverFullscreen() {
  return useSyncExternalStore(listener => {
    listeners.add(listener);
    return () => { listeners.delete(listener); };
  }, () => enabled, () => false);
}

export async function setReceiverFullscreen(value: boolean) {
  changed = true;
  enabled = value;
  notify();
  await AsyncStorage.setItem(key, String(value));
}
