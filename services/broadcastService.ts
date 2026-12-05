// Simple in-memory broadcast placeholder for cross-device messages.
// Replace the transport later (e.g., WebSocket, Firebase, REST push, BLE) without changing callers.

export type ScanResultPayload = {
  type: 'scanResult';
  ticketId?: string;
  message?: string;
  isWin?: boolean | null;
  payout?: number; // in DH
  at: number; // epoch ms
};


export type RandomNumberPayload = {
  type: 'randomNumber';
  number: string; // generated number as string
  at: number; // epoch ms
};


export type LiveInputItem = {
  number: string;
  price: number;
  isComplete?: boolean; // Optional flag
};

export type LiveInputPayload = {
  type: 'liveInput';
  items: LiveInputItem[];
  partialData?: { // Add partial data field
    numbers: string[];
    prices: string[];
    selectedCell?: { row: number; col: number };
  };
  at: number;
};

export type BroadcastPayload = ScanResultPayload | RandomNumberPayload | LiveInputPayload ;

// Transport abstraction. Default is no-op (in-memory only).
export interface BroadcastTransport {
  // Send payload to the transport (e.g., server) so device B can receive it.
  send(payload: BroadcastPayload): Promise<void>;
  // Subscribe to incoming payloads from transport. Return unsubscribe fn.
  subscribe(cb: (payload: BroadcastPayload) => void): () => void;
  // Get connection status
  getConnectionStatus(): 'connected' | 'disconnected' | 'error';
  // Optional: disconnect method for cleanup
  disconnect?(): void;
}

class NoopTransport implements BroadcastTransport {
  subscribe() {
    // No remote transport; nothing to unsubscribe.
    return () => {};
  }
  async send() {
    // No remote transport; do nothing.
  }
  getConnectionStatus(): 'connected' | 'disconnected' | 'error' {
    return 'connected'; // No-op is always "connected"
  }
}

// Socket.IO Transport Implementation
import { io, Socket } from 'socket.io-client';

class SocketIOTransport implements BroadcastTransport {
  private socket: Socket | null = null;
  private listeners: Array<(payload: BroadcastPayload) => void> = [];
  private messageQueue: BroadcastPayload[] = [];
  private deviceId: string;
  private channel: string;
  private serverUrl: string;

  constructor(url: string, deviceId?: string, channel?: string) {
    this.deviceId = deviceId || `device-${Date.now()}`;
    this.channel = channel || 'default'; // TODO: use config.DEFAULT_CHANNEL when config is available
    this.serverUrl = url;

    console.log(`[Socket.IO] Connecting to: ${this.serverUrl}`);
    this.connect();
  }

  private connect() {
    try {
      this.socket = io(this.serverUrl, {
        query: {
          deviceId: this.deviceId,
          channel: this.channel
        },
        transports: ['websocket']
      });

      this.socket.on('connect', () => {
        console.log('[Socket.IO] Connected to', this.serverUrl);
        // Send any queued messages
        this.flushMessageQueue();
      });

      this.socket.on('broadcast', (payload: BroadcastPayload) => {
        // Notify all listeners
        this.listeners.forEach(cb => {
          try {
            cb(payload);
          } catch (error) {
            console.error('[Socket.IO] Listener error:', error);
          }
        });
      });

      this.socket.on('disconnect', () => {
        console.log('[Socket.IO] Disconnected from server');
      });

      this.socket.on('error', (error) => {
        console.error('[Socket.IO] Connection error:', error);
      });

      // Send heartbeat every 30 seconds
      setInterval(() => {
        if (this.socket && this.socket.connected) {
          this.socket.emit('heartbeat');
        }
      }, 30000);

    } catch (error) {
      console.error('[Socket.IO] Failed to create connection:', error);
      setTimeout(() => this.connect(), 1000);
    }
  }

  async send(payload: BroadcastPayload): Promise<void> {
    if (this.socket && this.socket.connected) {
      this.socket.emit('broadcast', payload);
    } else {
      // Queue message for later sending
      this.messageQueue.push(payload);
      console.log('[Socket.IO] Message queued, queue length:', this.messageQueue.length);
    }
  }

