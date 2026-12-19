import AsyncStorage from '@react-native-async-storage/async-storage';
import type { MonthlyAgenda } from '../models/Ra9mRabee7';
import { ra9mRabee7Service } from '../services/ra9mRabee7Service';
import { CloudSync } from '../services/cloudSync';

jest.mock('@react-native-async-storage/async-storage', () => ({
  __esModule: true,
  default: {
    getItem: jest.fn(),
    setItem: jest.fn(),
    removeItem: jest.fn(),
    getAllKeys: jest.fn(),
  },
}));

jest.mock('../services/auth/store', () => ({
  authStore: {
    getSession: () => ({ code: '001' }),
  },
}));

jest.mock('../services/cloudSync', () => ({
  CloudSync: {
    isOnline: jest.fn(),
    getMonthlyAgenda: jest.fn(),
    saveMonthlyAgenda: jest.fn(),
  },
}));

const storage = AsyncStorage as jest.Mocked<typeof AsyncStorage>;
const cloud = jest.mocked(CloudSync);
const STORAGE_KEY = 'ra9m_rabee7_numbers_2027-05';

describe('Ra9mRabee7Service local agenda persistence', () => {
  beforeEach(async () => {
    jest.clearAllMocks();
    storage.getItem.mockResolvedValue(null);
    storage.setItem.mockResolvedValue();
    storage.removeItem.mockResolvedValue();
    cloud.isOnline.mockResolvedValue(false);
    cloud.getMonthlyAgenda.mockResolvedValue(null);
    cloud.saveMonthlyAgenda.mockImplementation(async agenda => agenda);
    await ra9mRabee7Service.clearMonth(5, 2027);
    jest.clearAllMocks();
  });

  it('stores an entered number locally when the device is offline', async () => {
    const saved = await ra9mRabee7Service.addNumber(new Date(2027, 4, 12), '321');

    expect(saved).toBe(true);
    expect(storage.setItem).toHaveBeenCalledWith(
      STORAGE_KEY,
      expect.stringContaining('"number":"321"'),
    );
    expect(cloud.saveMonthlyAgenda).not.toHaveBeenCalled();
  });

  it('fetches a missing local agenda from cloud and caches it locally', async () => {
    const cloudAgenda: MonthlyAgenda = {
      month: 5,
      year: 2027,
      numbers: [{ date: '2027-05-12T00:00:00', number: '321' }],
    };
    cloud.isOnline.mockResolvedValue(true);
    cloud.getMonthlyAgenda.mockResolvedValue(cloudAgenda);

    // forceRefresh awaits the cloud merge; plain calls return local data
    // immediately and revalidate in the background.
    const agenda = await ra9mRabee7Service.getMonthlyAgenda(5, 2027, { forceRefresh: true });

    expect(agenda.numbers).toEqual(cloudAgenda.numbers);
    expect(storage.setItem).toHaveBeenCalledWith(
      STORAGE_KEY,
      JSON.stringify(cloudAgenda),
    );
  });

  it('keeps the local save successful when the cloud write fails', async () => {
    cloud.isOnline.mockResolvedValue(true);
    let markSyncAttempted: () => void = () => {};
    const syncAttempted = new Promise<void>(resolve => {
      markSyncAttempted = resolve;
    });
    cloud.saveMonthlyAgenda.mockImplementation(async () => {
      markSyncAttempted();
      throw new Error('offline');
    });

    const saved = await ra9mRabee7Service.addNumber(new Date(2027, 4, 12), '321');
    await syncAttempted;

    expect(saved).toBe(true);
    expect(cloud.saveMonthlyAgenda).toHaveBeenCalled();
    expect(storage.setItem).toHaveBeenCalledWith(
      STORAGE_KEY,
      expect.stringContaining('"number":"321"'),
    );
  });

  it('commits locally before waiting for a network check', async () => {
    let setOnline: (online: boolean) => void = () => {};
    cloud.isOnline.mockImplementationOnce(
      () => new Promise(resolve => {
        setOnline = resolve;
      }),
    );

    const savePromise = ra9mRabee7Service.addNumber(new Date(2027, 4, 12), '321');
    await expect(savePromise).resolves.toBe(true);

    expect(storage.setItem).toHaveBeenCalledWith(
      STORAGE_KEY,
      expect.stringContaining('"number":"321"'),
    );
    setOnline(false);
  });
  it('publishes locally stored numbers to agenda listeners', async () => {
    const listener = jest.fn();
    const unsubscribe = ra9mRabee7Service.subscribe(listener);
    await ra9mRabee7Service.applyRealtimeChange({
      eventType: 'INSERT', date: '2027-05-12', number: '321',
    });
    expect(storage.setItem).toHaveBeenCalledWith(STORAGE_KEY, expect.stringContaining('"321"'));
    expect(listener).toHaveBeenCalledWith(expect.objectContaining({
      month: 5, year: 2027,
      numbers: [expect.objectContaining({ number: '321' })],
    }));
    unsubscribe();
  });

  it('does not add a number on Sunday', async () => {
    expect(await ra9mRabee7Service.addNumber(new Date(2027, 4, 16), '321')).toBe(false);
    expect(await ra9mRabee7Service.applyRealtimeChange({
      eventType: 'INSERT', date: '2027-05-16', number: '321',
    })).toBeNull();
    expect(storage.setItem).not.toHaveBeenCalled();
  });

  it('publishes a cloud refresh after storing it locally', async () => {
    const listener = jest.fn();
    const unsubscribe = ra9mRabee7Service.subscribe(listener);
    cloud.isOnline.mockResolvedValue(true);
    cloud.getMonthlyAgenda.mockResolvedValue({
      month: 5, year: 2027,
      numbers: [{ date: '2027-05-12T00:00:00', number: '456' }],
    });
    await ra9mRabee7Service.getMonthlyAgenda(5, 2027, { forceRefresh: true });
    expect(listener).toHaveBeenCalledWith(expect.objectContaining({
      numbers: [expect.objectContaining({ number: '456' })],
    }));
    unsubscribe();
  });

  it('keeps timeouts quiet and retries the cloud refresh', async () => {
    jest.useFakeTimers();
    const errors = jest.spyOn(console, 'error').mockImplementation(() => {});
    try {
      cloud.isOnline.mockResolvedValue(true);
      cloud.getMonthlyAgenda
        .mockImplementationOnce(() => new Promise(() => {}))
        .mockResolvedValueOnce({ month: 5, year: 2027, numbers: [
          { date: '2027-05-12T00:00:00', number: '456' },
        ] });
      const request = ra9mRabee7Service.getMonthlyAgenda(5, 2027, { forceRefresh: true });
      await jest.advanceTimersByTimeAsync(10001);
      await expect(request).resolves.toEqual(expect.objectContaining({ month: 5 }));
      expect(errors).not.toHaveBeenCalled();
      await jest.advanceTimersByTimeAsync(30001);
      expect(cloud.getMonthlyAgenda).toHaveBeenCalledTimes(2);
      expect(errors).not.toHaveBeenCalled();
    } finally {
      await ra9mRabee7Service.clearMonth(5, 2027);
      errors.mockRestore();
      jest.useRealTimers();
    }
  });

});
