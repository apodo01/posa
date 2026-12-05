import NumericAuthInput from '@/components/Auth/NumericAuthInput';
import { authStore } from '@/services/auth/store';
import { useRouter } from 'expo-router';
import React, { useCallback, useEffect, useState } from 'react';
import { ScrollView, StyleSheet, Text, TouchableOpacity } from 'react-native';
import { AppPalette } from '@/constants/Colors';

export default function LockScreen() {
  const router = useRouter();
  const [phase, setPhase] = useState<'code'|'pin'|'setupAdminPin'|'confirmAdminPin'>('code');
  const [code, setCode] = useState('');
  const [length, setLength] = useState(3);
  const [, setTick] = useState(0);
  const [firstAdminPin, setFirstAdminPin] = useState('');
  const [message, setMessage] = useState<string | null>(null);
  const [resettingAdminPin, setResettingAdminPin] = useState(false);

  useEffect(() => {
    const id = setInterval(() => {
      authStore.tick();
      setTick(t => t + 1);
    }, 1000);
    return () => clearInterval(id);
  }, []);

  const session = authStore.getSession();

  useEffect(() => {
    if (session.role && !session.locked) {
      // Cloud sync is best-effort; local authentication must not block app access.
      void authStore.startSync().then(async () => {
        const { ticketRepository } = await import('@/data/ticketRepository');
        await ticketRepository.syncWithCloud();
      }).catch(error => {
        console.error('[Auth] Failed to sync queued tickets after login:', error);
      });
      router.replace('/(tabs)');
    }
  }, [session.role, session.locked, router]);

  const submitCode = useCallback(async (v: string) => {
    if (!/^\d{3}$/.test(v)) return false;
    setCode(v);
    setMessage(null);
    if (v === '001') {
      try {
        if (!(await authStore.isAdminPinConfigured())) {
          setLength(8);
          setPhase('setupAdminPin');
          setMessage('Set an 8-digit admin PIN for offline access.');
          return true;
        }
      } catch (error) {
        console.error('[Auth] Failed to check admin PIN setup:', error);
        setMessage('Could not access secure storage. Please try again.');
        return false;
      }
      setLength(8);
    } else {
      setLength(4);
    }
    setPhase('pin');
    return true;
  }, []);

  const submitPin = useCallback(async (pin: string) => {
    try {
      const result = await authStore.authenticateDetailed(code, pin);
      setMessage(result.success ? null : result.error || 'Authentication failed.');
      if (result.success) setTick(t => t + 1);
      return result.success;
    } catch (error) {
      console.error('[Auth] PIN sign-in failed:', error);
      setMessage('Sign-in failed while accessing secure storage. Please restart the app or reset the admin PIN.');
      return false;
    }
  }, [code]);

  const submitAdminPin = useCallback((pin: string) => {
    setFirstAdminPin(pin);
    setMessage(null);
    setPhase('confirmAdminPin');
    return true;
  }, []);

  const beginAdminPinReset = useCallback(() => {
    setFirstAdminPin('');
    setResettingAdminPin(true);
    setMessage('Set a new PIN, then verify device ownership to save it.');
    setPhase('setupAdminPin');
  }, []);

  const cancelAdminPinReset = useCallback(() => {
    const wasResetting = resettingAdminPin;
    setResettingAdminPin(false);
    setMessage(null);
    setPhase(wasResetting ? 'pin' : 'code');
  }, [resettingAdminPin]);

  const confirmAdminPin = useCallback(async (pin: string) => {
    if (pin !== firstAdminPin) {
      setMessage('PINs do not match. Try confirming again.');
      return false;
    }
    try {
      if (resettingAdminPin) {
        const reset = await authStore.resetAdminPin(pin);
        if (!reset.success) {
          setMessage(reset.error || 'Could not reset the admin PIN.');
          return false;
        }
      } else {
        await authStore.setAdminPin(pin);
      }
      const result = await authStore.authenticateDetailed('001', pin);
      if (result.success) {
        setTick(t => t + 1);
        return true;
      }
      setMessage(result.error || 'Admin PIN was saved, but sign-in failed. Please try again.');
      return false;
    } catch (error) {
      console.error('[Auth] Failed to configure admin PIN:', error);
      if (error instanceof Error && error.message === 'Admin PIN is already configured on this device') {
        setResettingAdminPin(false);
        setPhase('pin');
        setMessage('An admin PIN is already saved on this device. Enter the saved PIN or reset it with device authentication.');
        return false;
      }
      setMessage('Could not securely save the admin PIN. Please try again.');
      return false;
    }
  }, [firstAdminPin, resettingAdminPin]);

  return (
    <ScrollView style={styles.screen} contentContainerStyle={styles.wrap}>
      <Text style={styles.title}>{phase === 'code' ? 'Enter Access Code' : 'Admin Access'}</Text>
      {phase === 'code' ? (
        <NumericAuthInput label="Code" length={3} onSubmit={submitCode} mask={false} />
      ) : phase === 'setupAdminPin' ? (
        <NumericAuthInput label="Set 8-digit admin PIN" length={8} onSubmit={submitAdminPin} />
      ) : phase === 'confirmAdminPin' ? (
        <NumericAuthInput label="Confirm admin PIN" length={8} onSubmit={confirmAdminPin} />
      ) : (
        <>
          <Text style={styles.subtitle}>Enter {code === '001' ? '8-digit admin PIN' : 'PIN'}</Text>
          <NumericAuthInput label="PIN" length={length} onSubmit={submitPin} />
        </>
      )}
      {phase === 'pin' && code === '001' && (
        <TouchableOpacity onPress={beginAdminPinReset} style={styles.resetButton}>
          <Text style={styles.resetText}>Reset admin PIN with device authentication</Text>
        </TouchableOpacity>
      )}
      {(resettingAdminPin || phase === 'setupAdminPin' || phase === 'confirmAdminPin') && (
        <TouchableOpacity onPress={cancelAdminPinReset} style={styles.resetButton}>
          <Text style={styles.resetText}>Cancel PIN setup</Text>
        </TouchableOpacity>
      )}
      {message && <Text style={styles.note}>{message}</Text>}
      {session.locked && (
        <Text style={styles.note}>Device locked. Contact admin for remote unlock.</Text>
      )}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: AppPalette.background },
  wrap: { flexGrow: 1, alignItems: 'center', justifyContent: 'center', padding: 16 },
  title: { fontSize: 20, fontWeight: '800', marginBottom: 12, color: AppPalette.text },
  subtitle: { fontSize: 16, fontWeight: '700', marginTop: 8, marginBottom: 8, color: AppPalette.text },
  note: { marginTop: 16, color: AppPalette.mutedText, textAlign: 'center' },
  resetButton: { marginTop: 16, padding: 8 },
  resetText: { color: AppPalette.primary, fontWeight: '600' },
});
