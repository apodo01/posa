import { useEffect, useRef, useState, useCallback } from 'react';

export type WebSocketStatus = 'connecting' | 'open' | 'closing' | 'closed' | 'error';
type WebSocketMessageData = Parameters<NonNullable<WebSocket['onmessage']>>[0]['data'];
type WebSocketCloseEvent = Parameters<NonNullable<WebSocket['onclose']>>[0];

export interface UseWebSocketOptions {
  /** Whether to connect automatically on mount (default: true) */
  autoConnect?: boolean;
  /** Optional protocols for the WebSocket connection */
  protocols?: string | string[];
  /** Optional authentication token or headers (for future extensibility) */
  token?: string;
  /** Automatic reconnect (default true) */
  reconnect?: boolean;
  /** Reconnect interval in ms (default 3000) */
  reconnectInterval?: number;
  /** Called on message receive */
  onMessage?: (data: WebSocketMessageData) => void;
  /** Called on open */
  onOpen?: () => void;
  /** Called on close */
  onClose?: (ev: WebSocketCloseEvent) => void;
  /** Called on error */
  onError?: (ev: Event | WebSocketErrorEvent) => void;
}

export interface UseWebSocketReturn {
  status: WebSocketStatus;
  sendMessage: (msg: string | ArrayBuffer | Blob) => void;
  lastMessage: WebSocketMessageData | null;
  error: Event | null;
  connect: () => void;
  disconnect: () => void;
  ws: WebSocket | null;
}

export function useWebSocket(
  url: string,
  options: UseWebSocketOptions = {}
): UseWebSocketReturn {
  const [status, setStatus] = useState<WebSocketStatus>('closed');
  const [lastMessage, setLastMessage] = useState<WebSocketMessageData | null>(null);
  const [error, setError] = useState<Event | null>(null);
  const wsRef = useRef<WebSocket | null>(null);
  const reconnectTimeout = useRef<ReturnType<typeof setTimeout> | null>(null);
  const reconnectEnabled = options.reconnect !== false;
  const reconnectInterval = options.reconnectInterval || 3000;
  const autoConnect = options.autoConnect !== false;

  const connect = useCallback(() => {
    if (wsRef.current && (wsRef.current.readyState === WebSocket.OPEN || wsRef.current.readyState === WebSocket.CONNECTING)) {
      return;
    }
    setStatus('connecting');
    setError(null);
    try {
      // Optionally add token to URL or headers (for future secure auth)
      let wsUrl = url;
      if (options.token) {
        wsUrl += (url.includes('?') ? '&' : '?') + 'token=' + encodeURIComponent(options.token);
      }
      const ws = new WebSocket(wsUrl, options.protocols);
      wsRef.current = ws;

      ws.onopen = () => {
        setStatus('open');
        options.onOpen?.();
      };
      ws.onclose = (ev) => {
        setStatus('closed');
        options.onClose?.(ev);
        if (reconnectEnabled && !('wasClean' in ev && ev.wasClean)) {
          reconnectTimeout.current = setTimeout(connect, reconnectInterval);
        }
      };
      ws.onerror = (ev) => {
        setStatus('error');
        setError(ev);
        options.onError?.(ev);
      };
      ws.onmessage = (msg) => {
        setLastMessage(msg.data);
        options.onMessage?.(msg.data);
      };
    } catch (e: any) {
      setStatus('error');
      setError(e);
    }
  }, [url, options.protocols, options.token, reconnectEnabled, reconnectInterval, options.onMessage, options.onOpen, options.onClose, options.onError]);

  const disconnect = useCallback(() => {
    if (wsRef.current) {
      wsRef.current.close();
      wsRef.current = null;
      setStatus('closing');
    }
    if (reconnectTimeout.current) {
      clearTimeout(reconnectTimeout.current);
      reconnectTimeout.current = null;
    }
  }, []);

  const sendMessage = useCallback((msg: string | ArrayBuffer | Blob) => {
    if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
      wsRef.current.send(msg);
    }
  }, []);

  useEffect(() => {
    if (autoConnect) {
      connect();
    }
    return () => {
      disconnect();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [connect, autoConnect]);

  return {
    status,
    sendMessage,
    lastMessage,
    error,
    connect,
    disconnect,
    ws: wsRef.current,
  };
}
