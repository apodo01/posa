import AsyncStorage from '@react-native-async-storage/async-storage';

// Queue operation types
export type OperationType = 'create' | 'update' | 'delete';

// Structure for a queued operation
export interface QueuedOperation<T> {
  id: string;
  type: OperationType;
  timestamp: number;
  data?: T;
}

// Keys for AsyncStorage
const SYNC_QUEUE_KEY = 'sync_queue';
const SYNC_STATUS_KEY = 'sync_status';

/**
 * SyncQueue manages operations that need to be synchronized with the cloud
 * when the device is offline or when operations fail
 */
export class SyncQueue<T> {
  private queue: QueuedOperation<T>[] = [];
  private isSyncing: boolean = false;
  private queueKey: string;
  private loadPromise: Promise<void>;
  private saveTimer: ReturnType<typeof setTimeout> | null = null;
  private persistence: Promise<void> = Promise.resolve();
  private pendingStatus: boolean | null = null;
  private static readonly SAVE_DEBOUNCE_MS = 250;

  constructor(queueKey: string = 'sync_queue') {
    this.queueKey = queueKey;
    this.loadPromise = this.loadQueue();
  }

  async waitUntilLoaded(): Promise<void> {
    await this.loadPromise;
  }

  /**
   * Load the queue from AsyncStorage
   */
  private async loadQueue(): Promise<void> {
    try {
      const queueData = await AsyncStorage.getItem(this.queueKey);
      if (queueData) {
        this.queue = JSON.parse(queueData);
      }
    } catch (error) {
      console.error(`Failed to load sync queue (${this.queueKey}):`, error);
    }
  }

  /**
   * Save the queue to AsyncStorage (debounced — batches rapid successive writes)
   */
  private scheduleSave(): void {
    if (this.saveTimer) {
      clearTimeout(this.saveTimer);
    }
    this.saveTimer = setTimeout(() => {
      this.saveTimer = null;
      void this.persistQueue().catch(() => {});
    }, SyncQueue.SAVE_DEBOUNCE_MS);
  }

  /**
   * Persist the queue immediately, bypassing the debounce
   */
  async flushQueue(): Promise<void> {
    if (this.saveTimer) {
      clearTimeout(this.saveTimer);
      this.saveTimer = null;
    }
    await this.persistQueue();
  }

  private persistQueue(): Promise<void> {
    const snapshot = JSON.stringify(this.queue);
    const status = this.pendingStatus;
    this.pendingStatus = null;
    const write = this.persistence.then(async () => {
      await AsyncStorage.setItem(this.queueKey, snapshot);
      if (status !== null) {
        await AsyncStorage.setItem(
          SYNC_STATUS_KEY,
          JSON.stringify({
            isSynced: status,
            lastSyncAttempt: Date.now(),
            pendingOperations: this.queue.length,
          })
        );
      }
    });
    this.persistence = write.catch(() => {});
    return write;
  }

  /**
   * Add an operation to the queue
   */
  async addToQueue(type: OperationType, id: string, data?: T): Promise<void> {
    await this.waitUntilLoaded();
    this.queue = this.queue.filter(operation => !(operation.id === id && operation.type === type));
    this.queue.push({
      id,
      type,
      timestamp: Date.now(),
      data,
    });
    this.pendingStatus = false;
    this.scheduleSave();
  }

  /**
   * Get all operations in the queue
   */
  getQueue(): QueuedOperation<T>[] {
    return [...this.queue];
  }

  /**
   * Read-only access to the internal queue array without copying.
   */
  getQueueSnapshot(): readonly QueuedOperation<T>[] {
    return this.queue;
  }

  /**
   * Remove an operation from the queue
   */
  async removeFromQueue(id: string, type: OperationType): Promise<void> {
    await this.waitUntilLoaded();
    this.queue = this.queue.filter(
      (op) => !(op.id === id && op.type === type)
    );
    if (this.queue.length === 0) {
      this.pendingStatus = true;
    }
    this.scheduleSave();
  }

  /** Remove only the operation that was actually acknowledged. */
  async removeIfCurrent(operation: QueuedOperation<T>): Promise<boolean> {
    await this.waitUntilLoaded();
    const index = this.queue.indexOf(operation);
    if (index < 0) return false;
    this.queue.splice(index, 1);
    this.scheduleSave();
    return true;
  }

  isCurrent(operation: QueuedOperation<T>): boolean {
    return this.queue.includes(operation);
  }

  /**
   * Clear the entire queue
   */
  async clearQueue(): Promise<void> {
    await this.waitUntilLoaded();
    this.queue = [];
    this.scheduleSave();
    await this.updateSyncStatus(true);
  }

  /**
   * Update the sync status
   */
  async updateSyncStatus(isSynced: boolean): Promise<void> {
    try {
      await AsyncStorage.setItem(
        SYNC_STATUS_KEY,
        JSON.stringify({
          isSynced,
          lastSyncAttempt: Date.now(),
          pendingOperations: this.queue.length,
        })
      );
    } catch (error) {
      console.error('Failed to update sync status:', error);
    }
  }

  /**
   * Get the current sync status
   */
  async getSyncStatus(): Promise<{
    isSynced: boolean;
    lastSyncAttempt: number;
    pendingOperations: number;
  }> {
    try {
      const status = await AsyncStorage.getItem(SYNC_STATUS_KEY);
      if (status) {
        return JSON.parse(status);
      }
    } catch (error) {
      console.error('Failed to get sync status:', error);
    }

    return {
      isSynced: this.queue.length === 0,
      lastSyncAttempt: 0,
      pendingOperations: this.queue.length,
    };
  }

  /**
   * Set the syncing state
   */
  setSyncing(isSyncing: boolean): void {
    this.isSyncing = isSyncing;
  }

  /**
   * Check if currently syncing
   */
  isSyncingNow(): boolean {
    return this.isSyncing;
  }
}