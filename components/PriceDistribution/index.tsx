import DateTimePicker from '@react-native-community/datetimepicker';
import { File, Paths } from 'expo-file-system';
import * as Print from 'expo-print';
import * as Sharing from 'expo-sharing';
import { useFocusEffect } from 'expo-router';
import React, { Fragment, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, Alert, Modal, Platform, ScrollView, StyleSheet, TouchableOpacity, useWindowDimensions, View } from 'react-native';
import { useOrientation } from '../../hooks/useOrientation';
import { useTickets } from '../../hooks/useTickets';
import { formatTicketDate, Ticket } from '../../models/Ticket';
import { authStore } from '../../services/auth/store';
import { fetchPriceDistribution, savePriceDistributionToCloud } from '../../services/priceDistributionService';
import { ra9mRabee7Service } from '../../services/ra9mRabee7Service';
import { CloudSync } from '@/services/cloudSync';
import { ThemedText } from '../ThemedText';
import { DailyPriceDistribution, PriceDenomination, PriceSheet, TicketNumber } from './types';
import { buildDailyListPdfFilename, buildDailyListPdfHtml, calculateTicketPayout, getTicketColumns, getTicketWinType } from './printUtils';
import { AppPalette } from '@/constants/Colors';

const PRICE_DENOMINATIONS: PriceDenomination[] = [2, 2.5, 3, 3.5, 4, 5, 10, 20, 50];

// Coin-split cache shared across renders: the BFS result depends only on the
// price, so identical prices reuse the same denomination split.
const SPLIT_CACHE = new Map<number, number[]>();

// Safely parse a YYYY-MM-DD or YYYY/MM/DD date string in LOCAL time
const parseLocalYMD = (s: string): Date | null => {
  if (!s) return null;
  const m = s.match(/^(\d{4})[-\/](\d{1,2})[-\/](\d{1,2})$/);
  if (!m) return null;
  const y = parseInt(m[1], 10);
  const mo = parseInt(m[2], 10);
  const d = parseInt(m[3], 10);
  if (!y || !mo || !d) return null;
  const dt = new Date(y, mo - 1, d);
  // Validate date components didn't roll over
  if (dt.getFullYear() !== y || dt.getMonth() !== mo - 1 || dt.getDate() !== d) return null;
  return dt;
};

// Get a reliable Date object for a ticket's day: prefer ticket.date (working day), fallback to timestamp
const getTicketDateObj = (t: Ticket): Date | null => {
  if (t.date) {
    const fromDate = parseLocalYMD(t.date);
    if (fromDate) return fromDate;
  }
  if (t.timestamp != null) {
    const n = typeof t.timestamp === 'string' ? Number(t.timestamp) : t.timestamp;
    const fromTs = new Date(n);
    if (!isNaN(fromTs.getTime())) return fromTs;
  }
  return null;
};

interface Props {
  date?: Date;
}

interface TicketDetailProps {
  ticket: Ticket | null;
  visible: boolean;
  onClose: () => void;
}

interface PrintableWindow {
  document: {
    open: () => void;
    write: (html: string) => void;
    close: () => void;
    readyState: string;
  };
  addEventListener: (event: 'load', listener: () => void, options?: { once?: boolean }) => void;
  focus: () => void;
  print: () => void;
}

interface BrowserWindow {
  open: (url?: string, target?: string) => PrintableWindow | null;
}

const TicketDetail: React.FC<TicketDetailProps> = ({ ticket, visible, onClose }) => {
  if (!ticket) return null;

  return (
    <Modal
      animationType="slide"
      transparent={true}
      visible={visible}
      onRequestClose={() => {}}
    >
      <View style={styles.modalOverlay}>
        <View style={styles.modalContent}>
          <View style={styles.modalHeader}>
            <ThemedText style={styles.modalHeaderText}>Ticket Details</ThemedText>
          </View>
          
          <ScrollView 
            style={styles.modalBody}
            showsVerticalScrollIndicator={true}
            bounces={true}
            alwaysBounceVertical={false}>
            <View>
              <View style={styles.detailRow}>
                <ThemedText style={styles.detailLabel}>Ticket ID:</ThemedText>
                <ThemedText style={styles.detailText}>{ticket.ticketId}</ThemedText>
              </View>
              
              <View style={styles.detailRow}>
                <ThemedText style={styles.detailLabel}>Date:</ThemedText>
                <ThemedText style={styles.detailText}>
                  {formatTicketDate(ticket.date)}
                </ThemedText>
              </View>
              
              <View style={styles.detailRow}>
                <ThemedText style={styles.detailLabel}>Time:</ThemedText>
                <ThemedText style={styles.detailText}>{ticket.time}</ThemedText>
              </View>
              
              <View style={styles.detailRow}>
                <ThemedText style={styles.detailLabel}>User:</ThemedText>
                <ThemedText style={styles.detailText}>{ticket.userName || 'Miramar'}</ThemedText>
              </View>
              
              {ticket.code || true ? (
                <View style={styles.detailRow}>
                  <ThemedText style={styles.detailLabel}>Code:</ThemedText>
                  <ThemedText style={styles.detailText}>{ticket.code || '001'}</ThemedText>
                </View>
              ) : null}
              
              <View style={styles.itemsHeader}>
                <ThemedText style={styles.itemsHeaderText}>Items:</ThemedText>
                <ThemedText style={styles.itemsCount}>
                  {ticket.items ? ticket.items.length : ticket.numbers.length} items
                </ThemedText>
              </View>
              
              <View style={styles.itemsList}>
                <View style={styles.itemsListHeader}>
                  <ThemedText style={styles.itemsListHeaderText}>Number</ThemedText>
                  <ThemedText style={styles.itemsListHeaderText}>Price</ThemedText>
                </View>
                {ticket.items ? (
                  ticket.items.map((item, index) => (
                    <View key={`${item.number}-${index}`} style={styles.itemDetailRow}>
                      <View style={styles.itemNumberContainer}>
                        <ThemedText style={styles.itemNumber}>{item.number}</ThemedText>
                      </View>
                      <ThemedText style={styles.itemPrice}>{Number(item.price).toFixed(2)} DH</ThemedText>
                    </View>
                  ))
                ) : (
                  ticket.numbers.map((num, index) => (
                    <View key={`${num}-${index}`} style={styles.itemDetailRow}>
                      <View style={styles.itemNumberContainer}>
                        <ThemedText style={styles.itemNumber}>{num}</ThemedText>
                      </View>
                      <ThemedText style={styles.itemPrice}>
                        {Number(ticket.prices[index] || 0).toFixed(2)} DH
                      </ThemedText>
                    </View>
                  ))
                )}
              </View>

              <View style={[styles.detailRow, styles.totalRow]}>
                <ThemedText style={styles.totalLabel}>Total:</ThemedText>
                <ThemedText style={styles.totalAmount}>{ticket.total} DH</ThemedText>
              </View>
            </View>
          </ScrollView>

          <TouchableOpacity style={styles.closeButton} onPress={onClose}>
            <ThemedText style={styles.closeButtonText}>Close</ThemedText>
          </TouchableOpacity>
        </View>
      </View>
    </Modal>
  );
};

