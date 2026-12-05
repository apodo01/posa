import { ThemedText } from '@/components/ThemedText';
import React, { useState } from 'react';
import {
    Alert,
    ScrollView,
    StyleSheet,
    Text,
    TextInput,
    TouchableOpacity,
    View,
} from 'react-native';
import { AppPalette } from '@/constants/Colors';

interface ListItem {
  id: string;
  description: string;
  price: number;
}

interface DailyListProps {
  date?: Date;
  onRa9mRabee7Added?: (number: string) => void;
}

export default function DailyList({ date = new Date(), onRa9mRabee7Added }: DailyListProps) {
  const [items, setItems] = useState<ListItem[]>([]);
  const [ra9mRabee7, setRa9mRabee7] = useState('');
  const [newItem, setNewItem] = useState({ description: '', price: '' });

  const addItem = () => {
    if (!newItem.description || !newItem.price) {
      Alert.alert('Error', 'Please enter both description and price');
      return;
    }

    const price = parseFloat(newItem.price);
    if (isNaN(price)) {
      Alert.alert('Error', 'Please enter a valid price');
      return;
    }

    setItems([
      ...items,
      {
        id: Date.now().toString(),
        description: newItem.description,
        price,
      },
    ]);
    setNewItem({ description: '', price: '' });
  };

  const removeItem = (id: string) => {
    setItems(items.filter(item => item.id !== id));
  };

  const total = items.reduce((sum, item) => sum + item.price, 0);

  const handleRa9mRabee7Submit = () => {
    if (!/^\d{3}$/.test(ra9mRabee7)) {
      Alert.alert('Error', 'Please enter a valid 3-digit number');
      return;
    }
    onRa9mRabee7Added?.(ra9mRabee7);
  };

  return (
    <View style={styles.container}>
      <View style={styles.header}>
        <ThemedText style={styles.title}>
          {date.toLocaleDateString('default', { 
            weekday: 'long',
            year: 'numeric',
            month: 'long',
            day: 'numeric'
          })}
        </ThemedText>
      </View>

      <View style={styles.inputContainer}>
        <TextInput
          style={styles.input}
          placeholder="Description"
          value={newItem.description}
          onChangeText={(text) => setNewItem({ ...newItem, description: text })}
        />
        <TextInput
          style={[styles.input, styles.priceInput]}
          placeholder="Price"
          value={newItem.price}
          onChangeText={(text) => setNewItem({ ...newItem, price: text })}
          keyboardType="numeric"
        />
        <TouchableOpacity style={styles.addButton} onPress={addItem}>
          <Text style={styles.addButtonText}>+</Text>
        </TouchableOpacity>
      </View>

      <ScrollView style={styles.listContainer}>
        {items.map((item) => (
          <View key={item.id} style={styles.listItem}>
            <Text style={styles.itemDescription}>{item.description}</Text>
            <Text style={styles.itemPrice}>${item.price.toFixed(2)}</Text>
            <TouchableOpacity 
              style={styles.deleteButton} 
              onPress={() => removeItem(item.id)}
            >
              <Text style={styles.deleteButtonText}>×</Text>
            </TouchableOpacity>
          </View>
        ))}
      </ScrollView>

      <View style={styles.footer}>
        <View style={styles.totalContainer}>
          <Text style={styles.totalLabel}>Total:</Text>
          <Text style={styles.totalAmount}>${total.toFixed(2)}</Text>
        </View>

        <View style={styles.ra9mContainer}>
          <TextInput
            style={styles.ra9mInput}
            placeholder="Ra9m Rabee7"
            value={ra9mRabee7}
            onChangeText={setRa9mRabee7}
            keyboardType="numeric"
            maxLength={3}
          />
          <TouchableOpacity 
            style={styles.ra9mButton}
            onPress={handleRa9mRabee7Submit}
          >
            <Text style={styles.ra9mButtonText}>Save</Text>
          </TouchableOpacity>
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: AppPalette.surface,
  },
  header: {
    padding: 16,
    borderBottomWidth: 1,
    borderBottomColor: AppPalette.borderLight,
    backgroundColor: AppPalette.background,
  },
  title: {
    fontSize: 18,
    fontWeight: '600',
    color: AppPalette.primary,
  },
  inputContainer: {
    flexDirection: 'row',
    padding: 16,
    borderBottomWidth: 1,
    borderBottomColor: AppPalette.borderLight,
  },
  input: {
    flex: 2,
    height: 40,
    borderWidth: 1,
    borderColor: AppPalette.border,
    borderRadius: 8,
    paddingHorizontal: 8,
    marginRight: 8,
  },
  priceInput: {
    flex: 1,
  },
  addButton: {
    width: 40,
    height: 40,
    backgroundColor: AppPalette.primary,
    borderRadius: 8,
    justifyContent: 'center',
    alignItems: 'center',
  },
  addButtonText: {
    color: AppPalette.surface,
    fontSize: 24,
    fontWeight: 'bold',
  },
  listContainer: {
    flex: 1,
  },
  listItem: {
    flexDirection: 'row',
    padding: 16,
    borderBottomWidth: 1,
    borderBottomColor: AppPalette.borderLight,
    alignItems: 'center',
  },
  itemDescription: {
    flex: 2,
    fontSize: 16,
  },
  itemPrice: {
    flex: 1,
    fontSize: 16,
    textAlign: 'right',
    marginRight: 8,
  },
  deleteButton: {
    width: 30,
    height: 30,
    backgroundColor: AppPalette.danger,
    borderRadius: 15,
    justifyContent: 'center',
    alignItems: 'center',
  },
  deleteButtonText: {
    color: AppPalette.surface,
    fontSize: 20,
    fontWeight: 'bold',
  },
  footer: {
    padding: 16,
    borderTopWidth: 1,
    borderTopColor: AppPalette.borderLight,
    backgroundColor: AppPalette.background,
  },
  totalContainer: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 16,
  },
  totalLabel: {
    fontSize: 18,
    fontWeight: '600',
  },
  totalAmount: {
    fontSize: 24,
    fontWeight: 'bold',
    color: AppPalette.primary,
  },
  ra9mContainer: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  ra9mInput: {
    flex: 1,
    height: 40,
    borderWidth: 1,
    borderColor: AppPalette.primarySelected,
    borderRadius: 8,
    paddingHorizontal: 8,
    marginRight: 8,
    backgroundColor: AppPalette.surface,
    textAlign: 'center',
    fontSize: 18,
  },
  ra9mButton: {
    backgroundColor: AppPalette.primary,
    paddingHorizontal: 16,
    paddingVertical: 8,
    borderRadius: 8,
  },
  ra9mButtonText: {
    color: AppPalette.surface,
    fontSize: 16,
    fontWeight: '600',
  },
});
