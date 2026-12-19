import { authStore } from '@/services/auth/store';
import React, { useEffect, useState } from 'react';
import { Alert, ScrollView, StyleSheet, Text, TextInput, TouchableOpacity, View } from 'react-native';
import { AppPalette } from '@/constants/Colors';

export default function UsersManager() {
  const [users, setUsers] = useState<{ code: string; permissions?: string[] }[]>([]);
  const [code, setCode] = useState('');
  const [pin, setPin] = useState('');
  const [perms, setPerms] = useState('');
  const [userName, setUserName] = useState('');
  const [phone, setPhone] = useState('');
  const [busy, setBusy] = useState(false);
  const [editingUser, setEditingUser] = useState<string | null>(null);
 

  const reload = async () => {
    try {
      await authStore.syncUsersOnDemand();
    } catch {
      // Offline or unconfigured server: fall back to locally cached users.
    }
    const u = await authStore.listUsers();
    setUsers(u);
  };

  useEffect(() => {
    let active = true;
    void authStore.syncUsersOnDemand().catch(() => {}).then(() => authStore.listUsers())
      .then(list => { if (active) setUsers(list); })
      .catch(error => console.error('Failed to load users:', error));
    return () => { active = false; };
  }, []);
 

  const onSave = async () => {
    if (!/^\d{3}$/.test(code) || code === '001') {
      Alert.alert('Invalid code', 'Use a 3-digit code different from 001.');
      return;
    }
    if (editingUser && !pin) {
      Alert.alert('PIN Required', 'Please enter the current PIN to update this user.');
      return;
    }
    if (!editingUser && !/^\d{4}$/.test(pin)) {
      Alert.alert('Invalid PIN', 'PIN must be 4 digits.');
      return;
    }
    if (!userName.trim()) {
      Alert.alert('Missing name', 'Please enter a user name.');
      return;
    }
    if (!phone.trim()) {
      Alert.alert('Missing phone', 'Please enter a phone number.');
      return;
    }
    setBusy(true);
    try {
      const permissions = perms.trim() ? perms.split(',').map(s => s.trim()).filter(Boolean) : [];
      await authStore.addOrUpdateUser(code, pin, permissions, userName.trim() || undefined, phone.trim() || undefined);
      setCode(''); setPin(''); setPerms(''); setUserName(''); setPhone('');
      setEditingUser(null);
      await reload();
    } catch (e: any) {
      Alert.alert('Error', e?.message || 'Failed to save user');
    } finally {
      setBusy(false);
    }
  };

  const onModify = (userCode: string) => {
    const user = users.find(u => u.code === userCode);
    if (user) {
      setCode(user.code);
      setPin(''); // Don't populate PIN for security
      setPerms(user.permissions?.join(', ') || '');
      setUserName((user as any).userName || '');
      setPhone((user as any).phone || '');
      setEditingUser(userCode);
    }
  };

  const onCancel = () => {
    setCode(''); setPin(''); setPerms(''); setUserName(''); setPhone('');
    setEditingUser(null);
  };

  const onRemove = async (c: string) => {
    setBusy(true);
    try {
      await authStore.removeUser(c);
      await reload();
    } finally {
      setBusy(false);
    }
  };

  return (
    <ScrollView
      style={styles.wrap}
      contentContainerStyle={styles.content}
      keyboardShouldPersistTaps="handled"
      keyboardDismissMode="on-drag"
    >
      <Text style={styles.title}>Users & Permissions</Text>
      <Text style={styles.desc}>Register 3-digit codes and 4-digit PINs for regular users. Admin code is 001 (managed separately).</Text>

      <View style={styles.formRow}>
        <View style={styles.inputCol}>
          <Text style={styles.label}>User Code (3 digits)</Text>
          <TextInput
            value={code}
            onChangeText={v => setCode(v.replace(/\D/g, '').slice(0,3))}
            placeholder="e.g. 002"
            keyboardType="number-pad"
            style={styles.input}
          />
        </View>
        <View style={styles.inputCol}>
          <Text style={styles.label}>PIN (4 digits)</Text>
          <TextInput
            value={pin}
            onChangeText={v => setPin(v.replace(/\D/g, '').slice(0,4))}
            placeholder="****"
            keyboardType="number-pad"
            secureTextEntry
            style={styles.input}
          />
        </View>
      </View>

      <View style={styles.inputColFull}>
        <Text style={styles.label}>User Name (optional)</Text>
        <TextInput
          value={userName}
          onChangeText={setUserName}
          placeholder="Name for receipts"
          style={styles.input}
        />
      </View>

      <View style={styles.inputColFull}>
        <Text style={styles.label}>Phone (optional)</Text>
        <TextInput
          value={phone}
          onChangeText={v => setPhone(v.replace(/[^\d+\-\s]/g, ''))}
          placeholder="e.g. +212 12 345 678"
          style={styles.input}
          keyboardType="phone-pad"
        />
      </View>

      <View style={styles.inputColFull}>
        <Text style={styles.label}>Permissions (comma separated, optional)</Text>
        <TextInput
          value={perms}
          onChangeText={setPerms}
          placeholder="e.g. print,view-reports"
          style={styles.input}
          autoCapitalize="none"
        />
      </View>

      <TouchableOpacity disabled={busy} onPress={onSave} style={[styles.btn, busy && styles.btnDisabled]}>
        <Text style={styles.btnText}>{busy ? 'Saving…' : (editingUser ? 'Update User' : 'Save User')}</Text>
      </TouchableOpacity>

      {editingUser && (
        <TouchableOpacity disabled={busy} onPress={onCancel} style={[styles.btn, styles.cancelBtn]}>
          <Text style={styles.cancelText}>Cancel</Text>
        </TouchableOpacity>
      )}

      <Text style={styles.subTitle}>Registered Users</Text>
      {users.length === 0 ? <Text style={styles.empty}>No users yet.</Text> : users.map(item => (
        <View key={item.code} style={styles.userRow}>
            <View style={{ flex: 1 }}>
              <Text style={styles.userCode}>{item.code}</Text>
              {(item as any).userName && <Text style={styles.userMeta}>Name: {(item as any).userName}</Text>}
              {(item as any).phone && <Text style={styles.userMeta}>Phone: {(item as any).phone}</Text>}
              {!!item.permissions?.length && (
                <Text style={styles.userPerms}>{item.permissions.join(', ')}</Text>
              )}
            </View>
            <TouchableOpacity disabled={busy} onPress={() => onModify(item.code)} style={styles.modifyBtn}>
              <Text style={styles.modifyText}>Modify</Text>
            </TouchableOpacity>
            <TouchableOpacity disabled={busy} onPress={() => onRemove(item.code)} style={styles.deleteBtn}>
              <Text style={styles.deleteText}>Remove</Text>
            </TouchableOpacity>
        </View>
      ))}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  wrap: { flex: 1, backgroundColor: AppPalette.surface, borderRadius: 12, borderWidth: 1, borderColor: AppPalette.borderLight },
  content: { padding: 12, paddingBottom: 24 },
  title: { fontSize: 18, fontWeight: '800', marginBottom: 6, color: AppPalette.text },
  subTitle: { marginTop: 16, fontSize: 16, fontWeight: '700', color: AppPalette.text },
  desc: { color: AppPalette.mutedText, marginBottom: 10 },
  formRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 12 },
  inputCol: { flexGrow: 1, flexBasis: 120, minWidth: 0 },
  inputColFull: { marginTop: 10 },
  label: { fontSize: 12, color: AppPalette.mutedText, marginBottom: 4 },
  input: { borderWidth: 1, borderColor: AppPalette.border, borderRadius: 8, paddingHorizontal: 10, paddingVertical: 8 },
  btn: { backgroundColor: AppPalette.primary, paddingVertical: 10, borderRadius: 8, marginTop: 12, alignItems: 'center' },
  btnDisabled: { opacity: 0.6 },
  btnText: { color: AppPalette.surface, fontWeight: '700' },
  cancelBtn: { backgroundColor: AppPalette.borderLight, marginTop: 8 },
  cancelText: { color: AppPalette.text, fontWeight: '700' },
  empty: { color: AppPalette.mutedText, paddingVertical: 10 },
  userRow: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', paddingVertical: 8, borderBottomWidth: 1, borderBottomColor: AppPalette.borderLight },
  userCode: { fontWeight: '800', color: AppPalette.text },
  userPerms: { color: AppPalette.mutedText, fontSize: 12, marginTop: 2 },
  userMeta: { color: AppPalette.mutedText, fontSize: 12 },
  deleteBtn: { paddingHorizontal: 12, paddingVertical: 6, backgroundColor: AppPalette.dangerLight, borderRadius: 6 },
  deleteText: { color: AppPalette.danger, fontWeight: '700' },
  modifyBtn: { paddingHorizontal: 12, paddingVertical: 6, backgroundColor: AppPalette.primaryLight, borderRadius: 6, marginRight: 8 },
  modifyText: { color: AppPalette.primaryDark, fontWeight: '700' },
});
