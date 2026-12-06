import { agendaService } from '@/services/agendaService';
import { authStore } from '@/services/auth/store';
import { CloudSync } from '@/services/cloudSync';
import { useOrientation } from '@/hooks/useOrientation';
import React, { useCallback, useEffect, useState } from 'react';
import {
  Alert,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  useWindowDimensions,
  View,
} from 'react-native';
import { Ra9mRabee7, isValidRa9mRabee7Number } from '../models/Ra9mRabee7';
import { ra9mRabee7Service } from '../services/ra9mRabee7Service';
import { AppPalette } from '@/constants/Colors';

interface DayProps {
  date: Date;
  number?: string;
  isBlocked: boolean;
  onPress: (date: Date) => void;
  onLongPress: (date: Date) => void;
}

const DayCell: React.FC<DayProps> = ({ date, number, isBlocked, onPress, onLongPress }) => {
  const isSunday = date.getDay() === 0;

  return (
    <TouchableOpacity
      style={[
        styles.dayCell,
        isSunday && styles.sundayCell,
        isBlocked && styles.blockedDay,
        number && styles.hasNumber
      ]}
      onPress={() => onPress(date)}
      onLongPress={() => onLongPress(date)}
      disabled={false}  // Allow press even if blocked to enable unblocking
    >
      <Text style={[
        styles.dayNumber,
        isSunday && styles.sundayNumber
      ]}>{date.getDate()}</Text>
      {number && (
        <Text style={[
          styles.winningNumber,
          isSunday && styles.sundayNumber
        ]}>{number}</Text>
      )}
    </TouchableOpacity>
  );
};

interface MonthlyAgendaProps {
  onNumberAdded?: (date: string, number: string) => void;
}

