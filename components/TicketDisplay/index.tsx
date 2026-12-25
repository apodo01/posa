import {
  formatTicketDate,
  GroupedTicketItem,
  groupTicketItemsByPrice,
  Ticket,
  TicketItem,
} from '@/models/Ticket';
import React from 'react';
import { Alert, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import QRCode from 'react-native-qrcode-svg';
import * as Sharing from 'expo-sharing';
import ViewShot, { type ViewShotRef } from 'react-native-view-shot';
import { AppPalette } from '@/constants/Colors';
import { createTicketQrPayload } from '@/services/qrService';

const TicketQRCode = React.memo(QRCode);

interface TicketDisplayProps {
  ticket: Ticket;
  onModify?: (ticket: Ticket) => void;
  onDelete?: (ticketId: string) => void;
  onSend?: (ticket: Ticket) => void;
  showActions?: boolean;
}

export function TicketDisplay({
  ticket,
  onModify,
  onDelete,
  onSend,
  showActions = true,
}: TicketDisplayProps) {
  const viewRef = React.useRef<ViewShotRef>(null);
  const [menuVisible, setMenuVisible] = React.useState(false);
  const toggleMenu = () => setMenuVisible(prev => !prev);

  const captureImage = async (): Promise<string> => {
    if (!viewRef.current) {
      throw new Error('Ticket view is not available for image capture');
    }

    try {
      return await viewRef.current.capture();
    } catch (error) {
      console.error('[TicketDisplay] Failed to capture ticket image:', error);
      throw new Error('Failed to capture ticket image');
    }
  };

  const handleSend = async () => {
    try {
      const uri = await captureImage();
      const canShare = await Sharing.isAvailableAsync();
      if (canShare) {
        await Sharing.shareAsync(uri, { mimeType: 'image/png', dialogTitle: 'Share Ticket Image' });
        onSend?.(ticket);
      } else {
        Alert.alert('Sharing not available', 'Cannot share the image on this device');
      }
    } catch (error) {
      console.error('[TicketDisplay] Failed to share ticket image:', error);
      Alert.alert('Share failed', 'Could not share the ticket image.');
    }
  };

  const groupedItems = React.useMemo((): GroupedTicketItem[] => {
    if (ticket.items && ticket.items.length > 0) {
      return groupTicketItemsByPrice(ticket.items.map(item => ({
        number: item.number,
        price: Number(item.price),
      })));
    }
    const items: TicketItem[] = ticket.numbers.map((num, idx) => ({
      number: num,
      price: Number(ticket.prices[idx] || '0'),
    }));
    return groupTicketItemsByPrice(items);
  }, [ticket.items, ticket.numbers, ticket.prices]);

  const qrPayload = React.useMemo(() => createTicketQrPayload(ticket), [ticket]);

  const handleModify = () => {
    if (onModify) onModify(ticket);
  };

  const handleDelete = () => {
    Alert.alert('Delete Ticket', 'Are you sure you want to delete this ticket?', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Delete',
        onPress: () => {
          if (onDelete) onDelete(ticket.ticketId);
        },
        style: 'destructive',
      },
    ]);
  };

  return (
    <View style={styles.container}>
      <TouchableOpacity activeOpacity={0.8} onPress={toggleMenu}>
        <ViewShot
          ref={viewRef}
          options={{ format: 'png', quality: 1, result: 'tmpfile' }}
          style={styles.captureCanvas}
        >
          <View style={styles.ticketImage}>
          <Text style={styles.dateTime}>
            <Text style={styles.dateBold}>{formatTicketDate(ticket.date)}</Text>
            {ticket.dateTo ? ` → ${formatTicketDate(ticket.dateTo)}` : ''}
            {`, ${ticket.time}`}
          </Text>
          <View style={styles.headerRow}>
            <Text style={styles.headerText}>Id: {ticket.ticketId}</Text>
          </View>
          <View style={styles.separator} />
          {groupedItems.map((group, index) => (
            <View key={index}>
              <View style={styles.itemRow}>
                <Text style={styles.numbers}>{group.numbers.join(' ')}</Text>
                <Text style={styles.price}>{group.price}DH</Text>
              </View>
              <View style={styles.itemSeparator} />
            </View>
          ))}
          <View style={styles.totalRow}>
            <Text style={styles.totalText}>Total: {ticket.total}DH</Text>
          </View>
          <View style={styles.footerRow}>
            <View style={styles.qrContainer}>
              <TicketQRCode value={qrPayload} size={104} />
            </View>
            <View style={styles.contactContainer}>
              <Text style={styles.contactText}>{ticket.userName || 'Miramar'}</Text>
              <Text style={styles.contactText}>Code: {ticket.code || '001'}</Text>
              <Text style={styles.contactText}>{ticket.phone || '0671902301'}</Text>
            </View>
          </View>
          </View>
        </ViewShot>
      </TouchableOpacity>
      {showActions && menuVisible && (
        <View style={styles.actionRow}>
          <TouchableOpacity style={styles.modifyButton} onPress={handleModify}>
            <Text style={styles.buttonText}>Modify</Text>
          </TouchableOpacity>
          <TouchableOpacity style={styles.deleteButton} onPress={handleDelete}>
            <Text style={styles.buttonText}>Delete</Text>
          </TouchableOpacity>
          <TouchableOpacity style={styles.sendButton} onPress={handleSend}>
            <Text style={styles.buttonText}>Send</Text>
          </TouchableOpacity>
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    width: 240,
    alignSelf: 'center',
  },
  captureCanvas: {
    width: 240,
    paddingHorizontal: 10,
    paddingTop: 8,
    paddingBottom: 12,
    backgroundColor: AppPalette.background,
  },
  ticketImage: {
    width: '100%',
    backgroundColor: AppPalette.surface,
    padding: 8,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: AppPalette.borderLight,
    boxShadow: '0px 3px 8px 0px rgba(15, 23, 42, 0.16)',
  },
  dateTime: {
    fontSize: 12,
    color: AppPalette.mutedText,
    marginBottom: 4,
  },
  dateBold: { fontWeight: 'bold', color: AppPalette.text },
  headerRow: { flexDirection: 'column', alignItems: 'flex-start', marginBottom: 2 },
  headerText: { fontSize: 10, fontFamily: 'monospace', color: AppPalette.text, lineHeight: 12, includeFontPadding: false, textAlignVertical: 'top' },
  separator: { height: 1, backgroundColor: AppPalette.borderLight, marginVertical: 6 },
  itemRow: { flexDirection: 'column', alignItems: 'stretch', width: '100%' },
  numbers: { fontSize: 14, fontWeight: '500', marginTop: 0, flexShrink: 1 },
  price: { fontSize: 14, fontWeight: '700', textAlign: 'right', alignSelf: 'flex-end', includeFontPadding: false, textAlignVertical: 'top', marginTop: 2 },
  itemSeparator: { height: 1, backgroundColor: AppPalette.borderLight, marginVertical: 4 },
  totalRow: { alignItems: 'flex-end', marginBottom: 6 },
  totalText: { fontSize: 14, fontWeight: 'bold' },
  actionRow: { flexDirection: 'row', justifyContent: 'space-between', marginTop: 4, paddingHorizontal: 10 },
  qrContainer: { alignItems: 'flex-start', justifyContent: 'flex-end' },
  footerRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-end', marginTop: 6 },
  contactContainer: { alignItems: 'flex-end', justifyContent: 'flex-end' },
  contactText: { fontSize: 10, lineHeight: 12, color: AppPalette.text },
  modifyButton: { backgroundColor: AppPalette.primary, paddingVertical: 8, paddingHorizontal: 16, borderRadius: 4 },
  deleteButton: { backgroundColor: AppPalette.danger, paddingVertical: 8, paddingHorizontal: 16, borderRadius: 4 },
  sendButton: { backgroundColor: AppPalette.success, paddingVertical: 8, paddingHorizontal: 16, borderRadius: 4 },
  buttonText: { color: AppPalette.surface, fontWeight: 'bold' },
});