  private flushMessageQueue() {
    while (this.messageQueue.length > 0 && this.socket && this.socket.connected) {
      const payload = this.messageQueue.shift();
      if (payload) {
        this.socket.emit('broadcast', payload);
        console.log('[Socket.IO] Sent queued message');
      }
    }
  }

  subscribe(cb: (payload: BroadcastPayload) => void): () => void {
    this.listeners.push(cb);
    return () => {
      this.listeners = this.listeners.filter(listener => listener !== cb);
    };
  }

  getConnectionStatus(): 'connected' | 'disconnected' | 'error' {
    if (!this.socket) return 'disconnected';
    return this.socket.connected ? 'connected' : 'error';
  }

  disconnect() {
    if (this.socket) {
      this.socket.disconnect();
      this.socket = null;
    }
  }
}

// WebSocket Transport Implementation
class WebSocketTransport implements BroadcastTransport {
  private ws: WebSocket | null = null;
  private reconnectAttempts = 0;
  private maxReconnectAttempts = 5;
  private reconnectDelay = 1000;
  private listeners: Array<(payload: BroadcastPayload) => void> = [];
  private messageQueue: BroadcastPayload[] = [];
  private deviceId: string;
  private channel: string;
  private serverUrl: string;

  constructor(url: string, deviceId?: string, channel?: string) {
    this.deviceId = deviceId || `device-${Date.now()}`;
    this.channel = channel || 'default'; // TODO: use config.DEFAULT_CHANNEL when config is available

    // Append query parameters for handshake (without deviceId)
    const wsUrl = new URL(url);
    wsUrl.searchParams.set('channel', this.channel);
    this.serverUrl = wsUrl.toString();

    console.log(`[WebSocket] Connecting to: ${this.serverUrl}`);
    this.connect();
  }

  private connect() {
    try {
      this.ws = new WebSocket(this.serverUrl);

      this.ws.onopen = () => {
        console.log('[WebSocket] Connected to', this.serverUrl);
        this.reconnectAttempts = 0;
        this.reconnectDelay = 1000;
        // Send any queued messages
        this.flushMessageQueue();
      };

      this.ws.onmessage = (event) => {
        try {
          const payload = JSON.parse(event.data);
          // Notify all listeners
          this.listeners.forEach(cb => {
            try {
              cb(payload);
            } catch (error) {
              console.error('[WebSocket] Listener error:', error);
            }
          });
        } catch (error) {
          console.error('[WebSocket] Failed to parse message:', error);
        }
      };

      this.ws.onerror = (error) => {
        console.error('[WebSocket] Connection error:', error);
      };

      this.ws.onclose = (event) => {
        console.log('[WebSocket] Connection closed:', event.code, event.reason);
        this.attemptReconnect();
      };

    } catch (error) {
      console.error('[WebSocket] Failed to create connection:', error);
      this.attemptReconnect();
    }
  }

  private attemptReconnect() {
    if (this.reconnectAttempts < this.maxReconnectAttempts) {
      this.reconnectAttempts++;
      console.log(`[WebSocket] Attempting to reconnect (${this.reconnectAttempts}/${this.maxReconnectAttempts}) in ${this.reconnectDelay}ms`);

      setTimeout(() => {
        this.connect();
      }, this.reconnectDelay);

      // Exponential backoff
      this.reconnectDelay = Math.min(this.reconnectDelay * 2, 30000); // Max 30 seconds
    } else {
      console.error('[WebSocket] Max reconnection attempts reached');
    }
  }

