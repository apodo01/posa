import { DateTimeHeader } from '@/components/DateTimeHeader';
import { Toast } from '@/components/Toast';
import { useOrientation } from '@/hooks/useOrientation';
import { createTicketTimestamp, formatTicketDate, Ticket } from '@/models/Ticket';
import { createEmptyTicketUsers } from '@/models/ticketusers';
import { authStore } from '@/services/auth/store';
import { createTicketQrPayload } from '@/services/qrService';
import { broadcastService } from '@/services/broadcastService';
import { AppPalette } from '@/constants/Colors';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useLocalSearchParams } from 'expo-router';
import React, { useEffect, useRef, useState } from 'react';
import { Alert, StyleSheet, Text, TouchableOpacity, useWindowDimensions, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import * as Print from 'expo-print';
import * as FileSystem from 'expo-file-system/legacy';
import * as Sharing from 'expo-sharing';

const UI_COLORS = AppPalette;

export default function HomeScreen() {
  // Get current orientation
  const orientation = useOrientation();
  const { width } = useWindowDimensions();
  const { ticket, ticketId, prefillItems } = useLocalSearchParams();

  // State to track if we're modifying an existing ticket
  const [modifyingTicket, setModifyingTicket] = useState<Ticket | null>(null);

  // State to track if prefillItems is active (for 3awdom cancel button)
  const [isPrefillActive, setIsPrefillActive] = useState<boolean>(false);

  // State for ticket to print
  const [printingTicket, setPrintingTicket] = useState<Ticket | null>(null);



  // ViewShot ref for PDF printing fallback
  const viewRef = useRef<any>(null);




  // Table state: 2 rows (numbers, prices), 8 columns
  const [table, setTable] = useState<string[][]>([
    Array(10).fill(''), // Numbers row
    Array(10).fill(''), // Prices row
  ]);
  const [selectedCell, setSelectedCell] = useState<{ row: number; col: number } | null>(null);
  const [currentInput, setCurrentInput] = useState('');
  const [toastVisible, setToastVisible] = useState(false);
  const [toastMessage, setToastMessage] = useState('');
  const [runningTotal, setRunningTotal] = useState(0);

  // Effect to handle printing when printingTicket is set
  useEffect(() => {
    const handlePrinting = async () => {
      if (printingTicket && viewRef.current) {
        try {
          console.log('[Printing] Starting ticket print process...');

          // Capture the ViewShot as an image URI
          // We know viewRef.current exists due to the outer condition check
          const viewShotRef = viewRef.current as any;
          if (!viewShotRef.capture) {
            throw new Error('ViewShot capture method not available');
          }
          const imageUri = await viewShotRef.capture();

          // Generate thermal printer HTML (58mm width for standard thermal paper)
          const htmlContent = `
            <!DOCTYPE html>
            <html>
              <head>
                <meta charset="utf-8">
                <title>Ticket ${printingTicket.ticketId}</title>
                <style>
                  @page {
                    size: 58mm auto;
                    margin: 0;
                  }
                  body {
                    font-family: 'Courier New', 'Courier', monospace;
                    margin: 0;
                    padding: 2mm;
                    width: 52mm; /* Usable width minus margins */
                    font-size: 8px;
                    line-height: 1.2;
                    color: #000;
                    background: white;
                  }
                  .ticket-container {
                    width: 100%;
                    background: white;
                  }
                  .header-row {
                    text-align: center;
                    margin-bottom: 1mm;
                  }
                  .date-bold {
                    font-weight: bold;
                    font-size: 9px;
                  }
                  .ticket-id {
                    font-size: 7px;
                    margin-bottom: 1mm;
                  }
                  .separator {
                    height: 0.5px;
                    background-color: #000;
                    margin: 1mm 0;
                  }
                  .item-row {
                    display: flex;
                    justify-content: space-between;
                    margin: 0.5mm 0;
                    font-size: 8px;
                  }
                  .numbers {
                    font-weight: normal;
                  }
                  .price {
                    font-weight: bold;
                  }
                  .total-row {
                    margin-top: 1mm;
                    padding-top: 1mm;
                    border-top: 0.5px solid #000;
                    font-weight: bold;
                    font-size: 9px;
                    text-align: right;
                  }
                  .footer-row {
                    margin-top: 2mm;
                    display: flex;
                    justify-content: space-between;
                    align-items: flex-end;
                  }
                  .qr-container {
                    flex: 1;
                  }
                  .qr-container img {
                    width: 20mm;
                    height: 20mm;
                    border: 0.5px solid #000;
                  }
                  .contact-container {
                    flex: 1;
                    text-align: right;
                    font-size: 7px;
                    line-height: 1.1;
                  }
                  .footer-text {
                    font-size: 6px;
                    text-align: center;
                    margin-top: 1mm;
                  }
                </style>
              </head>
              <body>
                <div class="ticket-container">
                  <div class="header-row">
                    <div class="date-bold">${formatTicketDate(printingTicket.date)}, ${printingTicket.time}</div>
                    <div class="ticket-id">Ticket ID: ${printingTicket.ticketId}</div>
                  </div>
                  <div class="separator"></div>

                  ${printingTicket.items?.map(item => `
                    <div class="item-row">
                      <span class="numbers">${item.number}</span>
                      <span class="price">${item.price}DH</span>
                    </div>
                  `).join('') || printingTicket.numbers?.map((num, idx) => `
                    <div class="item-row">
                      <span class="numbers">${num}</span>
                      <span class="price">${printingTicket.prices?.[idx] || '0'}DH</span>
                    </div>
                  `).join('')}

                  <div class="total-row">
                    TOTAL: ${printingTicket.total} DH
                  </div>

                  <div class="footer-row">
                    <div class="qr-container">
                      <img src="${imageUri}" alt="QR Code" />
                    </div>
                    <div class="contact-container">
                      <div>${printingTicket.userName || 'Miramar'}</div>
                      <div>Code: ${printingTicket.code || '001'}</div>
                      <div>${printingTicket.phone || '0671902301'}</div>
                    </div>
                  </div>

                  <div class="footer-text">
                    Thank you for your business!
                  </div>
                </div>
              </body>
            </html>
          `;

          // Generate PDF for preview/validation
          const { uri: pdfUri } = await Print.printToFileAsync({
            html: htmlContent,
            base64: false
          });

          console.log('[Printing] PDF generated at:', pdfUri);

          // Show preview options instead of direct printing
          Alert.alert(
            'Ticket Preview',
            'Choose how to view the ticket:',
            [
              {
                text: 'Print PDF',
                onPress: async () => {
                  try {
                    await Print.printAsync({
                      uri: pdfUri,
                    });
                    console.log('[Printing] PDF sent to printer');
                  } catch (error) {
                    console.error('[Printing] PDF print failed:', error);
                    Alert.alert('Print Error', 'Failed to print PDF. Please try again.');
                  }
                }
              },
              {
                text: 'Share PDF',
                onPress: async () => {
                  try {
                    if (await Sharing.isAvailableAsync()) {
                      await Sharing.shareAsync(pdfUri, {
                        mimeType: 'application/pdf',
                        dialogTitle: `Ticket ${printingTicket.ticketId}`,
                      });
                    } else {
                      Alert.alert('Share Error', 'Sharing is not available on this device');
                    }
                  } catch (error) {
                    console.error('[Printing] Share failed:', error);
                    Alert.alert('Share Error', 'Failed to share PDF. Please try again.');
                  }
                }
              },
              {
                text: 'Generate ESC/POS',
                onPress: async () => {
                  try {
                    // Generate ESC/POS commands for thermal printer
                    const escPosCommands = generateESCPOSCommands(printingTicket, imageUri);
                    console.log('[ESC/POS] Generated commands for thermal printer');
                    console.log('ESC/POS Commands Preview:');
                    console.log(escPosCommands.substring(0, 200) + '...');
                    console.log('Full ESC/POS Commands (copy for thermal printer testing):');
                    console.log(escPosCommands);

                    Alert.alert(
                      'ESC/POS Generated',
                      'ESC/POS commands generated and logged to console.\n\nYou can copy these commands from the console and test them on your thermal printer when you get it.\n\nThe commands are also saved in the console logs for reference.',
                      [{ text: 'OK' }]
                    );
                  } catch (error) {
                    console.error('[ESC/POS] Generation failed:', error);
                    Alert.alert('ESC/POS Error', 'Failed to generate thermal printer commands.');
                  }
                }
              },
              {
                text: 'Cancel',
                style: 'cancel',
                onPress: () => {
                  // Clean up the generated PDF file
                  FileSystem.deleteAsync(pdfUri, { idempotent: true });
                }
              }
            ]
          );

          // Clean up the PDF file after showing options
          setTimeout(() => {
            FileSystem.deleteAsync(pdfUri, { idempotent: true }).catch(() => {});
          }, 60000); // Clean up after 1 minute

        } catch (error) {
          console.error('[Printing] Print process failed:', error);
          Alert.alert('Print Error', 'Failed to generate PDF. Please try again.');
        } finally {
          // Clear the printing ticket state
          setPrintingTicket(null);
        }
      }
    };

    handlePrinting();
  }, [printingTicket]);

  // Generate ESC/POS commands for thermal printer
  const generateESCPOSCommands = (ticket: Ticket, qrImageUri: string): string => {
    // ESC/POS command constants
    const ESC = '\x1b';
    const GS = '\x1d';
    const CUT = '\x1d\x56\x42\x00'; // Full cut

    let commands = '';

    // Initialize printer
    commands += ESC + '@'; // Initialize
    commands += ESC + 'a1'; // Center alignment

    // Header
    commands += '=============================\n';
    commands += `TICKET: ${ticket.ticketId}\n`;
    commands += `${formatTicketDate(ticket.date)} ${ticket.time}\n`;
    commands += '=============================\n';

    // Items
    if (ticket.items && ticket.items.length > 0) {
      ticket.items.forEach(item => {
        commands += `${item.number.padStart(8)} ${item.price.toFixed(2).padStart(8)}DH\n`;
      });
    } else if (ticket.numbers && ticket.prices) {
      ticket.numbers.forEach((num, idx) => {
        const price = ticket.prices[idx] || '0';
        commands += `${num.padStart(8)} ${price.padStart(8)}DH\n`;
      });
    }

    // Total
    commands += '-----------------------------\n';
    commands += `TOTAL: ${ticket.total} DH`.padStart(25) + '\n';
    commands += '=============================\n';

    // Footer
    commands += `Customer: ${ticket.userName || 'N/A'}\n`;
    commands += `Code: ${ticket.code || 'N/A'}\n`;
    commands += `Phone: ${ticket.phone || 'N/A'}\n`;
    commands += '\n';
    commands += 'Thank you for your business!\n';

    // Note about QR code (since we can't embed images in text commands easily)
    commands += '\n[QR Code would be here in image format]\n';

    // Cut paper
    commands += CUT;

    return commands;
  };
  
  // Check for params to prefill table
  useEffect(() => {
    const doPrefill = async () => {
      // Highest priority: prefillItems (items only, new ticket flow)
      if (prefillItems) {
        try {
          const parsed = JSON.parse(Array.isArray(prefillItems) ? prefillItems[0] : prefillItems) as Array<{ number: string; price: number }>;
          const newTable = [Array(10).fill(''), Array(10).fill('')];
          parsed.slice(0, 10).forEach((it, idx) => {
            newTable[0][idx] = (it?.number ?? '').toString();
            const p = Number(it?.price);
            newTable[1][idx] = isNaN(p) ? '' : p.toString();
          });
          setTable(newTable);
          // Ensure we are creating a brand new ticket
          setModifyingTicket(null);
          setIsPrefillActive(true); // Mark prefill as active for cancel button
          setSelectedCell({ row: 0, col: 0 });
          setCurrentInput('');
          return;
        } catch (e) {
          console.error('Error parsing prefillItems param:', e);
        }
      }

      // Next priority: ticketId (edit an existing saved ticket)
      if (ticketId) {
        try {
          const { ticketRepository } = await import('@/data/ticketRepository');
          const id = Array.isArray(ticketId) ? ticketId[0] : ticketId;
          const existing = await ticketRepository.getTicketById(id as string);
          if (existing) {
            setModifyingTicket(existing);
            const newTable = [Array(10).fill(''), Array(10).fill('')];
            if (existing.items && existing.items.length > 0) {
              existing.items.forEach((item, index) => {
                if (index < 10) {
                  newTable[0][index] = item.number;
                  newTable[1][index] = item.price.toString();
                }
              });
            } else {
              (existing.numbers || []).forEach((num, index) => {
                if (index < 10) newTable[0][index] = num;
              });
              (existing.prices || []).forEach((price, index) => {
                if (index < 10) newTable[1][index] = price;
              });
            }
            setTable(newTable);
            setSelectedCell({ row: 0, col: 0 });
            setCurrentInput('');
            return;
          }
        } catch (e) {
          console.error('Failed loading ticket by ID:', e);
        }
      }

      // Fallback: full ticket param (edit-like prefill)
      if (ticket) {
        try {
          const ticketData: Ticket = JSON.parse(Array.isArray(ticket) ? ticket[0] : ticket);
          setModifyingTicket(ticketData);
          const newTable = [Array(10).fill(''), Array(10).fill('')];
          if (ticketData.items && ticketData.items.length > 0) {
            ticketData.items.forEach((item, index) => {
              if (index < 10) {
                newTable[0][index] = item.number;
                newTable[1][index] = item.price.toString();
              }
            });
          } else {
            (ticketData.numbers || []).forEach((num, index) => {
              if (index < 10) newTable[0][index] = num;
            });
            (ticketData.prices || []).forEach((price, index) => {
              if (index < 10) newTable[1][index] = price;
            });
          }
          setTable(newTable);
        } catch (error) {
          console.error('Error parsing ticket data:', error);
        }
      }

      // Default: reset selection/input
      setSelectedCell({ row: 0, col: 0 });
      setCurrentInput('');
    };

    doPrefill();
  }, [ticket, ticketId, prefillItems]);

  // One-time migration to restore older tickets into the visible list
  useEffect(() => {
    (async () => {
      try {
        const { ticketRepository } = await import('@/data/ticketRepository');
        const res = await ticketRepository.migrateTickets();
        if (res.migrated > 0) {
          console.log(`Migrated ${res.migrated} tickets (total now ${res.total}).`);
        } else {
          console.log('No ticket migration needed.');
        }
      } catch (e) {
        console.log('Migration skipped/failed:', e);
      }
    })();
  }, []);

  // Load running total from storage
  useEffect(() => {
    const loadRunningTotal = async () => {
      try {
        const stored = await AsyncStorage.getItem('runningTotal');
        if (stored) {
          setRunningTotal(parseFloat(stored) || 0);
        }
      } catch (e) {
        console.error('Failed to load running total:', e);
      }
    };
    loadRunningTotal();
  }, []);


  // Handle cell selection
  const handleCellPress = (row: number, col: number) => {
    // Format the previously selected cell before moving to the new one
    if (selectedCell) {
      const { row: prevRow, col: prevCol } = selectedCell;
      const prevValue = table[prevRow][prevCol];

      // Auto-format '2' to '200' in the number row when user leaves the cell
      if (prevRow === 0 && prevValue === '2') {
        setTable(prev => {
          const newTable = [...prev.map(r => [...r])];
          newTable[prevRow][prevCol] = '200';
          return newTable;
        });
      }
    }

    setSelectedCell({ row, col });
    setCurrentInput(table[row][col] || '');
  };
  
  // Handle keypad input
  const handleNumberPress = (num: string) => {
    if (!selectedCell) return;

    const currentValue = table[selectedCell.row][selectedCell.col] || '';
    let newInput = currentValue + num;

    // Price row (row 1): Handle decimal input
    if (selectedCell.row === 1) {
      // Block multiple decimals (e.g., "2.5.5")
      if (num === '.' && currentValue.includes('.')) return;

      // Block >1 decimal places (e.g., "2.55")
      if (currentValue.includes('.')) {
        const decimalPart = currentValue.split('.')[1];
        if (decimalPart.length >= 1) return;
      }
    }

    // Number row (row 0): Special validation logic
    if (selectedCell.row === 0) {
      // Block "." input
      if (num === '.') return;
      
      // If cell is empty, check first digit rules
      if (currentValue === '') {
        // If starting with 2, autocomplete to 200 and move to next cell
        if (num === '2') {
          setCurrentInput('200');
          setTable(prev => {
            const newTable = prev.map(r => [...r]);
            newTable[selectedCell.row][selectedCell.col] = '200';
            return newTable;
          });
          
          // Auto-advance to next cell in row 0
          const nextCol = selectedCell.col + 1;
          if (nextCol < 10) {
            setSelectedCell({ row: 0, col: nextCol });
            setCurrentInput(table[0][nextCol] || '');
          }
          return;
        }
        
        // Allow numbers starting with 0 or 1
        if (num === '0' || num === '1') {
          newInput = num;
        } else {
          // Block all other starting digits (3, 4, 5, 6, 7, 8, 9)
          return;
        }
      } else {
        // If we already have input, limit to 3 digits
        if (currentValue.length >= 3) return;
        
        // Check if this completes a 3-digit number
        if (newInput.length === 3) {
          // Validate that it's a proper 3-digit number starting with 0 or 1
          const firstDigit = newInput[0];
          if (firstDigit !== '0' && firstDigit !== '1') {
            return; // Invalid number, don't update
          }
          
          // Valid 3-digit number, update and auto-advance
          setCurrentInput(newInput);
          setTable(prev => {
            const newTable = prev.map(r => [...r]);
            newTable[selectedCell.row][selectedCell.col] = newInput;
            return newTable;
          });
          
          // Auto-advance to next cell in row 0
          const nextCol = selectedCell.col + 1;
          if (nextCol < 10) {
            setSelectedCell({ row: 0, col: nextCol });
            setCurrentInput(table[0][nextCol] || '');
          }
          return;
        }
      }
    }

    setCurrentInput(newInput);
    setTable(prev => {
      const newTable = prev.map(r => [...r]);
      newTable[selectedCell.row][selectedCell.col] = newInput;
      return newTable;
    });
  };

  const liveDebounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);
useEffect(() => {
  if (liveDebounceRef.current) clearTimeout(liveDebounceRef.current);
  const snapshot = table.map(r => [...r]);

  liveDebounceRef.current = setTimeout(() => {
    try {
      const items = snapshot[0].map((num, idx) => {
        const number = String(num ?? '').trim();
        const rawPrice = snapshot[1][idx];
        const price = parseFloat((rawPrice || '').toString());
        const numberValid = /^(\d){3}$/.test(number);
        const priceValid = !isNaN(price) && price > 0;

        return {
          number,
          price: priceValid ? price : NaN, // keep placeholder
          isComplete: numberValid && priceValid,
        };
      });

      broadcastService.publish({
        type: 'liveInput',
        items,
        at: Date.now(),
      }).catch(() => {});
    } catch {}
  }, 50);

  return () => {
    if (liveDebounceRef.current) clearTimeout(liveDebounceRef.current);
  };
}, [table]);



  // Handle delete
  const handleDelete = () => {
    if (selectedCell) {
      const newInput = currentInput.slice(0, -1);
      setCurrentInput(newInput);
      
      setTable(prev => {
        const newTable = prev.map(arr => [...arr]);
        newTable[selectedCell.row][selectedCell.col] = newInput;
        return newTable;
      });
    }
  };

  const handleBulkAdd = (startCol: number, type: 'sequential' | 'step') => {
    const startValue = table[0][startCol];
    const startNumber = parseInt(startValue, 10);

    // Additional validation
    if (isNaN(startNumber) || !/^\d{3}$/.test(startValue)) {
      setToastMessage('Start cell must contain a valid 3-digit number.');
      setToastVisible(true);
      return;
    }

    setTable(prev => {
      const newTable = prev.map(r => [...r]);
      let currentNumber = startNumber;
      const step = type === 'sequential' ? 1 : 10;

      for (let col = startCol + 1; col < 10; col++) {
        currentNumber += step;
        if (currentNumber > 200) {
          break; // Stop if we exceed 200
        }
        // Format to 3 digits with leading zeros
        newTable[0][col] = currentNumber.toString().padStart(3, '0');
        // Clear corresponding price cell
        newTable[1][col] = '';
      }
      return newTable;
    });

    setToastMessage('Numbers added successfully!');
    setToastVisible(true);
  };

  const handleCellLongPress = (row: number, col: number) => {
    // Only for number cells (row 0) that have a valid 3-digit number
    if (row !== 0 || !table[row][col] || !/^\d{3}$/.test(table[row][col])) {
      return;
    }

    Alert.alert(
      'Bulk Add Options',
      `Start filling from number ${table[row][col]}?`,
      [
        {
          text: 'Fill Sequentially (e.g., 020, 021, 022...)',
          onPress: () => handleBulkAdd(col, 'sequential'),
        },
        {
          text: 'Fill by Tens (e.g., 020, 030, 040...)',
          onPress: () => handleBulkAdd(col, 'step'),
        },
        { text: 'Cancel', style: 'cancel' },
      ],
      { cancelable: true }
    );
  };

  // Calculate total of price row - only count prices that have corresponding numbers
  const calculateTotal = () => {
    return table[1].reduce((sum, price, index) => {
      // Only include price in total if both number and price are filled
      if (table[0][index].trim() !== '' && price.trim() !== '') {
        return sum + parseFloat(price || '0');
      }
      return sum;
    }, 0).toFixed(2);
  };

 

  // Check if the form has valid input - both number and price must be filled, and number must be exactly 3 digits
  const hasValidInput = () => {
  // Check if at least one row has both number and price filled, and number is exactly 3 digits
  return table[0].some((num, index) =>
    num.trim() !== '' && /^\d{3}$/.test(num.trim()) && table[1][index].trim() !== ''
  );
};
const isValidCell = (row: number, col: number) => {
  const value = table[row][col].trim();

  // Price row (row 1): Allows integers (5) or 1-decimal numbers (5.0, 2.5)
  if (row === 1) {
    if (value === '') return true; // Empty is valid (but not for submission)
    return /^\d+(\.\d)?$/.test(value) || /^\d+$/.test(value); // Allows "5" or "5.0"
  }

  // Number row (row 0): Must be 3 digits, auto-formats "2" → "200"
  if (row === 0) {
    // An empty value is valid. Only non-empty values are checked for 3-digit format.
    if (value === '') return true;
    return /^\d{3}$/.test(value);
  }

  return true; // Default to valid for any other case
};
  // Print (store ticket) handler
  const handlePrint = async () => {
    if (hasValidInput()) {
      const tableWithAutofill = table.map(r => [...r]);
      let lastPrice = '';

      // Find the last non-empty price in the entire table
      for (let i = tableWithAutofill[1].length - 1; i >= 0; i--) {
        if (tableWithAutofill[1][i] && tableWithAutofill[1][i].trim() !== '') {
          lastPrice = tableWithAutofill[1][i];
          break;
        }
      }

      let didAutofill = false;
      // If a price was found, autofill empty price cells that have a number
      if (lastPrice) {
        for (let i = 0; i < tableWithAutofill[0].length; i++) {
          const hasNumber = tableWithAutofill[0][i] && tableWithAutofill[0][i].trim() !== '';
          const hasPrice = tableWithAutofill[1][i] && tableWithAutofill[1][i].trim() !== '';
          if (hasNumber && !hasPrice) {
            tableWithAutofill[1][i] = lastPrice;
            didAutofill = true;
          }
        }
      }
      
      // If we autofilled, update the UI state to reflect the changes
      if (didAutofill) {
        setTable(tableWithAutofill);
      }

      const now = new Date();

      // Use the potentially autofilled table for ticket creation
      // Create items array from table data, preserving the original order
      const items: {number: string, price: number}[] = [];
      for (let i = 0; i < tableWithAutofill[0].length; i++) {
        const number = tableWithAutofill[0][i] || '';
        const price = parseFloat(tableWithAutofill[1][i] || '0');
        if (number.trim() !== '' || price > 0) {
          items.push({ number, price });
        }
      }

      const ticketTimestamp = modifyingTicket ? now.getTime() : createTicketTimestamp();
      const ticketDate = new Date(ticketTimestamp);
      // Sundays have no ticketing day; assign Sunday tickets to the next Monday.
      if (ticketDate.getDay() === 0) {
        ticketDate.setDate(ticketDate.getDate() + 1);
      }
      const ticketId = modifyingTicket ? modifyingTicket.ticketId : String(ticketTimestamp);

      // Calculate total from items array to ensure consistency
      const total = items.reduce((sum, item) => sum + item.price, 0).toFixed(2);

        // Check if total is 100 DH or more
    const totalAmount = parseFloat(total);
    if (totalAmount >= 100) {
      // Show confirmation alert
      const shouldProceed = await new Promise<boolean>((resolve) => {
        Alert.alert(
          'High Amount Confirmation',
          `The total amount is ${total} DH. Are you sure you want to proceed?`,
          [
            {
              text: 'Cancel',
              style: 'cancel',
              onPress: () => resolve(false)
            },
            {
              text: 'Yes, Proceed',
              onPress: () => resolve(true)
            }
          ],
          { cancelable: true }
        );
      });

      // If user cancels, stop the print process
      if (!shouldProceed) {
        return;
      }
    }

      // Determine role-based defaults for userName/phone/code
      let prefill = { userName: '', phone: '', code: '' };
      try {
        const session = authStore.getSession();
        if (session?.role === 'user') {
          const base = await createEmptyTicketUsers();
          prefill.userName = base.userName || '';
          prefill.phone = base.phone || '';
          prefill.code = base.code || '';
        }
      } catch {}

      // Helper to get local date string YYYY-MM-DD from a Date object
      const getLocalDateString = (date: Date): string => {
        const year = date.getFullYear();
        const month = (date.getMonth() + 1).toString().padStart(2, '0');
        const day = date.getDate().toString().padStart(2, '0');
        return `${year}-${month}-${day}`;
      };

      const ticket: Ticket = {
        ticketId: ticketId,
        date: getLocalDateString(ticketDate), // Use current date for ticket creation
        time: ticketDate.toLocaleTimeString(),
        // Items array is the source of truth, numbers and prices are kept for backward compatibility
        items: items,
        // Derive numbers and prices from items to ensure consistency
        numbers: items.map(item => item.number),
        prices: items.map(item => item.price.toString()),
        total: total,
        timestamp: ticketTimestamp,
        userName: modifyingTicket?.userName || prefill.userName || '',
        phone: modifyingTicket?.phone || prefill.phone || '',
        code: modifyingTicket?.code || prefill.code || ''
      };
      
      try {
        const { ticketRepository } = await import('@/data/ticketRepository');
        
        let savedTicket: Ticket;
        if (modifyingTicket) {
          savedTicket = await ticketRepository.updateTicket(ticket);
          setToastMessage('Ticket updated successfully!');
        } else {
          savedTicket = await ticketRepository.createTicket(ticket);
          setToastMessage('Ticket created successfully!');
        }

        // Update running total
        const newTotal = runningTotal + parseFloat(total);
        setRunningTotal(newTotal);
        await AsyncStorage.setItem('runningTotal', newTotal.toString());

        // Store QR payload for this ticket (non-invasive, does not change existing logic)
        try {
          await AsyncStorage.setItem(`qr:${savedTicket.ticketId}`, createTicketQrPayload(savedTicket));
        } catch (e) {
          // Silent fail; do not affect existing behavior
          console.warn('Failed to store QR payload', e);
        }
        setTable([Array(10).fill(''), Array(10).fill('')]);
        setSelectedCell({ row: 0, col: 0 });
        setCurrentInput('');
        setModifyingTicket(null);
        setToastVisible(true);

        // Print the ticket using PDF printing
        setPrintingTicket(savedTicket);
      } catch (error) {
        console.error('Failed to save ticket:', error);
        setToastMessage('Failed to save ticket. Please try again.');
        setToastVisible(true);
      }
    }
  };

  const clearRunningTotal = async () => {
    setRunningTotal(0);
    await AsyncStorage.setItem('runningTotal', '0');
  };

  const clearTableInput = () => {
    setTable([Array(10).fill(''), Array(10).fill('')]);
    setSelectedCell({ row: 0, col: 0 });
    setCurrentInput('');
    setModifyingTicket(null);
    setIsPrefillActive(false);
  };

  const isLandscape = orientation === 'landscape';
  const isWideLandscape = orientation === 'landscape' && width > 1000;

  const renderTotalActionRow = () => (
    <View style={[styles.totalActionsRow, isLandscape && styles.landscapeTotalActionsRow]}>
      <View style={styles.totalPrintZone}>
        <View style={styles.totalSummary}>
          <Text style={styles.compactTotalLabel}>Total</Text>
          <Text style={styles.compactTotalValue}>{calculateTotal()} DH</Text>
        </View>
        <View style={styles.ticketActionButtons}>
          {(modifyingTicket || isPrefillActive) && (
            <TouchableOpacity
              style={[styles.printButton, styles.compactActionButton, styles.cancelButton]}
              onPress={() => {
                setModifyingTicket(null);
                setTable([Array(10).fill(''), Array(10).fill('')]);
                setSelectedCell(null);
                setCurrentInput('');
                setIsPrefillActive(false);
              }}
            >
              <Text style={[styles.printButtonText, styles.compactActionText]}>Cancel</Text>
            </TouchableOpacity>
          )}
          <TouchableOpacity
            style={[
              styles.printButton,
              styles.compactActionButton,
              !hasValidInput() && styles.disabledButton,
            ]}
            onPress={handlePrint}
            disabled={!hasValidInput()}
          >
            <Text style={[
              styles.printButtonText,
              styles.compactActionText,
              !hasValidInput() && styles.disabledButtonText,
            ]}>
              {modifyingTicket ? 'Save' : 'Print'}
            </Text>
          </TouchableOpacity>
        </View>
      </View>
      <View style={styles.clearActionGroup}>
        <TouchableOpacity
          style={styles.clearRunningTotalButton}
          onPress={clearRunningTotal}
          accessibilityLabel={`Clear running total, currently ${runningTotal.toFixed(2)} DH`}
        >
          <Text style={styles.clearRunningTotalLabel}>Clear Total</Text>
          <Text style={styles.clearRunningTotalValue}>{runningTotal.toFixed(2)} DH</Text>
        </TouchableOpacity>
        <TouchableOpacity
          style={[
            styles.clearTableButton,
            !table.some(row => row.some(value => value.trim())) && !modifyingTicket && !isPrefillActive && styles.clearTableButtonDisabled,
          ]}
          onPress={clearTableInput}
          disabled={!table.some(row => row.some(value => value.trim())) && !modifyingTicket && !isPrefillActive}
          accessibilityLabel="Clear entered numbers and prices"
        >
          <Text style={styles.clearTableLabel}>Clear{ '\n' }Table</Text>
        </TouchableOpacity>
      </View>
    </View>
  );

  return (
    <SafeAreaView style={[styles.container, isLandscape && styles.containerLandscape]} edges={['top', 'left', 'right']}>
      {/* Portrait layout */}
      {!isLandscape && (
        <>
          <DateTimeHeader />
          {modifyingTicket && (
            <View style={styles.modificationBanner}>
              <Text style={styles.modificationText}>Modifying Ticket: {modifyingTicket.ticketId}</Text>
            </View>
          )}
          <View style={styles.displayContainer}>
            {/* Table */}
            <View style={styles.tableSheet}>
              <View style={styles.tableRowSheet}>
                <Text style={styles.tableHeaderCell}>#</Text>
                <Text style={styles.tableHeaderCell}>Number</Text>
                <Text style={styles.tableHeaderCell}>Price</Text>
              </View>
              {[...Array(10)].map((_, rowIdx) => (
                <View key={rowIdx} style={styles.tableRowSheet}>
                  <Text style={styles.tableLabelCell}>{rowIdx + 1}</Text>
                  {[0, 1].map(col => (
                    <TouchableOpacity
                      key={col}
                      style={[
                        styles.tableCell,
                        selectedCell && selectedCell.row === col && selectedCell.col === rowIdx && styles.selectedCell,
                        !isValidCell(col, rowIdx) && styles.invalidCell,
                      ]}
                      onPress={() => handleCellPress(col, rowIdx)}
                      onLongPress={() => handleCellLongPress(col, rowIdx)}
                    >
                      <Text style={[styles.tableCellText, !isValidCell(col, rowIdx) && styles.invalidCellText]}>
                        {table[col][rowIdx]}
                      </Text>
                      {!isValidCell(col, rowIdx) && <Text style={styles.errorIndicator}>!</Text>}
                    </TouchableOpacity>
                  ))}
                </View>
              ))}
            </View>


            {renderTotalActionRow()}
          </View>
          {/* Keypad (bottom) */}
          <View style={styles.keypad}>
            <View style={styles.keypadRow}>
              {[1, 2, 3].map(num => (
                <TouchableOpacity key={num} style={styles.key} onPress={() => handleNumberPress(num.toString())}>
                  <Text style={styles.keyText}>{num}</Text>
                </TouchableOpacity>
              ))}
            </View>
            <View style={styles.keypadRow}>
              {[4, 5, 6].map(num => (
                <TouchableOpacity key={num} style={styles.key} onPress={() => handleNumberPress(num.toString())}>
                  <Text style={styles.keyText}>{num}</Text>
                </TouchableOpacity>
              ))}
            </View>
            <View style={styles.keypadRow}>
              {[7, 8, 9].map(num => (
                <TouchableOpacity key={num} style={styles.key} onPress={() => handleNumberPress(num.toString())}>
                  <Text style={styles.keyText}>{num}</Text>
                </TouchableOpacity>
              ))}
            </View>
            <View style={styles.keypadRow}>
              <TouchableOpacity style={styles.key} onPress={() => handleNumberPress('0')}>
                <Text style={styles.keyText}>0</Text>
              </TouchableOpacity>
              <TouchableOpacity style={styles.key} onPress={() => handleNumberPress('.') }>
                <Text style={styles.keyText}>.</Text>
              </TouchableOpacity>
              <TouchableOpacity style={[styles.key, styles.deleteKey]} onPress={handleDelete}>
                <Text style={styles.keyText}>DEL</Text>
              </TouchableOpacity>
            </View>
          </View>
        </>
      )}

      {/* Landscape layout */}
      {isLandscape && (
        <>
          {modifyingTicket && (
            <View style={styles.modificationBanner}>
              <Text style={styles.modificationText}>Modifying Ticket: {modifyingTicket.ticketId}</Text>
            </View>
          )}
          <View style={styles.landscapeMain}>
            {/* Left pane: date/time at top-left, table below */}
            <View style={[styles.rightPane, isWideLandscape && styles.rightPaneWide]}>
              <View style={styles.headerRightRow}>
                <DateTimeHeader compact />
              </View>
              <View style={[styles.tableSheet, styles.tableSheetLandscape, styles.tableSheetFillRight, isWideLandscape && styles.tableSheetWideLandscape]}>
                <View style={styles.tableRowSheet}>
                  <Text style={[styles.tableHeaderCell, isWideLandscape && styles.tableHeaderCellWide]}>#</Text>
                  <Text style={[styles.tableHeaderCell, isWideLandscape && styles.tableHeaderCellWide]}>Number</Text>
                  <Text style={[styles.tableHeaderCell, isWideLandscape && styles.tableHeaderCellWide]}>Price</Text>
                </View>
                {[...Array(10)].map((_, rowIdx) => (
                  <View key={rowIdx} style={styles.tableRowSheet}>
                    <Text style={[styles.tableLabelCell, isWideLandscape && styles.tableLabelCellWide]}>{rowIdx + 1}</Text>
                    {[0, 1].map(col => (
                      <TouchableOpacity
                        key={col}
                        style={[
                          styles.tableCell,
                          selectedCell && selectedCell.row === col && selectedCell.col === rowIdx && styles.selectedCell,
                          !isValidCell(col, rowIdx) && styles.invalidCell,
                          isWideLandscape && styles.tableCellWide,
                        ]}
                        onPress={() => handleCellPress(col, rowIdx)}
                        onLongPress={() => handleCellLongPress(col, rowIdx)}
                      >
                        <Text style={[styles.tableCellText, !isValidCell(col, rowIdx) && styles.invalidCellText, isWideLandscape && styles.tableCellTextWide]}>
                          {table[col][rowIdx]}
                        </Text>
                        {!isValidCell(col, rowIdx) && <Text style={styles.errorIndicator}>!</Text>}
                      </TouchableOpacity>
                    ))}
                  </View>
                ))}
              </View>
            </View>
            {/* Right pane: keypad at top-right */}
            <View style={[styles.leftPane, isWideLandscape && styles.leftPaneWide]}>
              <View style={[styles.keypad, isWideLandscape && styles.keypadWide]}>
                <View style={styles.keypadRow}>
                  {[1, 2, 3].map(num => (
                    <TouchableOpacity key={num} style={[styles.key, isWideLandscape && styles.keyWide]} onPress={() => handleNumberPress(num.toString())}>
                      <Text style={[styles.keyText, isWideLandscape && styles.keyTextWide]}>{num}</Text>
                    </TouchableOpacity>
                  ))}
                </View>
                <View style={styles.keypadRow}>
                  {[4, 5, 6].map(num => (
                    <TouchableOpacity key={num} style={[styles.key, isWideLandscape && styles.keyWide]} onPress={() => handleNumberPress(num.toString())}>
                      <Text style={[styles.keyText, isWideLandscape && styles.keyTextWide]}>{num}</Text>
                    </TouchableOpacity>
                  ))}
                </View>
                <View style={styles.keypadRow}>
                  {[7, 8, 9].map(num => (
                    <TouchableOpacity key={num} style={[styles.key, isWideLandscape && styles.keyWide]} onPress={() => handleNumberPress(num.toString())}>
                      <Text style={[styles.keyText, isWideLandscape && styles.keyTextWide]}>{num}</Text>
                    </TouchableOpacity>
                  ))}
                </View>
                <View style={styles.keypadRow}>
                  <TouchableOpacity style={[styles.key, isWideLandscape && styles.keyWide]} onPress={() => handleNumberPress('0')}>
                    <Text style={[styles.keyText, isWideLandscape && styles.keyTextWide]}>0</Text>
                  </TouchableOpacity>
                  <TouchableOpacity style={[styles.key, isWideLandscape && styles.keyWide]} onPress={() => handleNumberPress('.') }>
                    <Text style={[styles.keyText, isWideLandscape && styles.keyTextWide]}>.</Text>
                  </TouchableOpacity>
                  <TouchableOpacity style={[styles.key, styles.deleteKey, isWideLandscape && styles.keyWide]} onPress={handleDelete}>
                    <Text style={[styles.keyText, isWideLandscape && styles.keyTextWide]}>DEL</Text>
                  </TouchableOpacity>
                </View>
              </View>
              {renderTotalActionRow()}
            </View>
          </View>
        </>
      )}

      {/* Hidden ViewShot for printing */}
      {printingTicket && (
        <View style={{ position: 'absolute', left: -9999 }}>
          <Text>Ticket Preview</Text>
        </View>
      )}

      {/* Toast for notifications */}
      <Toast
        visible={toastVisible}
        message={toastMessage}
        type="success"
        duration={1000}
        onHide={() => setToastVisible(false)}
      />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: UI_COLORS.background,
  },
  containerLandscape: {
    flex: 1,
    backgroundColor: UI_COLORS.background,
    paddingBottom: 0,
  },
  modificationBanner: {
    backgroundColor: UI_COLORS.primaryLight,
    padding: 8,
    alignItems: 'center',
    borderBottomWidth: 1,
    borderBottomColor: UI_COLORS.primarySelected,
  },
  modificationText: {
    color: UI_COLORS.primary,
    fontWeight: 'bold',
    fontSize: 16,
  },
  invalidCell: {
    backgroundColor: UI_COLORS.dangerLight,
    borderWidth: 1,
    borderColor: UI_COLORS.danger,
  },
  invalidCellText: {
    color: UI_COLORS.danger,
  },
  errorIndicator: {
    position: 'absolute',
    top: 2,
    right: 2,
    color: UI_COLORS.danger,
    fontSize: 10,
    fontWeight: 'bold',
  },
  disabledButton: {
    backgroundColor: UI_COLORS.border,
    borderColor: UI_COLORS.disabled,
    elevation: 0,
  },
  disabledButtonText: {
    color: UI_COLORS.mutedText,
  },
  cancelButton: {
    backgroundColor: UI_COLORS.danger,
  },
  displayContainer: {
    flex: 1,
    padding: 0,
    justifyContent: 'space-between', // Changed to space-between for better distribution
    alignItems: 'center',
  },
  displayContainerLandscape: {
    flexDirection: 'row',
    justifyContent: 'space-around',
    alignItems: 'center',
    paddingHorizontal: 16,
  },
  landscapeMain: {
    flex: 1,
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'stretch',
    paddingHorizontal: 4,
    paddingTop: 2,
  },
  leftPane: {
    width: '35%',
    maxWidth: 360,
    alignItems: 'stretch',
  },
  rightPane: {
    width: '63%',
    flex: 1,
    alignItems: 'stretch',
  },
  headerRightRow: {
    alignItems: 'stretch',
    paddingHorizontal: 0,
    marginBottom: 0,
  },
  totalActionsRow: {
    flexDirection: 'row',
    alignItems: 'stretch',
    gap: 6,
    marginVertical: 2,
    padding: 4,
    backgroundColor: UI_COLORS.surface,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: UI_COLORS.border,
    width: '95%',
    maxWidth: 650,
    alignSelf: 'center',
    elevation: 2,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.08,
    shadowRadius: 3,
    minHeight: 48,
  },
  landscapeTotalActionsRow: {
    width: '100%',
    marginTop: 6,
    marginVertical: 0,
  },
  totalPrintZone: {
    flex: 1,
    minWidth: 0,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    borderRightWidth: 1,
    borderRightColor: UI_COLORS.border,
    paddingRight: 6,
  },
  totalSummary: {
    flex: 1,
    minWidth: 0,
    justifyContent: 'center',
  },
  compactTotalLabel: {
    fontSize: 11,
    fontWeight: 'bold',
    color: UI_COLORS.text,
  },
  compactTotalValue: {
    fontSize: 13,
    fontWeight: 'bold',
    color: UI_COLORS.primary,
  },
  ticketActionButtons: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    flexShrink: 0,
  },
  compactActionButton: {
    marginLeft: 0,
    paddingVertical: 6,
    paddingHorizontal: 7,
    borderRadius: 8,
  },
  compactActionText: {
    fontSize: 10,
  },
  clearRunningTotalButton: {
    flex: 1,
    minWidth: 0,
    justifyContent: 'center',
    alignItems: 'center',
    paddingVertical: 4,
    paddingHorizontal: 3,
    borderRadius: 8,
    backgroundColor: UI_COLORS.danger,
    borderWidth: 1,
    borderColor: UI_COLORS.dangerDark,
  },
  clearRunningTotalLabel: {
    color: UI_COLORS.surface,
    fontSize: 9,
    fontWeight: 'bold',
    textAlign: 'center',
  },
  clearRunningTotalValue: {
    color: UI_COLORS.surface,
    fontSize: 9,
    textAlign: 'center',
  },
  clearActionGroup: {
    flex: 1,
    minWidth: 0,
    flexDirection: 'row',
    alignItems: 'stretch',
    gap: 4,
  },
  clearTableButton: {
    flex: 0.8,
    minWidth: 0,
    justifyContent: 'center',
    alignItems: 'center',
    paddingVertical: 4,
    paddingHorizontal: 2,
    borderRadius: 8,
    backgroundColor: UI_COLORS.primary,
    borderWidth: 1,
    borderColor: UI_COLORS.primaryDark,
  },
  clearTableButtonDisabled: {
    opacity: 0.5,
  },
  clearTableLabel: {
    color: UI_COLORS.surface,
    fontSize: 9,
    fontWeight: 'bold',
    textAlign: 'center',
  },
  codeContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    marginTop: 12,
    marginBottom: 8,
    paddingHorizontal: 16,
  },
  codeLabel: {
    fontSize: 16,
    fontWeight: 'bold',
    marginRight: 8,
  },
  codeInput: {
    flex: 1,
    height: 40,
    borderWidth: 1,
    borderColor: UI_COLORS.border,
    borderRadius: 4,
    paddingHorizontal: 8,
    backgroundColor: UI_COLORS.surface,
  },
  printButton: {
    marginLeft: 8, // Reduced from 12
    paddingVertical: 6, // Reduced from 8
    paddingHorizontal: 12, // Reduced from 16
    borderRadius: 10, // Reduced from 12
    backgroundColor: UI_COLORS.primary,
    borderWidth: 1,
    borderColor: UI_COLORS.primaryDark,
    elevation: 2,
    shadowColor: UI_COLORS.primaryDark,
    shadowOffset: { width: 0, height: 1 }, // Reduced shadow
    shadowOpacity: 0.1, // Reduced from 0.15
    shadowRadius: 2, // Reduced from 4
  },
  printButtonText: {
    fontSize: 12, // Reduced from 16 to save space
    fontWeight: 'bold',
    color: UI_COLORS.surface,
    textAlign: 'center',
  },
  keypad: {
    padding: 2, // Reduced from 8 to save space
    backgroundColor: UI_COLORS.surface,
    borderTopWidth: 1,
    borderTopColor: UI_COLORS.borderLight,
    width: '95%', // Reduced slightly from 98%
    maxWidth: 400,
    alignSelf: 'center',
    borderRadius: 12,
  },
  keypadLandscape: {
    width: '30%',
    maxWidth: 300,
    marginRight: 8,
    marginLeft: 'auto',
  },
  keypadRow: {
    flexDirection: 'row',
    justifyContent: 'space-around',
    marginBottom: 4, // Reduced from 8
  },
  key: {
    width: '32%', // Changed to percentage for better responsiveness
    aspectRatio: 1, // Maintain square shape
    maxWidth: 56, // Maximum size
    maxHeight: 56, // Maximum size
    justifyContent: 'center',
    alignItems: 'center',
    backgroundColor: UI_COLORS.keypad,
    borderRadius: 28,
    marginHorizontal: 0,
  },
  keyText: {
    fontSize: 16, // Reduced from 20 to save space
  },
  deleteKey: {
    backgroundColor: UI_COLORS.danger,
  },
  // New styles for spreadsheet-like display
  tableSheet: {
    borderWidth: 1,
    borderColor: UI_COLORS.border,
    borderRadius: 8,
    backgroundColor: UI_COLORS.surface,
    marginBottom: 0, // Remove margin to use all available space
    overflow: 'hidden',
    width: '95%', // Reduced slightly from 98%
    maxWidth: 500,
    alignSelf: 'center',
    flex: 1, // Added flex to take available space
  },
  tableSheetLandscape: {
    width: '60%',
    maxWidth: 700,
    marginRight: 8,
  },
  tableSheetFillRight: {
    width: '100%',
    maxWidth: undefined as any,
    alignSelf: 'stretch',
    flex: 1,
  },
  tableRowSheet: {
    flexDirection: 'row',
    alignItems: 'center',
    flex: 1, // Make rows expand to fill available vertical space
    borderBottomWidth: 1,
    borderColor: UI_COLORS.borderLight,
  },
  tableHeaderCell: {
    flex: 1,
    fontWeight: 'bold',
    fontSize: 12, // Reduced from 15 to save space
    color: UI_COLORS.primary,
    textAlign: 'center',
    paddingVertical: 0,
    backgroundColor: UI_COLORS.primaryLight,
    borderRightWidth: 1,
    borderColor: UI_COLORS.border,
  },
  tableLabelCell: {
    flex: 1,
    fontWeight: 'bold',
    fontSize: 12, // Reduced from 15 to save space
    color: UI_COLORS.primary,
    textAlign: 'center',
    backgroundColor: UI_COLORS.primaryLight,
    borderRightWidth: 1,
    textAlignVertical: 'center', // Center text vertically
    borderColor: UI_COLORS.border,
    paddingVertical: 0, // Reduced from 4 to save space
  },
  tableCell: {
    flex: 1,
    minWidth: 24, // Reduced from 32 to save space
    alignSelf: 'stretch', // Ensure cell fills the row height
    justifyContent: 'center',
    alignItems: 'center',
    borderRightWidth: 1,
    borderColor: UI_COLORS.border,
    backgroundColor: UI_COLORS.surface,
    paddingVertical: 0, // Reduced from 4 to save space
  },
  tableCellText: {
    fontSize: 12, // Reduced from 15 to save space
    color: UI_COLORS.text,
    textAlign: 'center',
  },
  selectedCell: {
    backgroundColor: UI_COLORS.primarySelected,
    borderWidth: 1, // Reduced from 2 to be less prominent
    borderColor: UI_COLORS.primary,
  },
  rightPaneWide: {
    width: '70%',
  },
  tableSheetWideLandscape: {
    width: '65%',
    maxWidth: 900,
  },
  tableHeaderCellWide: {
    fontSize: 14,
    paddingVertical: 2,
  },
  tableLabelCellWide: {
    fontSize: 14,
    paddingVertical: 2,
  },
  tableCellWide: {
    minWidth: 30,
    paddingVertical: 2,
  },
  tableCellTextWide: {
    fontSize: 14,
  },
  leftPaneWide: {
    width: '28%',
    maxWidth: 400,
  },
  keypadWide: {
    width: '100%',
    maxWidth: 450,
  },
  keyWide: {
    maxWidth: 70,
    maxHeight: 70,
  },
  keyTextWide: {
    fontSize: 18,
  },
});
