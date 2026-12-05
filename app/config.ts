// Client-side configuration for broadcast service
// In React Native, use react-native-config for environment variables

const config = {
  // Default server URLs
  WS_SERVER_URL: process.env.WS_SERVER_URL || 'ws://192.168.1.5:8090', // Update IP as needed
  HTTP_SERVER_URL: process.env.HTTP_SERVER_URL || 'http://192.168.1.5:3000',
  SOCKETIO_SERVER_URL: process.env.SOCKETIO_SERVER_URL || 'ws://192.168.1.5:8080',

  // Default channel
  DEFAULT_CHANNEL: process.env.DEFAULT_CHANNEL || 'default',

  // Transport settings
  HEARTBEAT_INTERVAL: parseInt(process.env.HEARTBEAT_INTERVAL || '30000'),
  RECONNECT_DELAY: parseInt(process.env.RECONNECT_DELAY || '1000'),
  MAX_RECONNECT_ATTEMPTS: parseInt(process.env.MAX_RECONNECT_ATTEMPTS || '5'),
};

export default config;