const MonthlyAgenda: React.FC<MonthlyAgendaProps> = ({ onNumberAdded }) => {
  const orientation = useOrientation();
  const { width } = useWindowDimensions();
  const [selectedDate, setSelectedDate] = useState<Date | null>(null);
  const [currentMonth, setCurrentMonth] = useState<Date>(new Date());
  const [numbers, setNumbers] = useState<Ra9mRabee7[]>([]);
  const [inputNumber, setInputNumber] = useState('');
  const [isSaving, setIsSaving] = useState(false);
  const [sessionCode, setSessionCode] = useState(authStore.getSession().code);
  const isAdmin = sessionCode === '001';
  const isLandscape = orientation === 'landscape';
  const isWideLandscape = orientation === 'landscape' && width > 800;

  useEffect(() => {
    const id = setInterval(() => {
      const code = authStore.getSession().code;
      setSessionCode(code);
      if (code !== '001') {
        setSelectedDate(null);
        setInputNumber('');
      }
    }, 1000);
    return () => clearInterval(id);
  }, []);

  const fetchNumbers = useCallback(() => (
    ra9mRabee7Service.getMonthlyAgenda(
      currentMonth.getMonth() + 1,
      currentMonth.getFullYear()
    )
  ), [currentMonth]);

  useEffect(() => {
    let active = true;
    const refreshNumbers = () => {
      fetchNumbers().then(agenda => {
        if (active) setNumbers(agenda.numbers);
      }).catch(error => {
        console.error('[MonthlyAgenda] Failed to load agenda numbers:', error);
      });
    };
    refreshNumbers();
    const unsubscribe = CloudSync.subscribeToAgendaChanges(change => {
      if (!change?.date) return;
      const match = change.date.match(/^(\d{4})-(\d{2})/);
      if (!match || Number(match[1]) !== currentMonth.getFullYear() || Number(match[2]) !== currentMonth.getMonth() + 1) {
        return;
      }
      const dateKey = change.date.slice(0, 10);
      setNumbers(current => {
        const updated = current.filter(number => number.date.slice(0, 10) !== dateKey);
        if (change.eventType !== 'DELETE' && change.number) {
          updated.push({ date: `${dateKey}T00:00:00`, number: change.number });
          updated.sort((a, b) => a.date.localeCompare(b.date));
        }
        return updated;
      });
    });

    return () => {
      active = false;
      unsubscribe();
    };
  }, [fetchNumbers]);

  const getDaysInMonth = (date: Date) => {
    const year = date.getFullYear();
    const month = date.getMonth();
    const days = new Date(year, month + 1, 0).getDate();
    const firstDay = new Date(year, month, 1).getDay();
    return { days, firstDay };
  };

  const handleDayPress = (date: Date) => {
    if (!isAdmin || date > new Date()) return;
    setSelectedDate(date);
    setInputNumber('');
  };

  const handleDayLongPress = async (date: Date) => {
    // Toggle block status for the day
    const dateStr = [
      date.getFullYear(),
      String(date.getMonth() + 1).padStart(2, '0'),
      String(date.getDate()).padStart(2, '0'),
    ].join('-');

    const isCurrentlyBlocked = agendaService.isBlockedDay(date);

    if (isCurrentlyBlocked) {
      // Try to unblock the day
      await agendaService.unblockDate(dateStr);
      Alert.alert('Success', `Unblocked ${date.toLocaleDateString()}`);
    } else {
      // Block the day
      await agendaService.blockDate(dateStr, 'Manually blocked', false);
      Alert.alert('Success', `Blocked ${date.toLocaleDateString()}`);
    }
  };

  const handleNumberSubmit = async () => {
    if (!selectedDate || isSaving) return;
    
    if (!isValidRa9mRabee7Number(inputNumber)) {
      Alert.alert('Error', 'Please enter a valid 3-digit number');
      return;
    }

    const normalizedDate = new Date(
      selectedDate.getFullYear(),
      selectedDate.getMonth(),
      selectedDate.getDate()
    );
    const dateKey = [
      normalizedDate.getFullYear(),
      String(normalizedDate.getMonth() + 1).padStart(2, '0'),
      String(normalizedDate.getDate()).padStart(2, '0'),
    ].join('-');

    setIsSaving(true);
    try {
      const success = await ra9mRabee7Service.addNumber(normalizedDate, inputNumber);
      if (!success) {
        Alert.alert('Error', 'Failed to save the number locally. Please try again.');
        return;
      }

      setNumbers(currentNumbers => [
        ...currentNumbers.filter(number => number.date.slice(0, 10) !== dateKey),
        { date: `${dateKey}T00:00:00`, number: inputNumber },
      ]);
      onNumberAdded?.(selectedDate.toISOString(), inputNumber);
      setSelectedDate(null);
      setInputNumber('');

      void fetchNumbers().then(agenda => {
        setNumbers(agenda.numbers);
      }).catch(error => {
        console.error('[MonthlyAgenda] Failed to refresh numbers after saving:', error);
      });
    } catch (error) {
      console.error('[MonthlyAgenda] Failed to save agenda number:', error);
      Alert.alert('Error', 'Failed to save the number locally. Please try again.');
    } finally {
      setIsSaving(false);
    }
  };

  const renderCalendar = () => {
    const { days, firstDay } = getDaysInMonth(currentMonth);
    const rows = Math.ceil((days + firstDay) / 7);
    const calendar = [];

    let day = 1;
    for (let i = 0; i < rows; i++) {
      const week = [];
      for (let j = 0; j < 7; j++) {
        if (i === 0 && j < firstDay) {
          week.push(<View key={`empty-${j}`} style={styles.dayCell} />);
        } else if (day <= days) {
          const date = new Date(currentMonth.getFullYear(), currentMonth.getMonth(), day);
          
          // Find the number for this day
          const foundNumber = numbers.find(n => {
            const storedDate = new Date(n.date);
            const sameDay = storedDate.getDate() === day;
            const sameMonth = storedDate.getMonth() === currentMonth.getMonth();
            const sameYear = storedDate.getFullYear() === currentMonth.getFullYear();
            return sameDay && sameMonth && sameYear;
          });

          const number = foundNumber?.number;
          const isBlocked = agendaService.isBlockedDay(date) || date > new Date(); // Block Sundays/holidays/blocked + future
          
          week.push(
            <DayCell
              key={day}
              date={date}
              number={number}
              isBlocked={isBlocked}
              onPress={handleDayPress}
              onLongPress={handleDayLongPress}
            />
          );
          day++;
        } else {
          week.push(<View key={`empty-end-${j}`} style={styles.dayCell} />);
        }
      }
      calendar.push(
        <View key={i} style={styles.weekRow}>
          {week}
        </View>
      );
    }
    return calendar;
  };

  const changeMonth = (increment: number) => {
    const newDate = new Date(currentMonth);
    newDate.setMonth(newDate.getMonth() + increment);
    setCurrentMonth(newDate);
  };

  const [searchQuery, setSearchQuery] = useState('');
  const [searchResults, setSearchResults] = useState<{ date: string; number: string; }[]>([]);

  const handleSearch = async (query: string) => {
    setSearchQuery(query);
    if (query.length > 0) {
      const results = await ra9mRabee7Service.searchNumbers(query);
      setSearchResults(results);
    } else {
      setSearchResults([]);
    }
  };

  return (
    <ScrollView
      style={[styles.container, isLandscape && styles.containerLandscape]}
      keyboardShouldPersistTaps="handled"
    >
      <View style={[styles.header, isLandscape && styles.headerLandscape]}>
        <TouchableOpacity onPress={() => changeMonth(-1)}>
          <Text style={[styles.headerButton, isLandscape && styles.headerButtonLandscape]}>←</Text>
        </TouchableOpacity>
        <Text style={[styles.headerTitle, isLandscape && styles.headerTitleLandscape]}>
          {currentMonth.toLocaleDateString('default', { month: 'long', year: 'numeric' })}
        </Text>
        <TouchableOpacity onPress={() => changeMonth(1)}>
          <Text style={[styles.headerButton, isLandscape && styles.headerButtonLandscape]}>→</Text>
        </TouchableOpacity>
      </View>

      <View style={[styles.weekDays, isLandscape && styles.weekDaysLandscape]}>
        {['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].map((day, index) => (
          <Text key={day} style={[styles.weekDay, isLandscape && styles.weekDayLandscape]}>{day}</Text>
        ))}
      </View>

      <View style={[styles.calendar, isLandscape && styles.calendarLandscape]}>
        {renderCalendar()}
      </View>

      {isAdmin && selectedDate && (
        <View style={[styles.inputContainer, isLandscape && styles.inputContainerLandscape]}>
          <Text style={[styles.inputLabel, isLandscape && styles.inputLabelLandscape]}>
            Enter number for {selectedDate.toLocaleDateString()}:
          </Text>
          <TextInput
            style={[styles.input, isLandscape && styles.inputLandscape]}
            value={inputNumber}
            onChangeText={setInputNumber}
            placeholder="Enter 3-digit number"
            keyboardType="number-pad"
            maxLength={3}
          />
          <TouchableOpacity 
            style={[styles.submitButton, isLandscape && styles.submitButtonLandscape]}
            onPress={handleNumberSubmit}
            disabled={isSaving}
          >
            <Text style={[styles.submitButtonText, isLandscape && styles.submitButtonTextLandscape]}>
              {isSaving ? 'Saving...' : 'Save'}
            </Text>
          </TouchableOpacity>
        </View>
      )}

      <View style={[styles.searchContainer, isLandscape && styles.searchContainerLandscape]}>
        <TextInput
          style={[styles.searchInput, isLandscape && styles.searchInputLandscape]}
          placeholder="Search numbers..."
          value={searchQuery}
          onChangeText={handleSearch}
          keyboardType="number-pad"
        />
        {searchResults.length > 0 && (
          <View style={[styles.searchResults, isLandscape && styles.searchResultsLandscape]}>
            {searchResults.map((result, index) => {
              const date = new Date(result.date);
              return (
                <View key={index} style={[styles.searchResultItem, isLandscape && styles.searchResultItemLandscape]}>
                  <Text style={[styles.searchResultNumber, isLandscape && styles.searchResultNumberLandscape]}>{result.number}</Text>
                  <Text style={[styles.searchResultDate, isLandscape && styles.searchResultDateLandscape]}>
                    {date.toLocaleDateString('default', { 
                      weekday: 'short',
                      year: 'numeric',
                      month: 'short',
                      day: 'numeric'
                    })}
                  </Text>
                </View>
              );
            })}
          </View>
        )}
      </View>
    </ScrollView>
  );
};

