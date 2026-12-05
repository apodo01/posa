import { PermissionsAndroid, Platform, type EventSubscription } from 'react-native';
import BleManager, { type Peripheral } from 'react-native-ble-manager';
import {
  addCharacteristicToService,
  addService,
  onDidAddService,
  onDidSubscribeToCharacteristic,
  onDidUnsubscribeFromCharacteristic,
  removeAllServices,
  startAdvertising,
  stopAdvertising,
  updateValueBase64,
  CharacteristicPermissions,
  CharacteristicProperties,
  type EventDidAddService,
  type EventDidSubscribeToCharacteristic,
  type EventDidUnsubscribeFromCharacteristic,
} from 'react-native-ble-peripheral-manager';
import {
  broadcastService,
  type BroadcastPayload,
  type BroadcastTransport,
} from '@/services/broadcastService';
import { decodeBlePayload, encodeBlePayload, parseBlePacket } from '@/utils/bleProtocol';

const SERVICE_UUID = '7d2ea28a-f7bd-485a-bd9d-92ad6ecfe93e';
const CHARACTERISTIC_UUID = '7d2ea28b-f7bd-485a-bd9d-92ad6ecfe93e';
const DEVICE_NAME = 'S-Device';
const SEND_RETRIES = 5;

export type BlePeerMode = 'emitter' | 'receiver';
export type BlePeerConnectionStatus =
  | 'idle'
  | 'starting'
  | 'advertising'
  | 'scanning'
  | 'connecting'
  | 'connected'
  | 'error';

export interface BlePeerSnapshot {
  mode: BlePeerMode | null;
  status: BlePeerConnectionStatus;
  error?: string;
  peerId?: string;
  peers: Array<Pick<Peripheral, 'id' | 'name' | 'rssi'>>;
}

interface PartialMessage {
  total: number;
  chunks: Map<number, number[]>;
  updatedAt: number;
}

const MAX_PENDING_MESSAGES = 8;

class BlePeerTransport implements BroadcastTransport {
  private mode: BlePeerMode | null = null;
  private status: BlePeerConnectionStatus = 'idle';
  private error?: string;
  private peerId?: string;
  private peers: Array<Pick<Peripheral, 'id' | 'name' | 'rssi'>> = [];
  private listeners: Array<(payload: BroadcastPayload) => void> = [];
  private statusListeners: Array<(snapshot: BlePeerSnapshot) => void> = [];
  private partialMessages = new Map<number, PartialMessage>();
  private centralUUID?: string;
  private nextMessageId = 0;
  private peripheralServiceReady = false;
  private isScanning = false;
  private isAdvertising = false;
  private centralStarted = false;
  private centralEventsRegistered = false;
  private sendQueue: Promise<void> = Promise.resolve();

  constructor() {
    onDidSubscribeToCharacteristic((event: EventDidSubscribeToCharacteristic) => {
      if (event.serviceUUID.toLowerCase() !== SERVICE_UUID || event.characteristicUUID.toLowerCase() !== CHARACTERISTIC_UUID) {
        return;
      }

      if (!this.centralUUID) {
        this.centralUUID = event.centralUUID;
        this.setStatus('connected');
        stopAdvertising();
        this.isAdvertising = false;
      }
    });

    onDidUnsubscribeFromCharacteristic((event: EventDidUnsubscribeFromCharacteristic) => {
      if (event.centralUUID !== this.centralUUID) {
        return;
      }

      this.centralUUID = undefined;
      if (this.mode === 'emitter') {
        this.setStatus('advertising');
        startAdvertising({ localName: DEVICE_NAME, serviceUUIDs: [SERVICE_UUID] })
          .then(() => { this.isAdvertising = true; })
          .catch(error => this.fail(error));
      }
    });
  }

  getSnapshot(): BlePeerSnapshot {
    return {
      mode: this.mode,
      status: this.status,
      error: this.error,
      peerId: this.peerId,
      peers: [...this.peers],
    };
  }

  subscribeStatus(callback: (snapshot: BlePeerSnapshot) => void): () => void {
    this.statusListeners.push(callback);
    callback(this.getSnapshot());
    return () => {
      this.statusListeners = this.statusListeners.filter(listener => listener !== callback);
    };
  }

  subscribe(callback: (payload: BroadcastPayload) => void): () => void {
    this.listeners.push(callback);
    return () => {
      this.listeners = this.listeners.filter(listener => listener !== callback);
    };
  }

  getConnectionStatus(): 'connected' | 'disconnected' | 'error' {
    if (this.status === 'connected') return 'connected';
    if (this.status === 'error') return 'error';
    return 'disconnected';
  }

