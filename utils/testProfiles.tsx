import React, { useState, useEffect } from 'react';
import { View, Text, FlatList, Button } from 'react-native';
import { CloudSync } from '../services/cloudSync';

type User = {
  id: string;
  user_id?: string;
  user_code: string;
  role: string;
};

export default function TestProfiles() {
  const [users, setUsers] = useState<User[]>([]);

  const loadUsers = async () => {
    try {
      const userList = await CloudSync.listUsers();
      setUsers(userList);
    } catch (error) {
      console.error('Error loading users:', error);
    }
  };

  const addTestUser = async () => {
    try {
      // Note: In a real scenario, user_id should be the authenticated user's ID
      // For testing, we'll use a placeholder UUID
      await CloudSync.upsertUser({
        id: 'test-uuid-123',
        user_id: 'placeholder-user-id', // This should be auth.uid() in production
        user_code: 'TEST001',
        role: 'admin'
      });
      loadUsers(); // Refresh the list
    } catch (error) {
      console.error('Error adding user:', error);
    }
  };

  const migrateExistingUser = async () => {
    try {
      // This would be used to migrate existing profiles without user_id
      await CloudSync.updateUserWithAuthId('TEST001');
      loadUsers(); // Refresh the list
      console.log('Migration completed successfully');
    } catch (error) {
      console.error('Error migrating user:', error);
    }
  };

  const testWithoutUserId = async () => {
    try {
      // Test creating a user without user_id (should auto-populate from auth)
      await CloudSync.upsertUser({
        id: 'test-no-userid',
        user_code: 'TEST002',
        role: 'user'
      });
      loadUsers(); // Refresh the list
      console.log('User created without explicit user_id');
    } catch (error) {
      console.error('Error creating user without user_id:', error);
    }
  };

  useEffect(() => {
    loadUsers();
  }, []);

  return (
    <View style={{ flex: 1, justifyContent: 'center', alignItems: 'center', padding: 20 }}>
      <Text style={{ fontSize: 20, marginBottom: 20 }}>Profiles Test</Text>
      <Button title="Load Users" onPress={loadUsers} />
      <Button title="Add Test User" onPress={addTestUser} />
      <Button title="Migrate Existing User" onPress={migrateExistingUser} />
      <Button title="Test Auto User ID" onPress={testWithoutUserId} />
      <Text style={{ marginTop: 20 }}>Users ({users.length}):</Text>
      <FlatList
        data={users}
        keyExtractor={(item) => item.id}
        renderItem={({ item }) => (
          <Text key={item.id}>
            {item.user_code} - {item.role}
          </Text>
        )}
        style={{ marginTop: 10 }}
      />
    </View>
  );
}
