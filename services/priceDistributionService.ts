import { DailyPriceDistribution } from '../components/PriceDistribution/types';
import { SyncQueue } from '../data/syncQueue';

const COLLECTION = 'priceDistributions';
const syncQueue = new SyncQueue<DailyPriceDistribution>('price_distribution_sync_queue');

/**
 * Save a daily price distribution to the cloud
 * @param distribution The distribution data to save
 */
export const savePriceDistributionToCloud = async (distribution: DailyPriceDistribution) => {
  try {
    await syncQueue.addToQueue(
      'update',
      distribution.date,
      distribution
    );
  } catch (error) {
    console.error('Error saving to cloud:', error);
    throw error;
  }
};

/**
 * Fetch a price distribution for a specific date
 * @param date The date to fetch the distribution for (ISO string YYYY-MM-DD)
 */
export const fetchPriceDistribution = async (date: string): Promise<DailyPriceDistribution | null> => {
  try {
    const operations = syncQueue.getQueue();
    const latestOperation = operations
      .filter(op => op.id === date)
      .sort((a, b) => b.timestamp - a.timestamp)[0];
    return latestOperation?.data || null;
  } catch (error) {
    console.error('Error fetching price distribution:', error);
    throw error;
  }
};

/**
 * Delete a price distribution for a specific date
 * @param date The date to delete the distribution for (ISO string YYYY-MM-DD)
 */
export const deletePriceDistribution = async (date: string): Promise<void> => {
  try {
    await syncQueue.addToQueue('delete', date);
  } catch (error) {
    console.error('Error deleting price distribution:', error);
    throw error;
  }
};
