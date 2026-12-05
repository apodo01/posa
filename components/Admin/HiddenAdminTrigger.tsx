
import React, { useEffect, useMemo, useState } from 'react';
import { Modal, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import * as Haptics from 'expo-haptics';
import NumericAuthInput from '@/components/Auth/NumericAuthInput';
import { authStore } from '@/services/auth/store';
import { AppPalette } from '@/constants/Colors';

// Invisible hotspot that opens an admin PIN modal on long-press.
// Keeps UI clean for regular users. Does not alter existing settings UI.
export default function HiddenAdminTrigger() {
  const [open, setOpen] = useState(false);
  const [tick, setTick] = useState(0);
  const session = useMemo(() => authStore.getSession(), [tick]);

  useEffect(() => {
    const id = setInterval(() => setTick(t => t + 1), 1000);
    return () => clearInterval(id);
  }, []);

  const onLongPress = async () => {
    try { await Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light); } catch {}
    setOpen(true);
  };

  const submit = async (pin: string) => {
    const ok = await authStore.elevateAdmin(pin);
    if (ok) setOpen(false);
    return ok;
  };

  return (
    <>
      {/* Invisible hotspot top-right */}
      <TouchableOpacity
        accessibilityLabel="settings-hidden-admin"
        onLongPress={onLongPress}
        activeOpacity={0.01}
        style={styles.hotspot}
      />

      <Modal visible={open} animationType="fade" transparent>
        <View style={styles.modalBackdrop}>
          <View style={styles.modalCard}>
            <Text style={styles.title}>Admin Access</Text>
            <NumericAuthInput label="Admin PIN" length={8} onSubmit={submit} />
            <TouchableOpacity onPress={() => setOpen(false)} style={styles.closeBtn}>
              <Text style={styles.closeText}>Close</Text>
            </TouchableOpacity>
          </View>
        </View>
      </Modal>
    </>
  );
}

const styles = StyleSheet.create({
  hotspot: { position: 'absolute', top: 0, right: 0, width: 40, height: 40, opacity: 0.01 },
  modalBackdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.35)', alignItems: 'center', justifyContent: 'center' },
  modalCard: { width: '90%', maxWidth: 380, backgroundColor: AppPalette.surface, borderRadius: 12, padding: 16, borderWidth: 1, borderColor: AppPalette.borderLight },
  title: { fontSize: 18, fontWeight: '800', marginBottom: 8, color: AppPalette.text },
  closeBtn: { marginTop: 12, alignSelf: 'center' },
  closeText: { color: AppPalette.mutedText },
});