  async send(payload: BroadcastPayload): Promise<void> {
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      this.ws.send(JSON.stringify(payload));
    } else {
      // Queue message for later sending
      this.messageQueue.push(payload);
      console.log('[WebSocket] Message queued, queue length:', this.messageQueue.length);
    }
  }

  private flushMessageQueue() {
    while (this.messageQueue.length > 0 && this.ws && this.ws.readyState === WebSocket.OPEN) {
      const payload = this.messageQueue.shift();
      if (payload) {
        this.ws.send(JSON.stringify(payload));
        console.log('[WebSocket] Sent queued message');
      }
    }
  }

  subscribe(cb: (payload: BroadcastPayload) => void): () => void {
    this.listeners.push(cb);
    return () => {
      this.listeners = this.listeners.filter(listener => listener !== cb);
    };
  }

  getConnectionStatus(): 'connected' | 'disconnected' | 'error' {
    if (!this.ws) return 'disconnected';
    switch (this.ws.readyState) {
      case WebSocket.CONNECTING: return 'error';
      case WebSocket.OPEN: return 'connected';
      case WebSocket.CLOSING:
      case WebSocket.CLOSED:
      default: return 'disconnected';
    }
  }

  disconnect() {
    if (this.ws) {
      this.ws.close();
      this.ws = null;
    }
  }
}

// HTTP Transport Implementation
class HTTPTransport implements BroadcastTransport {
  private baseUrl: string;
  private pollingInterval: ReturnType<typeof setTimeout> | null = null;
  private listeners: Array<(payload: BroadcastPayload) => void> = [];
  private lastTimestamp = 0;
  private isPolling = false;

  constructor(baseUrl: string) {
    this.baseUrl = baseUrl.endsWith('/') ? baseUrl.slice(0, -1) : baseUrl;
    this.startPolling();
  }

  private async startPolling() {
    if (this.isPolling) return;

    this.isPolling = true;
    const poll = async () => {
      try {
        // Send any pending messages first
        await this.sendPendingMessages();

        // Poll for new messages
        const response = await fetch(`${this.baseUrl}/broadcasts?since=${this.lastTimestamp}`);
        if (response.ok) {
          const payloads: BroadcastPayload[] = await response.json();

          // Process payloads in chronological order
          payloads
            .filter(payload => payload.at > this.lastTimestamp)
            .sort((a, b) => a.at - b.at)
            .forEach(payload => {
              this.listeners.forEach(cb => {
                try {
                  cb(payload);
                } catch (error) {
                  console.error('[HTTP] Listener error:', error);
                }
              });
              this.lastTimestamp = Math.max(this.lastTimestamp, payload.at);
            });
        }
      } catch (error) {
        console.error('[HTTP] Polling error:', error);
      }

      if (this.isPolling) {
        this.pollingInterval = setTimeout(poll, 2000); // Poll every 2 seconds
      }
    };

    await poll(); // Initial poll
  }

  private async sendPendingMessages() {
    // This would need to be implemented to store pending messages when offline
    // For now, we'll just try to send current messages
  }

  async send(payload: BroadcastPayload): Promise<void> {
    try {
      const response = await fetch(`${this.baseUrl}/broadcast`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(payload),
      });

      if (!response.ok) {
        throw new Error(`HTTP ${response.status}: ${response.statusText}`);
      }
    } catch (error) {
      console.error('[HTTP] Send failed:', error);
      // Could implement offline queue here
      throw error;
    }
  }

  subscribe(cb: (payload: BroadcastPayload) => void): () => void {
    this.listeners.push(cb);
    return () => {
      this.listeners = this.listeners.filter(listener => listener !== cb);
    };
  }

  stopPolling() {
    this.isPolling = false;
    if (this.pollingInterval) {
      clearTimeout(this.pollingInterval);
      this.pollingInterval = null;
    }
  }

  getConnectionStatus(): 'connected' | 'disconnected' | 'error' {
    // HTTP transport doesn't have persistent connection status
    return 'connected';
  }
}

class BroadcastService {
  private transports: BroadcastTransport[] = [];
  private transportUnsubscribers = new Map<BroadcastTransport, () => void>();
  private listeners: Array<(payload: BroadcastPayload) => void> = [];
  private lastPayload: BroadcastPayload | null = null;
  private messageCache: Map<string, BroadcastPayload> = new Map(); // For deduplication
  private cacheSize = 100; // Keep last 100 messages for deduplication

  constructor(transport?: BroadcastTransport) {
    this.transports = transport ? [transport] : [new NoopTransport()];
    this.transports.forEach(t => this.attachTransport(t));
  }

