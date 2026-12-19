import React, { useEffect, useMemo, useRef, useState } from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import * as Haptics from 'expo-haptics';
import { AppPalette } from '@/constants/Colors';

interface NumericAuthInputProps {
  label?: string;
  length: number; // required digits
  onSubmit: (value: string) => Promise<boolean> | boolean;
  mask?: boolean;
}

export default function NumericAuthInput({ label, length, onSubmit, mask = true }: NumericAuthInputProps) {
  const [value, setValue] = useState('');
  const [shake, setShake] = useState(false);
  const [busy, setBusy] = useState(false);
  const submitting = useRef(false);

  useEffect(() => {
    if (value.length === length && !submitting.current) {
      submitting.current = true;
      setBusy(true);
      (async () => {
        try {
          const ok = await onSubmit(value);
          if (!ok) {
            try { await Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error); } catch {}
            setShake(true);
            setTimeout(() => setShake(false), 400);
            setValue('');
          }
        } catch (error) {
          console.error('[AuthInput] PIN submission failed:', error);
          setValue('');
        } finally {
          submitting.current = false;
          setBusy(false);
        }
      })();
    }
  }, [value, length, onSubmit]);

  const display = useMemo(() => (mask ? '*'.repeat(value.length) : value).padEnd(length, '•'), [value, length, mask]);

  const press = (d: string) => {
    if (busy || value.length >= length) return;
    setValue(value + d);
  };
  const clear = () => { if (!busy) setValue(''); };
  const backspace = () => { if (!busy) setValue(v => v.slice(0, -1)); };

  const keys = ['1','2','3','4','5','6','7','8','9','0'];

  return (
    <View style={styles.wrap}>
      {!!label && <Text style={styles.label}>{label}</Text>}
      <View style={[styles.display, shake && styles.shake]}>
        <Text style={styles.displayText} numberOfLines={1} adjustsFontSizeToFit>{busy ? 'Checking…' : display}</Text>
      </View>
      <View style={styles.grid}>
        {keys.slice(0,9).map(k => (
          <Key key={k} text={k} onPress={() => press(k)} />
        ))}
        <View style={styles.spacer} />
        <Key text={'0'} onPress={() => press('0')} />
        <Key text={'⌫'} onPress={backspace} />
      </View>
      <TouchableOpacity style={styles.clear} onPress={clear}><Text style={styles.clearText}>Clear</Text></TouchableOpacity>
    </View>
  );
}

function Key({ text, onPress }: { text: string; onPress: () => void }) {
  return (
    <TouchableOpacity onPress={onPress} style={styles.key}>
      <Text style={styles.keyText}>{text}</Text>
    </TouchableOpacity>
  );
}

const styles = StyleSheet.create({
  wrap: { alignItems: 'center', width: '100%' },
  label: { fontSize: 16, marginBottom: 8, color: AppPalette.text },
  display: { paddingVertical: 12, paddingHorizontal: 24, borderWidth: 1, borderColor: AppPalette.border, borderRadius: 8, marginBottom: 12, width: '90%', maxWidth: 260, alignItems: 'center' },
  displayText: { fontSize: 28, letterSpacing: 6 },
  grid: { width: '100%', maxWidth: 260, flexDirection: 'row', flexWrap: 'wrap', gap: 8, justifyContent: 'center' },
  spacer: { width: '29%' },
  key: { width: '29%', minHeight: 48, height: 56, backgroundColor: AppPalette.surface, borderRadius: 8, borderWidth: 1, borderColor: AppPalette.border, alignItems: 'center', justifyContent: 'center' },
  keyText: { fontSize: 22, color: AppPalette.text },
  clear: { marginTop: 8 },
  clearText: { color: AppPalette.mutedText },
  shake: { transform: [{ translateX: -4 }] },
});