const styles = StyleSheet.create({
  searchContainer: {
    padding: 15,
    backgroundColor: AppPalette.surface,
    borderTopWidth: 1,
    borderTopColor: AppPalette.borderLight,
  },
  searchInput: {
    backgroundColor: AppPalette.background,
    padding: 12,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: AppPalette.border,
    fontSize: 16,
  },
  searchResults: {
    marginTop: 10,
  },
  searchResultItem: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    padding: 12,
    borderBottomWidth: 1,
    borderBottomColor: AppPalette.borderLight,
    backgroundColor: AppPalette.surface,
  },
  searchResultNumber: {
    fontSize: 18,
    fontWeight: '700',
    color: AppPalette.primary,
  },
  searchResultDate: {
    fontSize: 14,
    color: AppPalette.mutedText,
  },
  container: {
    flex: 1,
    backgroundColor: AppPalette.background,
  },
  header: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    padding: 20,
    backgroundColor: AppPalette.surface,
    borderBottomWidth: 1,
    borderBottomColor: AppPalette.borderLight,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.1,
    shadowRadius: 3,
    elevation: 3,
  },
  headerButton: {
    fontSize: 28,
    color: AppPalette.primary,
    padding: 10,
    fontWeight: '600',
  },
  headerTitle: {
    fontSize: 20,
    fontWeight: '700',
    color: AppPalette.primary,
  },
  weekDays: {
    flexDirection: 'row',
    backgroundColor: AppPalette.surface,
    paddingVertical: 15,
    borderBottomWidth: 1,
    borderBottomColor: AppPalette.borderLight,
  },
  weekDay: {
    flex: 1,
    textAlign: 'center',
    padding: 10,
    color: AppPalette.mutedText,
    fontSize: 14,
    fontWeight: '600',
  },
  calendar: {
    padding: 15,
    backgroundColor: AppPalette.surface,
  },
  weekRow: {
    flexDirection: 'row',
    marginBottom: 10,
  },
  dayCell: {
    flex: 1,
    aspectRatio: 1,
    justifyContent: 'center',
    alignItems: 'center',
    borderWidth: 1,
    borderColor: AppPalette.border,
    borderRadius: 8,
    margin: 2,
    padding: 4,
    backgroundColor: AppPalette.surface,
    minHeight: 60,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.1,
    shadowRadius: 2,
    elevation: 2,
  },
  blockedDay: {
    backgroundColor: AppPalette.background,
    opacity: 0.7,
    borderColor: AppPalette.border,
  },
  hasNumber: {
    backgroundColor: AppPalette.primaryLight,
    borderColor: AppPalette.primarySelected,
    borderWidth: 2,
  },
  sundayCell: {
    backgroundColor: AppPalette.warningLight,
    borderColor: AppPalette.warning,
  },
  sundayNumber: {
    color: AppPalette.warning,
  },
  dayNumber: {
    fontSize: 12,
    color: AppPalette.text,
    position: 'absolute',
    top: 2,
    left: 4,
  },
  winningNumber: {
    fontSize: 16,
    color: AppPalette.primary,
    fontWeight: '700',
    textAlign: 'center',
  },
  inputContainer: {
    padding: 20,
    backgroundColor: AppPalette.surface,
    borderTopWidth: 1,
    borderTopColor: AppPalette.borderLight,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: -2 },
    shadowOpacity: 0.1,
    shadowRadius: 3,
    elevation: 3,
  },
  inputLabel: {
    fontSize: 16,
    marginBottom: 12,
    color: AppPalette.text,
    fontWeight: '600',
  },
  input: {
    backgroundColor: AppPalette.surface,
    padding: 15,
    borderRadius: 12,
    borderWidth: 2,
    borderColor: AppPalette.primarySelected,
    marginBottom: 15,
    fontSize: 18,
    color: AppPalette.primary,
    textAlign: 'center',
    letterSpacing: 2,
  },
  submitButton: {
    backgroundColor: AppPalette.primary,
    padding: 16,
    borderRadius: 12,
    alignItems: 'center',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.2,
    shadowRadius: 2,
    elevation: 3,
  },
  submitButtonText: {
    color: AppPalette.surface,
    fontSize: 18,
    fontWeight: '700',
    letterSpacing: 1,
  },
  // Landscape styles
  containerLandscape: {
    flex: 1,
    backgroundColor: AppPalette.background,
    paddingHorizontal: 16,
  },
  headerLandscape: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    padding: 16,
    backgroundColor: AppPalette.surface,
    borderBottomWidth: 1,
    borderBottomColor: AppPalette.borderLight,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.1,
    shadowRadius: 3,
    elevation: 3,
  },
  headerButtonLandscape: {
    fontSize: 32,
    color: AppPalette.primary,
    padding: 8,
    fontWeight: '600',
  },
  headerTitleLandscape: {
    fontSize: 22,
    fontWeight: '700',
    color: AppPalette.primary,
  },
  weekDaysLandscape: {
    flexDirection: 'row',
    backgroundColor: AppPalette.surface,
    paddingVertical: 12,
    borderBottomWidth: 1,
    borderBottomColor: AppPalette.borderLight,
  },
  weekDayLandscape: {
    flex: 1,
    textAlign: 'center',
    padding: 8,
    color: AppPalette.mutedText,
    fontSize: 15,
    fontWeight: '600',
  },
  calendarLandscape: {
    padding: 12,
    backgroundColor: AppPalette.surface,
  },
  inputContainerLandscape: {
    padding: 16,
    backgroundColor: AppPalette.surface,
    borderTopWidth: 1,
    borderTopColor: AppPalette.borderLight,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: -2 },
    shadowOpacity: 0.1,
    shadowRadius: 3,
    elevation: 3,
  },
  inputLabelLandscape: {
    fontSize: 18,
    marginBottom: 14,
    color: AppPalette.text,
    fontWeight: '600',
  },
  inputLandscape: {
    backgroundColor: AppPalette.surface,
    padding: 16,
    borderRadius: 12,
    borderWidth: 2,
    borderColor: AppPalette.primarySelected,
    marginBottom: 16,
    fontSize: 20,
    color: AppPalette.primary,
    textAlign: 'center',
    letterSpacing: 2,
  },
  submitButtonLandscape: {
    backgroundColor: AppPalette.primary,
    padding: 18,
    borderRadius: 12,
    alignItems: 'center',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.2,
    shadowRadius: 2,
    elevation: 3,
  },
  submitButtonTextLandscape: {
    color: AppPalette.surface,
    fontSize: 20,
    fontWeight: '700',
    letterSpacing: 1,
  },
  searchContainerLandscape: {
    padding: 12,
    backgroundColor: AppPalette.surface,
    borderTopWidth: 1,
    borderTopColor: AppPalette.borderLight,
  },
  searchInputLandscape: {
    backgroundColor: AppPalette.background,
    padding: 14,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: AppPalette.border,
    fontSize: 17,
  },
  searchResultsLandscape: {
    marginTop: 12,
  },
  searchResultItemLandscape: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    padding: 14,
    borderBottomWidth: 1,
    borderBottomColor: AppPalette.borderLight,
    backgroundColor: AppPalette.surface,
  },
  searchResultNumberLandscape: {
    fontSize: 20,
    fontWeight: '700',
    color: AppPalette.primary,
  },
  searchResultDateLandscape: {
    fontSize: 15,
    color: AppPalette.mutedText,
  },
});

export default MonthlyAgenda;
