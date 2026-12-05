
import React, { useEffect, useMemo, useState } from 'react';
import { Modal, StyleSheet, Text, View } from 'react-native';
import NumericAuthInput from './NumericAuthInput';
import { authStore } from '@/services/auth/store';
import { AppPalette } from '@/constants/Colors';

// A full-screen overlay that blocks the app until a session is established
// via numeric-only auth (code + PIN). No changes to existing business logic.
export default function LockOverlay() {
  const [visible, setVisible] = useState(true);
  const [phase, setPhase] = useState<'code'|'pin'>('code');
  const [code, setCode] = useState('');
  const [length, setLength] = useState(3); // code length: 3 digits
  const [tick, setTick] = useState(0);

  useEffect(() => {
    const id = setInterval(() => {
      authStore.tick();
      setTick(t => t + 1);
    }, 1000);
    return () => clearInterval(id);
  }, []);

  const session = useMemo(() => authStore.getSession(), [tick]);

  useEffect(() => {
    // show overlay when no session or locked or expired
    const shouldShow = session.locked || !session.role;
    setVisible(shouldShow);
    if (shouldShow) {
      setPhase('code');
      setCode('');
      setLength(3);
    }
  }, [session.locked, session.role]);

  const submitCode = async (v: string) => {
    // Accept only digits
    if (!/^\d{3}$/.test(v)) return false;
    setCode(v);
    // decide PIN length
    const role = v === '001' ? 'admin' : 'user';
    setLength(role === 'admin' ? 8 : 4);
    setPhase('pin');
    return true;
  };

  const submitPin = async (pin: string) => {
    const ok = await authStore.authenticate(code, pin);
    if (ok) {
      setVisible(false);
    }
    return ok;
  };

  return (
    <Modal visible={visible} animationType="fade" presentationStyle="fullScreen">
      <View style={styles.wrap}>
        <Text style={styles.title}>Enter Access Code</Text>
        {phase === 'code' ? (
          <NumericAuthInput label="Code" length={3} onSubmit={submitCode} mask={false} />
        ) : (
          <>
            <Text style={styles.subtitle}>Enter PIN</Text>
            <NumericAuthInput label="PIN" length={length} onSubmit={submitPin} />
          </>
        )}
        {session.locked && (
          <Text style={styles.note}>Device locked. Contact admin for remote unlock.</Text>
        )}
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  wrap: { flex: 1, backgroundColor: AppPalette.background, alignItems: 'center', justifyContent: 'center', padding: 16 },
  title: { fontSize: 20, fontWeight: '800', marginBottom: 12, color: AppPalette.text },
  subtitle: { fontSize: 16, fontWeight: '700', marginTop: 8, marginBottom: 8, color: AppPalette.text },
  note: { marginTop: 16, color: AppPalette.mutedText },
});