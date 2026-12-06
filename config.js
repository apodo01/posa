// Central configuration for broadcast service and servers
// React Native compatible - no Node.js modules

const config = {
  // Server ports - standardized
  WS_PORT: 8080,           // WebSocket server
  HTTP_PORT: 3000,         // HTTP polling server
  SOCKETIO_PORT: 8081,     // Socket.IO server
  SIMPLE_WS_PORT: 8090,    // Simple WebSocket (legacy)

  // Default server URLs for cross-device communication
  // Use your computer's IP address here for cross-device testing
  WS_SERVER_URL: 'ws://192.168.1.100:8080',        // Replace with your computer's IP
  HTTP_SERVER_URL: 'http://192.168.1.100:3000',    // Replace with your computer's IP
  SOCKETIO_SERVER_URL: 'ws://192.168.1.100:8081',  // Replace with your computer's IP

  // Localhost URLs for development (when running on same device)
  WS_SERVER_URL_LOCAL: 'ws://localhost:8080',
  HTTP_SERVER_URL_LOCAL: 'http://localhost:3000',
  SOCKETIO_SERVER_URL_LOCAL: 'ws://localhost:8081',

  // Default channels
  DEFAULT_CHANNEL: 'default',

  // HTTP Polling
  POLLING_INTERVAL: 2000, // ms
  MAX_STORED_BROADCASTS: 1000,
  SAVE_INTERVAL: 10, // broadcasts

  // WebSocket settings
  HEARTBEAT_INTERVAL: 30000, // ms
  RECONNECT_DELAY: 1000, // ms
  MAX_RECONNECT_ATTEMPTS: 5,
  INACTIVE_TIMEOUT: 600000, // 10 minutes

  // Data directory (not used in React Native)
  DATA_DIR: './data',

  // CORS origins (not applicable in React Native)
  CORS_ORIGINS: ['http://localhost:3000', 'http://127.0.0.1:3000'],

  // Authentication & pairing settings (local network only, max 2 paired devices per channel)
  LOCAL_NETWORK_ONLY: true,
  MAX_PEERS_PER_CHANNEL: 2,
  AUTH_REQUIRED: true,
  API_KEY: null,

  // Rate limiting (not applicable in React Native)
  RATE_LIMIT_WINDOW: 60000, // 1 minute
  RATE_LIMIT_MAX: 100, // requests per window

  // Logging level
  LOG_LEVEL: 'info',
};

module.exports = config;