const PriceDistribution: React.FC<Props> = ({ date = new Date() }) => {
  const orientation = useOrientation();
  const { width } = useWindowDimensions();
  const isLandscape = orientation === 'landscape';
  const isWideLandscape = orientation === 'landscape' && width > 800;
  const isLargeLandscape = orientation === 'landscape' && width > 1000;

  const { tickets, loading } = useTickets();
  const sessionCode = authStore.getSession().code;
  const userTickets = useMemo(
    () => sessionCode ? tickets.filter(ticket => ticket.code === sessionCode) : [],
    [tickets, sessionCode]
  );
  const ticketsById = useMemo(
    () => new Map(userTickets.map(ticket => [ticket.ticketId, ticket])),
    [userTickets]
  );
  const [cloudSyncError, setCloudSyncError] = useState<string | null>(null);
  const [selectedTicket, setSelectedTicket] = useState<Ticket | null>(null);
  const [modalVisible, setModalVisible] = useState(false);
  const [showDatePicker, setShowDatePicker] = useState(false);
  const [selectedDate, setSelectedDate] = useState(date);
  const [isExporting, setIsExporting] = useState(false);
  const [winningNumberLoading, setWinningNumberLoading] = useState(true);
  const winningNumberRequest = useRef(0);
  // Fallback distribution (empty sheets) used only until tickets finish loading
  const [initialDistribution] = useState<DailyPriceDistribution>({
    // Use local date components to avoid UTC shifting
    date: [
      date.getFullYear(),
      String(date.getMonth() + 1).padStart(2, '0'),
      String(date.getDate()).padStart(2, '0'),
    ].join('-'),
    sheets: PRICE_DENOMINATIONS.map(denomination => ({
      denomination,
      numbers: [],
      total: 0,
      count: 0
    })),
    globalTotal: 0,
    totalCount: 0
  });
  // Last distribution persisted via the price-distribution sync queue (fallback)
  const [cloudDistribution, setCloudDistribution] = useState<DailyPriceDistribution | null>(null);

  const [winningNumber, setWinningNumber] = useState<string | null>(null);
  


  const exportToPDF = async () => {
    setIsExporting(true);
    try {
      const html = buildDailyListPdfHtml({
        date: selectedDate,
        name: displayName || 'Miramar',
        code: displayCode || sessionCode || '001',
        distribution,
        winningNumber,
        totalWins: totalPayout,
      });

      if (Platform.OS === 'web') {
        const browserWindow = (globalThis as typeof globalThis & { window?: BrowserWindow }).window;
        const printWindow = browserWindow?.open('', '_blank');
        if (!printWindow) {
          throw new Error('Allow pop-ups to print or save this list as a PDF.');
        }

        let printStarted = false;
        const printDocument = () => {
          if (printStarted) return;
          printStarted = true;
          printWindow.focus();
          printWindow.print();
        };
        printWindow.addEventListener('load', printDocument, { once: true });
        printWindow.document.open();
        printWindow.document.write(html);
        printWindow.document.close();
        if (printWindow.document.readyState === 'complete') {
          printDocument();
        }
        return;
      }

      const { uri, base64 } = await Print.printToFileAsync({ html, base64: true });
      if (!uri) {
        throw new Error('The PDF file was not created.');
      }

      if (await Sharing.isAvailableAsync()) {
        const shareablePdf = new File(Paths.document, buildDailyListPdfFilename(displayName || 'Miramar', selectedDate));
        try {
          if (base64) {
            shareablePdf.create({ overwrite: true });
            await shareablePdf.write(base64, { encoding: 'base64' });
          } else {
            await new File(uri).copy(shareablePdf, { overwrite: true });
          }
          await Sharing.shareAsync(shareablePdf.uri, {
            mimeType: 'application/pdf',
            dialogTitle: 'Share Daily List PDF',
          });
        } catch (shareError) {
          console.warn('[DailyList] Sharing the PDF failed; opening the print dialog instead:', shareError);
          await Print.printAsync({ uri });
        }
      } else {
        await Print.printAsync({ uri });
      }
    } catch (error) {
      console.error('[DailyList] Failed to export PDF:', error);
      Alert.alert(
        'PDF Export Error',
        error instanceof Error ? error.message : String(error)
      );
    } finally {
      setIsExporting(false);
    }
  };

  useEffect(() => {
    const loadFromCloud = async () => {
      try {
        // Use LOCAL date to prevent UTC shifting the day
        const dateStr = [
          selectedDate.getFullYear(),
          String(selectedDate.getMonth() + 1).padStart(2, '0'),
          String(selectedDate.getDate()).padStart(2, '0'),
        ].join('-');
        const cloudData = await fetchPriceDistribution(dateStr);
        if (cloudData) {
          setCloudDistribution(cloudData);
        }
      } catch (error) {
        console.error('Error loading from cloud:', error);
        setCloudSyncError('Failed to load data from cloud');
      }
    };

    loadFromCloud();
  }, [selectedDate]);

  const loadWinningNumber = useCallback(async () => {
    const requestId = ++winningNumberRequest.current;
    const targetDate = [
      selectedDate.getFullYear(),
      String(selectedDate.getMonth() + 1).padStart(2, '0'),
      String(selectedDate.getDate()).padStart(2, '0'),
    ].join('-');

    setWinningNumber(null);
    setWinningNumberLoading(true);
    try {
      const agenda = await ra9mRabee7Service.getMonthlyAgenda(
        selectedDate.getMonth() + 1,
        selectedDate.getFullYear()
      );
      const foundNumber = agenda.numbers.find(number => number.date.slice(0, 10) === targetDate);
      if (winningNumberRequest.current === requestId) {
        setWinningNumber(foundNumber?.number ?? null);
      }
    } catch (error) {
      console.error('[DailyList] Failed to load winning number:', error);
      if (winningNumberRequest.current === requestId) {
        setWinningNumber(null);
      }
    } finally {
      if (winningNumberRequest.current === requestId) {
        setWinningNumberLoading(false);
      }
    }
  }, [selectedDate]);

  useFocusEffect(
    useCallback(() => {
      void loadWinningNumber();
      const targetDate = [
        selectedDate.getFullYear(),
        String(selectedDate.getMonth() + 1).padStart(2, '0'),
        String(selectedDate.getDate()).padStart(2, '0'),
      ].join('-');
      const unsubscribe = CloudSync.subscribeToAgendaChanges(change => {
        if (!change?.date || change.date.slice(0, 10) !== targetDate) return;
        setWinningNumber(change.eventType === 'DELETE' ? null : change.number ?? null);
        setWinningNumberLoading(false);
      });
      return unsubscribe;
    }, [loadWinningNumber, selectedDate])
  );

  const splitPriceValues = useCallback((originalPrice: number): number[] => {
    if (SPLIT_CACHE.has(originalPrice)) {
      return SPLIT_CACHE.get(originalPrice)!;
    }

    // Use integer math in 0.5-DH units
    const targetUnits = Math.round(originalPrice * 2);
    const denominationsDesc = [...PRICE_DENOMINATIONS].sort((a, b) => b - a);
    let coins = denominationsDesc.map((d) => ({ unit: Math.round(d * 2), value: d }));
    // Parity rule: if total is integer DH (even units), avoid 0.5 coins (odd units)
    if (targetUnits % 2 === 0) {
      coins = coins.filter(c => c.unit % 2 === 0);
    }

    const values: number[] = [];
    if (targetUnits > 0) {
      // BFS for minimal number of coins reaching exact target
      const queue: number[] = [0];
      const visited = new Set<number>([0]);
      const parent: Record<number, { prev: number; coinIdx: number } | undefined> = {};
      let found: number | null = null;

      while (queue.length > 0) {
        const cur = queue.shift() as number;
        if (cur === targetUnits) { found = cur; break; }
        for (let i = 0; i < coins.length; i++) {
          const next = cur + coins[i].unit;
          if (next > targetUnits) continue;
          if (visited.has(next)) continue;
          visited.add(next);
          parent[next] = { prev: cur, coinIdx: i };
          if (next === targetUnits) { found = next; queue.length = 0; break; }
          queue.push(next);
        }
      }

      if (found != null) {
        // Reconstruct denomination values, sorted desc to match UI expectations
        let s = found;
        while (s > 0) {
          const p = parent[s]!;
          values.push(coins[p.coinIdx].value);
          s = p.prev;
        }
        values.sort((a, b) => b - a);
      } else {
        console.warn('No exact split found for price:', originalPrice);
      }
    }

    SPLIT_CACHE.set(originalPrice, values);
    return values;
  }, []);

  // Compute the distribution once per actual data change, not per render
  const distributionResult = useMemo(() => {
    if (loading) return null;

    // Use LOCAL date string to avoid UTC shifting the day
    const targetDate = [
      selectedDate.getFullYear(),
      String(selectedDate.getMonth() + 1).padStart(2, '0'),
      String(selectedDate.getDate()).padStart(2, '0'),
    ].join('-');

    // Create a new distribution for the current date
    const newDistribution: DailyPriceDistribution = {
      date: targetDate,
      sheets: PRICE_DENOMINATIONS.map(denomination => ({
        denomination,
        numbers: [],
        total: 0,
        count: 0
      })),
      globalTotal: 0,
      totalCount: 0
    };

    let globalTotal = 0;
    let totalOriginalItems = 0;
    let payoutTotal = 0;

    // Process each ticket
    userTickets.forEach((ticket: Ticket) => {
      // Prefer the working-day string in ticket.date; fallback to timestamp only if missing
      const ticketDateObj = getTicketDateObj(ticket);

      // If the created date is invalid, skip this ticket to prevent a crash.
      if (!ticketDateObj || isNaN(ticketDateObj.getTime())) {
        if (ticket.date) {
          console.warn(`Skipping ticket ${ticket.ticketId} due to invalid date format: "${ticket.date}"`);
        }
        return;
      }

      // Format ticket date as YYYY-MM-DD in local timezone for consistent comparison
      const ticketDate = `${ticketDateObj.getFullYear()}-${String(ticketDateObj.getMonth() + 1).padStart(2, '0')}-${String(ticketDateObj.getDate()).padStart(2, '0')}`;
      if (ticketDate !== targetDate) return;

      // Handle both modern `items` and legacy `numbers`/`prices` arrays
      const itemsToProcess = (ticket.items && ticket.items.length > 0)
        ? ticket.items.map((i: { number: string; price: string | number }) => ({ 
            number: i.number.toString().trim(),
            price: Number(i.price)
          }))
        : ticket.numbers.map((num: string, index: number) => ({
            number: num.toString().trim(),
            price: Number(ticket.prices[index] || '0')
          }));

      itemsToProcess.forEach((item: { number: string; price: number }) => {
        // Validate ticket number and price
        if (!item.number || !item.price || isNaN(item.price) || item.price <= 0) {
          return;
        }

        // Increment totals based on the original item
        globalTotal += item.price;
        totalOriginalItems++;

        // Calculate payout for this item
        const ticketNumber: TicketNumber = {
          number: item.number,
          ticketId: ticket.ticketId,
          price: item.price,
          timestamp: ticket.timestamp ? new Date(ticket.timestamp) : new Date(),
          userId: ticket.code || '',
          userName: ticket.userName,
        };
        payoutTotal += calculateTicketPayout(ticketNumber.number, ticketNumber.price, winningNumber);

        // Split the original item's price into denomination values (cached per price)
        const coinValues = splitPriceValues(item.price);
        const itemTimestamp = ticket.timestamp ? new Date(ticket.timestamp) : new Date();

        // Add each "coin" to the correct denomination sheet
        coinValues.forEach(value => {
          const sheet = newDistribution.sheets.find((s: PriceSheet) => s.denomination === value);
          if (sheet) {
            sheet.numbers.push({
              number: item.number,
              ticketId: ticket.ticketId,
              price: value,
              timestamp: itemTimestamp,
              userId: ticket.code || '',
              userName: ticket.userName,
            });
            sheet.total += value;
            sheet.count++;
          }
        });
      });
    });

    // Sort numbers within each sheet by timestamp
    newDistribution.sheets.forEach((sheet: PriceSheet) => {
      sheet.numbers.sort((a: TicketNumber, b: TicketNumber) => a.timestamp.getTime() - b.timestamp.getTime());
    });

    newDistribution.globalTotal = globalTotal;
    newDistribution.totalCount = totalOriginalItems;

    return { distribution: newDistribution, totalPayout: payoutTotal };
  }, [userTickets, loading, selectedDate, winningNumber, splitPriceValues]);

  // Derived display values: computed distribution wins; cloud-cached or empty
  // distribution is only a fallback while tickets are still loading.
  const distribution = distributionResult?.distribution ?? cloudDistribution ?? initialDistribution;
  const totalPayout = distributionResult?.totalPayout ?? 0;

  // Persist the computed distribution (cloud write debounced)
  useEffect(() => {
    if (!distributionResult) return;

    const timer = setTimeout(() => {
      savePriceDistributionToCloud(distributionResult.distribution)
        .then(() => setCloudSyncError(null))
        .catch((error) => {
          console.error('Error syncing to cloud:', error);
          setCloudSyncError('Failed to sync with cloud');
        });
    }, 500);
    return () => clearTimeout(timer);
  }, [distributionResult]);

  // AGGREGATE NAME/REFERENCE FOR HEADER ROW
  // Format selected date as YYYY-MM-DD in local timezone for consistent comparison
  const selectedDateString = `${selectedDate.getFullYear()}-${String(selectedDate.getMonth() + 1).padStart(2, '0')}-${String(selectedDate.getDate()).padStart(2, '0')}`;

  const ticketsForDate = useMemo(
    () => userTickets.filter(ticket => {
      const ticketDateObj = getTicketDateObj(ticket);
      if (!ticketDateObj) return false;

      // Format ticket date as YYYY-MM-DD in local timezone for consistent comparison
      const ticketDateString = `${ticketDateObj.getFullYear()}-${String(ticketDateObj.getMonth() + 1).padStart(2, '0')}-${String(ticketDateObj.getDate()).padStart(2, '0')}`;
      return ticketDateString === selectedDateString;
    }),
    [userTickets, selectedDateString]
  );

  const allNames = Array.from(new Set(ticketsForDate.map(t => t.userName).filter(Boolean)));
  const allCodes = Array.from(new Set(ticketsForDate.map(t => t.code).filter(Boolean)));
  const displayName = allNames.length === 1 ? allNames[0] : (allNames.length > 1 ? 'Multiple' : '');
  const displayCode = allCodes.length === 1 ? allCodes[0] : (allCodes.length > 1 ? 'Multiple' : '');

  return (
    <ScrollView style={[styles.container, isLandscape && styles.containerLandscape]} showsVerticalScrollIndicator={true}>
      {/* Compact Header */}
      <View style={[styles.headerContainer, isLandscape && styles.headerContainerLandscape]}>
        <View style={[styles.headerTop, isLandscape && styles.headerTopLandscape]}>
          <TouchableOpacity
            style={[styles.dateButton, isLandscape && styles.dateButtonLandscape]}
            onPress={exportToPDF}
            disabled={loading || isExporting || winningNumberLoading}
          >
            <ThemedText style={[styles.header, isLandscape && styles.headerLandscape]}>
              {isExporting
                ? 'Preparing PDF…'
                : loading || winningNumberLoading
                  ? 'Loading…'
                  : Platform.OS === 'web'
                    ? '📄 Print / Save PDF'
                    : '📤 Share PDF'}
            </ThemedText>
          </TouchableOpacity>
          <TouchableOpacity onPress={() => setShowDatePicker(true)} style={[styles.dateButton, isLandscape && styles.dateButtonLandscape]}>
            <ThemedText style={[styles.header, isLandscape && styles.headerLandscape]}>
              {selectedDate.toLocaleDateString('fr-FR', {
                weekday: 'short',
                day: 'numeric',
                month: 'short'
              }).toUpperCase()}
            </ThemedText>
          </TouchableOpacity>
          {loading && (
            <View style={[styles.syncIndicator, isLandscape && styles.syncIndicatorLandscape]}>
              <ActivityIndicator size="small" />
              <ThemedText style={[styles.syncText, isLandscape && styles.syncTextLandscape]}>Sync</ThemedText>
            </View>
          )}
        </View>
        {showDatePicker && (
          <DateTimePicker
            value={selectedDate}
            mode="date"
            display="calendar"
            onValueChange={(_event, date) => {
              setShowDatePicker(false);
              setSelectedDate(date);
            }}
            onDismiss={() => setShowDatePicker(false)}
          />
        )}
        {cloudSyncError && (
          <ThemedText style={[styles.errorText, isLandscape && styles.errorTextLandscape]}>
            {cloudSyncError}
          </ThemedText>
        )}
      </View>

      {/* Main Content Area */}
      <View style={[styles.tableListContainer, isLandscape && styles.tableListContainerLandscape]}>
        {/* Compact Info Block */}
        <View style={[styles.infoBlockCompact, isLandscape && styles.infoBlockCompactLandscape, isWideLandscape && styles.infoBlockCompactWideLandscape]}>
          <View style={[styles.infoHeaderRow, isLandscape && styles.infoHeaderRowLandscape]}>
            <ThemedText style={[styles.dateText, isLandscape && styles.dateTextLandscape]}>
              {selectedDate.toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long', year: '2-digit' })}
            </ThemedText>
            <View style={[styles.metaGroup, isLandscape && styles.metaGroupLandscape]}>
              <ThemedText style={[styles.metaLabel, isLandscape && styles.metaLabelLandscape]}>🏢 {displayCode || sessionCode || '001'}</ThemedText>
              <ThemedText style={[styles.metaLabel, isLandscape && styles.metaLabelLandscape]}>👤 {displayName || 'Miramar'}</ThemedText>
            </View>
          </View>
          <View style={[styles.statsRow, isLandscape && styles.statsRowLandscape]}>
            <ThemedText style={[styles.statLabel, isLandscape && styles.statLabelLandscape]}>💰 {distribution.globalTotal.toFixed(2)} DH</ThemedText>
            <ThemedText style={[styles.statLabel, isLandscape && styles.statLabelLandscape]}>📉 {(distribution.globalTotal * 0.75).toFixed(2)} DH</ThemedText>
            <ThemedText style={[styles.statLabel, isLandscape && styles.statLabelLandscape]}>📊 {distribution.totalCount} items</ThemedText>
            {winningNumber && (
              <ThemedText style={[styles.statLabel, isLandscape && styles.statLabelLandscape]}>🏆 {winningNumber}</ThemedText>
            )}
            {winningNumber && (
              <ThemedText style={[styles.statLabel, isLandscape && styles.statLabelLandscape]}>💎 {totalPayout.toFixed(2)} DH</ThemedText>
            )}
          </View>
        </View>

        {loading ? (
          <View style={styles.loadingContainer}>
            <ThemedText>Loading tickets...</ThemedText>
          </View>
        ) : distribution.totalCount === 0 ? (
          <View style={styles.loadingContainer}>
            <ThemedText>No tickets found for this date</ThemedText>
          </View>
        ) : (
          /* Scrollable Price Distribution */
          <View style={styles.priceDistributionContainer}>
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={true}
              style={[styles.tableScrollView, isLandscape && styles.tableScrollViewLandscape]}
              contentContainerStyle={styles.tableContent}
            >
              {distribution.sheets.filter((sheet: PriceSheet) => sheet.numbers.length > 0).map((sheet: PriceSheet) => (
                <Fragment key={sheet.denomination}>
                  {getTicketColumns(sheet.numbers).map((columnNumbers, columnIndex) => (
                    <View key={`${sheet.denomination}-${columnIndex}`} style={[styles.column, isLandscape && styles.columnLandscape, isWideLandscape && styles.columnWideLandscape]}>
                      <View style={[styles.columnHeader, isLandscape && styles.columnHeaderLandscape]}>
                        <ThemedText style={[styles.columnHeaderText, isLandscape && styles.columnHeaderTextLandscape]}>
                          {sheet.denomination} DH
                        </ThemedText>
                      </View>
                      <ScrollView
                        style={[styles.itemsScrollContainer, isLandscape && styles.itemsScrollContainerLandscape]}
                        showsVerticalScrollIndicator={true}
                      >
                        <View style={styles.itemsContainer}>
                          {columnNumbers.map((number, itemIndex) => {
                            const ticket = ticketsById.get(number.ticketId);
                            const winType = getTicketWinType(number.number, winningNumber);
                            const itemStyle = [
                              styles.itemContainer,
                              winType === 'exact' ? styles.winningItem : (winType === 'partial' ? styles.partialWinningItem : null)
                            ];

                            return (
                              <TouchableOpacity
                                key={`${number.ticketId}-${number.number}-${itemIndex}`}
                                style={itemStyle}
                                onLongPress={() => {
                                  if (ticket) {
                                    setSelectedTicket(ticket);
                                    setModalVisible(true);
                                  }
                                }}
                              >
                                <ThemedText style={styles.itemText}>
                                  <ThemedText style={styles.itemNumberText}>{number.number}</ThemedText>
                                </ThemedText>
                                {number.userName && (
                                  <ThemedText style={styles.itemSubText}>{number.userName}</ThemedText>
                                )}
                              </TouchableOpacity>
                            );
                          })}
                        </View>
                      </ScrollView>
                      <View style={[styles.columnFooter, isLandscape && styles.columnFooterLandscape]}>
                        <ThemedText style={[styles.columnFooterText, isLandscape && styles.columnFooterTextLandscape]}>
                          {(columnNumbers.length * sheet.denomination).toFixed(2)} DH
                        </ThemedText>
                        <ThemedText style={[styles.columnFooterCount, isLandscape && styles.columnFooterCountLandscape]}>
                          ({columnNumbers.length})
                        </ThemedText>
                      </View>
                    </View>
                  ))}
                </Fragment>
              ))}
            </ScrollView>
          </View>
        )}
      </View>
      <TicketDetail
        ticket={selectedTicket}
        visible={modalVisible}
        onClose={() => {
          setModalVisible(false);
          setSelectedTicket(null);
        }}
      />
    </ScrollView>
  );
};

const styles = StyleSheet.create({
  // Modern restyled header
  infoBlockModernRestyle: {
    backgroundColor: AppPalette.surface,
    borderRadius: 14,
    paddingVertical: 10,
    paddingHorizontal: 14,
    marginVertical: 8,
    marginHorizontal: 4,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.09,
    shadowRadius: 10,
    elevation: 3,
    borderWidth: 1,
    borderColor: AppPalette.primaryLight,
  },
  infoBlockModernRestyleLandscape: {
    paddingVertical: 6,
    paddingHorizontal: 10,
    marginVertical: 4,
  },
  infoHeaderRowRestyle: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-end',
    marginBottom: 6,
    flexWrap: 'wrap',
  },
  dateTextRestyle: {
    fontSize: 18,
    fontWeight: 'bold',
    color: AppPalette.primaryDark,
    textTransform: 'capitalize',
    marginRight: 12,
    flexShrink: 1,
  },
  metaGroupRestyle: {
    flexDirection: 'row',
    gap: 16,
    alignItems: 'center',
    flexWrap: 'wrap',
  },
  metaLabelRestyle: {
    fontSize: 15,
    color: AppPalette.primary,
    fontWeight: '500',
    marginRight: 10,
  },
  metaValueRestyle: {
    fontWeight: '700',
    color: AppPalette.text,
    fontSize: 15,
  },
  statsRowRestyle: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: 18,
    marginTop: 2,
  },
  statLabelRestyle: {
    fontSize: 15,
    color: AppPalette.text,
    fontWeight: '500',
    marginRight: 8,
  },
  statValueRestyle: {
    fontWeight: '700',
    color: AppPalette.success,
    fontSize: 15,
  },
  winningValueRestyle: {
    fontWeight: 'bold',
    color: '#FFD700',
    fontSize: 16,
  },
  payoutValueRestyle: {
    fontWeight: 'bold',
    color: AppPalette.primary,
    fontSize: 15,
  },
  dateButton: {
    padding: 12,
    paddingHorizontal: 20,
    borderRadius: 8,
    backgroundColor: AppPalette.primaryLight,
    borderWidth: 1,
    borderColor: AppPalette.primarySelected,
    elevation: 2,
  },
  headerTop: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  syncIndicator: {
    flexDirection: 'row',
    alignItems: 'center',
    marginLeft: 10,
  },
  syncText: {
    marginLeft: 5,
    fontSize: 12,
    color: AppPalette.mutedText,
  },
  errorText: {
    color: AppPalette.danger,
    fontSize: 12,
    marginTop: 5,
  },
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0, 0, 0, 0.5)',
    justifyContent: 'center',
    alignItems: 'center',
  },
  modalContent: {
    backgroundColor: AppPalette.surface,
    borderRadius: 10,
    padding: 20,
    width: '95%',
    maxWidth: 600,
    maxHeight: '90%',
    minHeight: '60%',
  },
  modalHeader: {
    borderBottomWidth: 1,
    borderBottomColor: AppPalette.borderLight,
    paddingBottom: 10,
  },
  modalHeaderText: {
    fontSize: 22,
    fontWeight: 'bold',
    color: AppPalette.text,
    textAlign: 'center',
    paddingVertical: 5,
  },
  modalBody: {
    flex: 1,
    paddingBottom: 20,
    marginBottom: 10,
  },
  detailRow: {
    flexDirection: 'row',
    marginBottom: 10,
    paddingVertical: 5,
    borderBottomWidth: 1,
    borderBottomColor: AppPalette.borderLight,
  },
  detailLabel: {
    flex: 1,
    fontWeight: '600',
    color: AppPalette.mutedText,
  },
  detailText: {
    flex: 2,
    color: AppPalette.text,
  },
  closeButton: {
    backgroundColor: AppPalette.primary,
    padding: 12,
    borderRadius: 8,
    alignItems: 'center',
  },
  closeButtonText: {
    color: AppPalette.surface,
    fontWeight: '600',
    fontSize: 16,
  },
  itemsList: {
    borderRadius: 8,
    backgroundColor: AppPalette.background,
    padding: 8,
  },
  itemDetailRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    paddingVertical: 8,
    paddingHorizontal: 10,
    borderBottomWidth: 1,
    borderBottomColor: AppPalette.borderLight,
    minHeight: 40,
  },
  itemNumber: {
    fontSize: 14,
    color: AppPalette.text,
    fontWeight: '500',
  },
  itemPrice: {
    fontSize: 14,
    color: AppPalette.primary,
    fontWeight: '600',
  },
  totalRow: {
    marginTop: 10,
    borderTopWidth: 2,
    borderTopColor: AppPalette.borderLight,
    paddingTop: 10,
  },
  totalLabel: {
    flex: 1,
    fontSize: 16,
    fontWeight: 'bold',
    color: AppPalette.text,
  },
  totalAmount: {
    flex: 2,
    fontSize: 16,
    fontWeight: 'bold',
    color: AppPalette.primary,
    textAlign: 'right',
  },
  container: {
    flex: 1,
    backgroundColor: AppPalette.background,
  },
  containerLandscape: {
    backgroundColor: AppPalette.background,
    paddingHorizontal: 8,
  },
  header: {
    fontSize: 18,
    fontWeight: 'bold',
    textAlign: 'center',
    color: AppPalette.text,
  },
  headerContainer: {
    backgroundColor: AppPalette.surface,
    paddingVertical: 8,
    paddingHorizontal: 12,
    borderBottomWidth: 1,
    borderBottomColor: AppPalette.borderLight,
  },
  headerContainerLandscape: {
    backgroundColor: AppPalette.surface,
    paddingVertical: 6,
    paddingHorizontal: 8,
    borderBottomWidth: 1,
    borderBottomColor: AppPalette.borderLight,
  },
  loadingContainer: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    backgroundColor: AppPalette.surface,
    width: '100%',
  },
  summaryContainer: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    backgroundColor: AppPalette.surface,
    padding: 12,
    marginBottom: 8,
    borderBottomWidth: 1,
    borderBottomColor: AppPalette.borderLight,
  },
  summaryText: {
    fontSize: 16,
    fontWeight: '600',
    color: AppPalette.text,
  },
  summaryHighlight: {
    fontSize: 16,
    fontWeight: 'bold',
    color: AppPalette.primary,
  },
  tableScrollView: {
    flex: 1, // Ensure the ScrollView expands
    flexGrow: 1,
    minHeight: 200, // Prevent collapse if empty
  },
  tableScrollViewLandscape: {
    flex: 1,
    flexGrow: 1,
    minHeight: 150, // Adjust for landscape
  },
  tableContent: {
    flexDirection: 'row',
    padding: 0,
  },
  column: {
    flex: 1,
    marginHorizontal: 1,
    marginBottom: 4,
    backgroundColor: AppPalette.surface,
    borderRadius: 6,
    overflow: 'hidden',
    borderWidth: 1,
    borderColor: AppPalette.borderLight,
    minWidth: 60,
    maxWidth: 85,
  },
  columnLandscape: {
    minWidth: 50,
    maxWidth: 70,
  },
  columnHeader: {
    paddingVertical: 2,
    backgroundColor: AppPalette.primaryLight,
    alignItems: 'center',
    borderBottomWidth: 1,
    borderBottomColor: AppPalette.primarySelected,
  },
  columnHeaderText: {
    fontSize: 16,
    fontWeight: 'bold',
    textAlign: 'center',
    color: AppPalette.primary,
  },
  itemsScrollContainer: {
    flex: 1, // Allows the inner list to scroll
  },
  itemsScrollContainerLandscape: {
    flex: 1,
  },
  itemsContainer: {
    flexDirection: 'column',
    alignItems: 'center',
    paddingVertical: 0,
    paddingHorizontal: 0,
  },
  itemContainer: {
    backgroundColor: AppPalette.surface,
    padding: 8,
    margin: 4,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: AppPalette.border,
    alignItems: 'center',
    justifyContent: 'center',
    minWidth: 70,
    elevation: 1,
  },
  itemNumberText: {
    fontSize: 20,
    fontWeight: 'bold',
    color: AppPalette.text,
    letterSpacing: 1,
  },
  winningItem: {
    backgroundColor: '#FFD700', // Gold for exact match
    borderColor: '#FFA500',
  },
  partialWinningItem: {
    backgroundColor: '#FFFFE0', // Light yellow for partial match
    borderColor: '#FFD700',
  },
  winningItemContainer: {
    backgroundColor: '#FFEB3B', // Yellow background for winning numbers
    borderRadius: 4,
    padding: 6,
    marginBottom: 4,
    borderWidth: 2,
    borderColor: '#FFC107', // Amber border for better visibility
  },
  itemText: {
    fontSize: 14,
    fontWeight: '500',
    color: AppPalette.text,
    textAlign: 'center',
  },
  itemSubText: {
    fontSize: 12,
    color: AppPalette.mutedText,
    marginTop: 2,
    textAlign: 'center',
  },
  columnFooter: {
    flexDirection: 'column',
    alignItems: 'center',
    paddingVertical: 6,
    backgroundColor: AppPalette.background,
    borderTopWidth: 1,
    borderTopColor: AppPalette.borderLight,
  },
  columnFooterText: {
    fontSize: 12,
    fontWeight: '600',
    color: AppPalette.text,
  },
  columnFooterCount: {
    fontSize: 11,
    color: AppPalette.mutedText,
  },
  itemsHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: 10,
    paddingVertical: 8,
    backgroundColor: AppPalette.background,
    borderRadius: 8,
  },
  itemsHeaderText: {
    fontSize: 16,
    fontWeight: 'bold',
    color: AppPalette.text,
  },
  itemsCount: {
    fontSize: 14,
    color: AppPalette.mutedText,
  },
  itemsListHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    paddingHorizontal: 15,
    paddingVertical: 8,
    backgroundColor: AppPalette.primaryLight,
    borderTopLeftRadius: 8,
    borderTopRightRadius: 8,
  },
  itemsListHeaderText: {
    fontSize: 14,
    fontWeight: '600',
    color: AppPalette.primary,
  },
  itemNumberContainer: {
    flex: 1,
    marginRight: 15,
  },
  tableListContainer: {
    backgroundColor: AppPalette.surface,
    borderRadius: 10,
    paddingBottom: 0, // remove bottom padding
    paddingTop: 8,
    elevation: 2,
    borderWidth: 1,
    borderColor: AppPalette.border,
    flex: 1,
  },
  tableTopRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: 16,
    paddingVertical: 8,
    borderBottomWidth: 1,
    borderBottomColor: AppPalette.borderLight,
    backgroundColor: AppPalette.background,
    borderTopLeftRadius: 10,
    borderTopRightRadius: 10,
  },
  tableTopCell: {
    fontSize: 15,
    fontWeight: '600',
    color: AppPalette.primary,
  },
  tableBottomRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: 16,
    paddingVertical: 10,
    borderTopWidth: 1,
    borderTopColor: AppPalette.borderLight,
    backgroundColor: AppPalette.background,
    borderBottomLeftRadius: 10,
    borderBottomRightRadius: 10,
  },
  infoRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: 16,
    paddingVertical: 8,
    borderBottomWidth: 1,
    borderBottomColor: AppPalette.borderLight,
    backgroundColor: AppPalette.background,
  },
  infoRowNoMargin: {
    borderBottomWidth: 0, // no border at the bottom
    borderBottomLeftRadius: 0,
    borderBottomRightRadius: 0,
    paddingBottom: 0,
  },
  infoCell: {
    fontSize: 15,
    fontWeight: '600',
    color: AppPalette.primary,
    flex: 1,
    textAlign: 'center',
  },
  headerTopLandscape: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  dateButtonLandscape: {
    padding: 8,
    paddingHorizontal: 16,
    borderRadius: 6,
  },
  headerLandscape: {
    fontSize: 16,
    fontWeight: 'bold',
    textAlign: 'center',
    color: AppPalette.text,
  },
  syncIndicatorLandscape: {
    flexDirection: 'row',
    alignItems: 'center',
    marginLeft: 8,
  },
  syncTextLandscape: {
    marginLeft: 4,
    fontSize: 11,
    color: AppPalette.mutedText,
  },
  errorTextLandscape: {
    color: AppPalette.danger,
    fontSize: 11,
    marginTop: 4,
  },
  tableListContainerLandscape: {
    backgroundColor: AppPalette.surface,
    borderRadius: 8,
    paddingBottom: 0,
    paddingTop: 6,
    elevation: 2,
    borderWidth: 1,
    borderColor: AppPalette.border,
    flex: 1,
  },
  infoBlockCompact: {
    backgroundColor: AppPalette.surface,
    borderRadius: 8,
    paddingVertical: 6,
    paddingHorizontal: 8,
    marginVertical: 4,
    marginHorizontal: 2,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.08,
    shadowRadius: 6,
    elevation: 2,
    borderWidth: 1,
    borderColor: AppPalette.primaryLight,
  },
  infoBlockCompactLandscape: {
    paddingVertical: 4,
    paddingHorizontal: 6,
    marginVertical: 2,
  },
  infoBlockCompactWideLandscape: {
    paddingVertical: 6,
    paddingHorizontal: 10,
    marginVertical: 4,
    marginHorizontal: 0,
  },
  infoHeaderRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 4,
  },
  infoHeaderRowLandscape: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 3,
  },
  dateText: {
    fontSize: 16,
    fontWeight: 'bold',
    color: AppPalette.primaryDark,
    textTransform: 'capitalize',
    flexShrink: 1,
  },
  dateTextLandscape: {
    fontSize: 14,
    fontWeight: 'bold',
    color: AppPalette.primaryDark,
    textTransform: 'capitalize',
    flexShrink: 1,
  },
  metaGroup: {
    flexDirection: 'row',
    gap: 12,
    alignItems: 'center',
  },
  metaGroupLandscape: {
    flexDirection: 'row',
    gap: 8,
    alignItems: 'center',
  },
  metaLabel: {
    fontSize: 13,
    color: AppPalette.primary,
    fontWeight: '500',
  },
  metaLabelLandscape: {
    fontSize: 11,
    color: AppPalette.primary,
    fontWeight: '500',
  },
  statsRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: 8,
    marginTop: 2,
  },
  statsRowLandscape: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: 6,
    marginTop: 1,
  },
  statLabel: {
    fontSize: 12,
    color: AppPalette.text,
    fontWeight: '500',
  },
  statLabelLandscape: {
    fontSize: 10,
    color: AppPalette.text,
    fontWeight: '500',
  },
  priceDistributionContainer: {
    flex: 1,
  },
  columnWideLandscape: {
    minWidth: 60,
    maxWidth: 85,
  },
  columnHeaderLandscape: {
    paddingVertical: 1,
    backgroundColor: AppPalette.primaryLight,
    alignItems: 'center',
    borderBottomWidth: 1,
    borderBottomColor: AppPalette.primarySelected,
  },
  columnHeaderTextLandscape: {
    fontSize: 14,
    fontWeight: 'bold',
    textAlign: 'center',
    color: AppPalette.primary,
  },
  columnFooterLandscape: {
    flexDirection: 'column',
    alignItems: 'center',
    paddingVertical: 4,
    backgroundColor: AppPalette.background,
    borderTopWidth: 1,
    borderTopColor: AppPalette.borderLight,
  },
  columnFooterTextLandscape: {
    fontSize: 11,
    fontWeight: '600',
    color: AppPalette.text,
  },
  columnFooterCountLandscape: {
    fontSize: 10,
    color: AppPalette.mutedText,
  },
  infoBlock: {
    backgroundColor: AppPalette.primaryLight,
    borderWidth: 1,
    borderColor: AppPalette.primarySelected,
    borderRadius: 8,
    marginBottom: 0,
    paddingVertical: 0,
    paddingHorizontal: 0,
  },
});

export default PriceDistribution;
