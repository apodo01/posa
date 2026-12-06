#!/usr/bin/env node

/**
 * WebSocket Server for Broadcast Communication
 * This server enables real-time communication between React Native devices
 */

const WebSocket = require('ws');
const express = require('express');
const cors = require('cors');
const config = require('./config');
const { createRelayGuard, extractDeviceId } = require('./relay-security');

const guard = createRelayGuard(config);

const app = express();
const PORT = config.WS_PORT;

// Enable CORS with restrictions
app.use(cors({
  origin: config.CORS_ORIGINS,
  credentials: true
}));
app.use(express.json());

// Rate limiting middleware
const rateLimitStore = new Map();
function rateLimitMiddleware(req, res, next) {
  const ip = req.ip || req.connection.remoteAddress;
  const now = Date.now();
  const windowStart = now - config.RATE_LIMIT_WINDOW;

  if (!rateLimitStore.has(ip)) {
    rateLimitStore.set(ip, []);
  }

  const requests = rateLimitStore.get(ip);
  const validRequests = requests.filter(time => time > windowStart);

  if (validRequests.length >= config.RATE_LIMIT_MAX) {
    return res.status(429).json({ error: 'Too many requests' });
  }

  validRequests.push(now);
  rateLimitStore.set(ip, validRequests);
  next();
}

// Apply rate limiting and LAN + pairing-token auth to all HTTP routes
app.use(rateLimitMiddleware);
app.use(guard.httpMiddleware);

// Store connected clients and their information
const clients = new Map();
const channels = new Map(); // channel -> Set of client IDs

// HTTP endpoint for health check and configuration
app.get('/health', (req, res) => {
  res.json({
    status: 'ok',
    connectedClients: clients.size,
    channels: Array.from(channels.keys()),
    timestamp: new Date().toISOString(),
    auth: config.AUTH_REQUIRED ? 'enabled' : 'disabled',
    localNetworkOnly: config.LOCAL_NETWORK_ONLY !== false,
    rateLimit: `${config.RATE_LIMIT_MAX} requests per ${config.RATE_LIMIT_WINDOW}ms`
  });
});

// WebSocket server
const wss = new WebSocket.Server({
  port: PORT,
  verifyClient: (info, callback) => {
    const auth = guard.authorizeRequest(info.req);
    if (!auth.ok) {
      callback(false, auth.status, auth.error);
      return;
    }

    const parsed = new URL(info.req.url, `http://${info.req.headers.host || 'localhost'}`);
    const channel = parsed.searchParams.get('channel') || config.DEFAULT_CHANNEL;
    const deviceId = extractDeviceId(info.req);
    const slotCheck = guard.canAcquireChannelSlot(channel, deviceId);
    if (!slotCheck.ok) {
      callback(false, slotCheck.status, slotCheck.error);
      return;
    }

    callback(true);
  }
});

console.log(`🚀 WebSocket Broadcast Server starting on port ${PORT}`);

wss.on('connection', (ws, request) => {
  const url = new URL(request.url, `http://${request.headers.host || 'localhost'}`);
  const rawChannel = url.searchParams.get('channel') || config.DEFAULT_CHANNEL;
  const rawDeviceId = extractDeviceId(request);
  const slot = guard.acquireChannelSlot(rawChannel, rawDeviceId);
  if (!slot.ok) {
    ws.close(1008, slot.error);
    return;
  }
  const { channel, deviceId } = slot;

  console.log(`📱 Device connected: ${deviceId} on channel: ${channel}`);

  // Store client information
  clients.set(ws, {
    deviceId,
    channel,
    connectedAt: new Date(),
    lastHeartbeat: new Date()
  });

  // Add to channel
  if (!channels.has(channel)) {
    channels.set(channel, new Set());
  }
  channels.get(channel).add(deviceId);

  // Send welcome message
  ws.send(JSON.stringify({
    type: 'system',
    message: 'Connected to broadcast server',
    channel,
    timestamp: Date.now()
  }));

  // Handle incoming messages
  ws.on('message', (data) => {
    try {
      const message = JSON.parse(data.toString());

      // Update heartbeat for device tracking
      if (clients.has(ws)) {
        clients.get(ws).lastHeartbeat = new Date();
      }

      // Broadcast to all clients in the same channel (except sender)
      broadcastToChannel(channel, message, deviceId);

    } catch (error) {
      console.error('❌ Failed to parse WebSocket message:', error);
      ws.send(JSON.stringify({
        type: 'error',
        message: 'Invalid message format',
        timestamp: Date.now()
      }));
    }
  });

  // Handle client disconnection
  ws.on('close', () => {
    if (clients.has(ws)) {
      const clientInfo = clients.get(ws);
      console.log(`📱 Device disconnected: ${clientInfo.deviceId}`);

      // Remove from channel
      guard.releaseChannelSlot(clientInfo.channel, clientInfo.deviceId);
      if (channels.has(clientInfo.channel)) {
        channels.get(clientInfo.channel).delete(clientInfo.deviceId);

        // Clean up empty channels
        if (channels.get(clientInfo.channel).size === 0) {
          channels.delete(clientInfo.channel);
        }
      }

      clients.delete(ws);

      // Notify other clients in the same channel
      broadcastToChannel(clientInfo.channel, {
        type: 'device-disconnected',
        timestamp: Date.now()
      }, clientInfo.deviceId);
    }
  });

  // Handle errors
  ws.on('error', (error) => {
    console.error(`❌ WebSocket error for device ${deviceId}:`, error);
    ws.close();
  });
});

// Function to broadcast message to all clients in a channel
function broadcastToChannel(channel, message, excludeDeviceId) {
  const channelClients = channels.get(channel) || new Set();

  wss.clients.forEach(client => {
    if (client.readyState === WebSocket.OPEN) {
      const clientInfo = clients.get(client);
      if (clientInfo && clientInfo.channel === channel && clientInfo.deviceId !== excludeDeviceId) {
        try {
          client.send(JSON.stringify(message));
        } catch (error) {
          console.error('❌ Failed to send message to client:', error);
        }
      }
    }
  });
}

// Cleanup intervals tracking
const cleanupIntervals = [];

// Clean up inactive clients every 5 minutes
const cleanupInterval = setInterval(() => {
  const now = new Date();
  const timeout = 10 * 60 * 1000; // 10 minutes

  clients.forEach((clientInfo, ws) => {
    if (now.getTime() - clientInfo.lastHeartbeat.getTime() > timeout) {
      console.log(`⏰ Removing inactive device: ${clientInfo.deviceId}`);
      ws.close();
    }
  });
}, 5 * 60 * 1000);
cleanupIntervals.push(cleanupInterval);

// Graceful shutdown
function gracefulShutdown(signal) {
  console.log(`\n🛑 ${signal} received, shutting down WebSocket server...`);

  // Clear all intervals
  cleanupIntervals.forEach(interval => clearInterval(interval));

  wss.close(() => {
    console.log('✅ WebSocket server closed');
    process.exit(0);
  });
}

process.on('SIGINT', () => gracefulShutdown('SIGINT'));
process.on('SIGTERM', () => gracefulShutdown('SIGTERM'));

console.log(`
🌐 WebSocket Broadcast Server Ready!

📍 Server: ws://localhost:${PORT}
📋 Health Check: http://localhost:${PORT}/health

🔧 Usage:
1. Devices connect with: ws://localhost:${PORT}?channel=default
2. Messages are automatically broadcasted to all devices in the same channel
3. Use different channels to create separate communication groups

📊 Monitoring:
- Connected clients: ${clients.size}
- Active channels: ${channels.size}
`);
