import NumericAuthInput from '@/components/Auth/NumericAuthInput';
import { authStore } from '@/services/auth/store';
import { useRouter } from 'expo-router';
import React, { useCallback, useEffect, useState } from 'react';
import { ScrollView, StyleSheet, Text } from 'react-native';
import { AppPalette } from '@/constants/Colors';

export default function LockScreen() {
  const router = useRouter();
  const [phase, setPhase] = useState<'code'|'pin'|'setupAdminPin'|'confirmAdminPin'>('code');
  const [code, setCode] = useState('');
  const [length, setLength] = useState(3);
  const [, setTick] = useState(0);
  const [firstAdminPin, setFirstAdminPin] = useState('');
  const [message, setMessage] = useState<string | null>(null);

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
      setMessage('Sign-in failed while accessing secure storage. Please restart the app and try again.');
      return false;
    }
  }, [code]);

  const submitAdminPin = useCallback((pin: string) => {
    setFirstAdminPin(pin);
    setMessage(null);
    setPhase('confirmAdminPin');
    return true;
  }, []);

  const confirmAdminPin = useCallback(async (pin: string) => {
    if (pin !== firstAdminPin) {
      setMessage('PINs do not match. Try confirming again.');
      return false;
    }
    try {
      await authStore.setAdminPin(pin);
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
        setPhase('pin');
        setMessage('An admin PIN is already saved on this device. Enter the saved PIN.');
        return false;
      }
      setMessage('Could not securely save the admin PIN. Please try again.');
      return false;
    }
  }, [firstAdminPin]);

  return (
    <ScrollView style={styles.screen} contentContainerStyle={styles.wrap}>
      {phase !== 'code' && code !== '001' && <Text style={styles.title}>Admin Access</Text>}
      {phase === 'code' ? (
        <NumericAuthInput length={3} onSubmit={submitCode} mask={false} />
      ) : phase === 'setupAdminPin' ? (
        <NumericAuthInput label="Set 8-digit admin PIN" length={8} onSubmit={submitAdminPin} />
      ) : phase === 'confirmAdminPin' ? (
        <NumericAuthInput label="Confirm admin PIN" length={8} onSubmit={confirmAdminPin} />
      ) : (
        <>
          <NumericAuthInput label={code === '001' ? undefined : 'PIN'} length={length} onSubmit={submitPin} />
        </>
      )}
      {message && <Text style={styles.note}>{message}</Text>}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: AppPalette.background },
  wrap: { flexGrow: 1, alignItems: 'center', justifyContent: 'center', padding: 16 },
  title: { fontSize: 20, fontWeight: '800', marginBottom: 12, color: AppPalette.text },
  subtitle: { fontSize: 16, fontWeight: '700', marginTop: 8, marginBottom: 8, color: AppPalette.text },
  note: { marginTop: 16, color: AppPalette.mutedText, textAlign: 'center' },
});