  async send(payload: BroadcastPayload): Promise<void> {
    if (this.mode !== 'emitter') {
      return;
    }
    if (!this.centralUUID) {
      throw new Error('No receiver is paired. Connect Device B before sending.');
    }

    const messageId = this.nextMessageId;
    this.nextMessageId = (this.nextMessageId + 1) & 0xffff;
    const packets = encodeBlePayload(payload, messageId);
    const send = this.sendQueue.then(async () => {
      for (const packet of packets) {
        await this.sendPacket(packet);
      }
    });
    this.sendQueue = send.catch(() => {});
    await send;
  }

  async startEmitter(): Promise<void> {
    this.ensureAndroid();
    await this.stop();
    broadcastService.setTransport(this);
    this.mode = 'emitter';
    this.setStatus('starting');

    try {
      await requestBluetoothPermissions();
      await this.preparePeripheralService();
      await startAdvertising({ localName: DEVICE_NAME, serviceUUIDs: [SERVICE_UUID] });
      this.isAdvertising = true;
      this.setStatus('advertising');
    } catch (error) {
      this.fail(error);
      throw error;
    }
  }

  async scanForEmitters(): Promise<void> {
    this.ensureAndroid();
    await this.stop();
    broadcastService.setTransport(this);
    this.mode = 'receiver';
    this.peers = [];
    this.setStatus('starting');

    try {
      await requestBluetoothPermissions();
      await this.startCentralManager();
      this.registerCentralEvents();
      this.isScanning = true;
      this.setStatus('scanning');
      await BleManager.scan({ serviceUUIDs: [SERVICE_UUID], seconds: 10 });
    } catch (error) {
      this.isScanning = false;
      this.fail(error);
      throw error;
    }
  }

  async connectToEmitter(peerId: string): Promise<void> {
    if (this.mode !== 'receiver') {
      throw new Error('Start receiver mode before connecting.');
    }

    try {
      if (this.isScanning) {
        await BleManager.stopScan();
        this.isScanning = false;
      }
      this.setStatus('connecting');
      await BleManager.connect(peerId);
      this.peerId = peerId;
      await BleManager.retrieveServices(peerId);
      await BleManager.startNotification(peerId, SERVICE_UUID, CHARACTERISTIC_UUID);
      this.setStatus('connected');
    } catch (error) {
      this.fail(error);
      throw error;
    }
  }

  async disconnect(): Promise<void> {
    await this.stop();
  }

  private async preparePeripheralService(): Promise<void> {
    if (this.peripheralServiceReady) {
      return;
    }

    await new Promise<void>((resolve, reject) => {
      let subscription: EventSubscription;
      const timeout = setTimeout(() => {
        subscription.remove();
        reject(new Error('Timed out while creating the BLE service.'));
      }, 10000);
      subscription = onDidAddService((event: EventDidAddService) => {
        if (event.serviceUUID.toLowerCase() !== SERVICE_UUID) {
          return;
        }
        clearTimeout(timeout);
        subscription.remove();
        if (event.success) {
          addCharacteristicToService(
            SERVICE_UUID,
            CHARACTERISTIC_UUID,
            CharacteristicProperties.Notify,
            CharacteristicPermissions.Readable,
          );
          this.peripheralServiceReady = true;
          resolve();
        } else {
          reject(new Error(event.error || 'Failed to create the BLE service.'));
        }
      });

      addService(SERVICE_UUID, true);
    });
  }

  private async startCentralManager(): Promise<void> {
    if (this.centralStarted) return;
    await BleManager.start({ logLevel: 'none' });
    this.centralStarted = true;
  }

  private registerCentralEvents(): void {
    if (this.centralEventsRegistered) return;
    this.centralEventsRegistered = true;

    BleManager.onDiscoverPeripheral(peripheral => {
      if (this.mode !== 'receiver') return;
      const serviceUUIDs = peripheral.advertising?.serviceUUIDs || [];
      if (!serviceUUIDs.some(uuid => uuid.toLowerCase() === SERVICE_UUID)) return;

      const discovered = {
        id: peripheral.id,
        name: peripheral.name || peripheral.advertising?.localName || DEVICE_NAME,
        rssi: peripheral.rssi,
      };
      if (!this.peers.some(peer => peer.id === peripheral.id)) {
        this.peers = [...this.peers, discovered];
        this.notifyStatusListeners();
      }
    });

    BleManager.onStopScan(() => {
      this.isScanning = false;
      if (this.mode === 'receiver' && this.status === 'scanning') {
        this.setStatus('idle');
      }
    });

    BleManager.onDidUpdateValueForCharacteristic(event => {
      if (
        this.mode !== 'receiver' ||
        event.peripheral !== this.peerId ||
        event.service.toLowerCase() !== SERVICE_UUID ||
        event.characteristic.toLowerCase() !== CHARACTERISTIC_UUID
      ) {
        return;
      }

      this.receivePacket(event.value);
    });

    BleManager.onDisconnectPeripheral(event => {
      if (event.peripheral !== this.peerId) return;
      this.peerId = undefined;
      this.partialMessages.clear();
      if (this.mode === 'receiver') {
        this.setStatus('idle');
      }
    });
  }