  setTransport(t: BroadcastTransport) {
    if (this.transports.length === 1 && this.transports[0] === t) {
      return;
    }

    this.transports.forEach(transport => {
      if (transport && 'stopPolling' in transport) {
        (transport as any).stopPolling();
      }
      if (transport && 'disconnect' in transport) {
        (transport as any).disconnect();
      }
      this.transportUnsubscribers.get(transport)?.();
      this.transportUnsubscribers.delete(transport);
    });

    this.transports = [t];
    this.attachTransport(t);
  }

  addTransport(t: BroadcastTransport) {
    if (this.transports.includes(t)) {
      return;
    }
    this.transports.push(t);
    this.attachTransport(t);
  }

  removeTransport(t: BroadcastTransport) {
    const index = this.transports.indexOf(t);
    if (index > -1) {
      this.transports.splice(index, 1);
      this.transportUnsubscribers.get(t)?.();
      this.transportUnsubscribers.delete(t);
    }
  }

  // Publish from device A (sender). Also echoes locally for preview.
  async publish(payload: BroadcastPayload) {
    // Generate unique key for deduplication
    const messageKey = this.generateMessageKey(payload);

    // Check for duplicates
    if (this.messageCache.has(messageKey)) {
      console.log('Duplicate message detected, skipping:', payload.type);
      return;
    }

    this.rememberMessage(messageKey, payload);
    this.lastPayload = payload;
    this.emit(payload);
    // Send to all transports
    const sendPromises = this.transports.map(transport =>
      transport.send(payload).catch(e => {
        console.warn('Broadcast transport send failed.', e);
      })
    );
    await Promise.all(sendPromises);
  }

  receive(payload: BroadcastPayload) {
    const messageKey = this.generateMessageKey(payload);
    if (this.messageCache.has(messageKey)) {
      return;
    }

    this.rememberMessage(messageKey, payload);
    this.lastPayload = payload;
    this.emit(payload);
  }

  private rememberMessage(messageKey: string, payload: BroadcastPayload) {
    this.messageCache.set(messageKey, payload);
    if (this.messageCache.size > this.cacheSize) {
      const firstKey = this.messageCache.keys().next().value;
      if (firstKey !== undefined) {
        this.messageCache.delete(firstKey);
      }
    }
  }

  private attachTransport(transport: BroadcastTransport) {
    const unsubscribe = transport.subscribe(payload => this.receive(payload));
    this.transportUnsubscribers.set(transport, unsubscribe);
  }

  private generateMessageKey(payload: BroadcastPayload): string {
    // Create a unique key based on payload content and timestamp
    const content = JSON.stringify({
      type: payload.type,
      data: payload,
      timestamp: Math.floor(payload.at / 1000) // Round to second for near-duplicate detection
    });
    // Use a simple hash function instead of btoa for better compatibility
    let hash = 0;
    for (let i = 0; i < content.length; i++) {
      const char = content.charCodeAt(i);
      hash = ((hash << 5) - hash) + char;
      hash = hash & hash; // Convert to 32-bit integer
    }
    return Math.abs(hash).toString();
  }

  // Subscribe locally (used by Receiver page). Returns unsubscribe.
  subscribe(cb: (payload: BroadcastPayload) => void) {
    this.listeners.push(cb);
    return () => {
      this.listeners = this.listeners.filter((fn) => fn !== cb);
    };
  }

  getLast(): BroadcastPayload | null {
    return this.lastPayload;
  }

  getTransportStatus(): { type: string; status: string }[] {
    return this.transports.map(transport => {
      const transportType = transport.constructor.name;
      const status = transport && 'getConnectionStatus' in transport
        ? (transport as any).getConnectionStatus()
        : 'unknown';

      return { type: transportType, status };
    });
  }

  private emit(payload: BroadcastPayload) {
    for (const cb of [...this.listeners]) {
      try { cb(payload); } catch (e) { console.warn('broadcast listener error', e); }
    }
  }
}

export const broadcastService = new BroadcastService();

// Export transport classes for configuration
export { SocketIOTransport, WebSocketTransport, HTTPTransport, NoopTransport };