  private receivePacket(bytes: number[]): void {
    const packet = parseBlePacket(bytes);
    if (!packet) return;

    const now = Date.now();
    for (const [id, message] of this.partialMessages) {
      if (now - message.updatedAt > 15000) this.partialMessages.delete(id);
    }

    let message = this.partialMessages.get(packet.messageId);
    if (!message || message.total !== packet.total) {
      if (!message && this.partialMessages.size >= MAX_PENDING_MESSAGES) {
        const oldest = [...this.partialMessages.entries()]
          .sort(([, left], [, right]) => left.updatedAt - right.updatedAt)[0];
        if (oldest) this.partialMessages.delete(oldest[0]);
      }
      message = { total: packet.total, chunks: new Map(), updatedAt: now };
      this.partialMessages.set(packet.messageId, message);
    }
    message.chunks.set(packet.sequence, packet.bytes);
    message.updatedAt = now;
    if (message.chunks.size !== message.total) return;

    const joined: number[] = [];
    for (let sequence = 0; sequence < message.total; sequence += 1) {
      const chunk = message.chunks.get(sequence);
      if (!chunk) return;
      joined.push(...chunk);
    }
    this.partialMessages.delete(packet.messageId);

    try {
      const payload = decodeBlePayload(joined);
      for (const listener of [...this.listeners]) listener(payload);
    } catch (error) {
      console.warn('[BLE] Discarded invalid incoming message:', error);
    }
  }

  private async sendPacket(packet: number[]): Promise<void> {
    const binary = String.fromCharCode(...packet);
    const base64 = (globalThis as typeof globalThis & { btoa: (value: string) => string }).btoa(binary);

    for (let attempt = 0; attempt < SEND_RETRIES; attempt += 1) {
      const sent = await updateValueBase64(
        SERVICE_UUID,
        CHARACTERISTIC_UUID,
        base64,
        this.centralUUID ? [this.centralUUID] : undefined,
      );
      if (sent) return;
      await new Promise<void>(resolve => setTimeout(() => resolve(), 80 * (attempt + 1)));
    }

    throw new Error('BLE notification queue remained full; message was not sent.');
  }

  private async stop(): Promise<void> {
    if (this.isScanning) {
      await BleManager.stopScan();
      this.isScanning = false;
    }

    if (this.peerId) {
      const peerId = this.peerId;
      this.peerId = undefined;
      try {
        await BleManager.disconnect(peerId);
      } catch (error) {
        console.warn('[BLE] Peer disconnect notice:', error);
      }
    }

    if (this.isAdvertising || this.mode === 'emitter') {
      stopAdvertising();
      removeAllServices();
      this.isAdvertising = false;
      this.peripheralServiceReady = false;
      this.centralUUID = undefined;
    }

    this.mode = null;
    this.partialMessages.clear();
    this.peers = [];
    this.setStatus('idle');
  }

  private ensureAndroid(): void {
    if (Platform.OS !== 'android') {
      throw new Error('Phone-to-phone BLE pairing is available on Android only.');
    }
  }

  private fail(error: unknown): void {
    const message = error instanceof Error ? error.message : String(error);
    this.error = message;
    this.setStatus('error');
  }

  private setStatus(status: BlePeerConnectionStatus): void {
    this.status = status;
    if (status !== 'error') this.error = undefined;
    this.notifyStatusListeners();
  }

  private notifyStatusListeners(): void {
    const snapshot = this.getSnapshot();
    for (const listener of [...this.statusListeners]) listener(snapshot);
  }
}

async function requestBluetoothPermissions(): Promise<void> {
  const permissions = Number(Platform.Version) >= 31
    ? [
      PermissionsAndroid.PERMISSIONS.BLUETOOTH_SCAN,
      PermissionsAndroid.PERMISSIONS.BLUETOOTH_CONNECT,
      PermissionsAndroid.PERMISSIONS.BLUETOOTH_ADVERTISE,
    ]
    : [PermissionsAndroid.PERMISSIONS.ACCESS_FINE_LOCATION];
  const result = await PermissionsAndroid.requestMultiple(permissions);
  const denied = permissions.some(permission => result[permission] !== PermissionsAndroid.RESULTS.GRANTED);
  if (denied) {
    throw new Error('Bluetooth permissions are required to pair the two devices.');
  }
}

export const blePeerTransport = new BlePeerTransport();
