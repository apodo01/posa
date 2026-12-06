#!/usr/bin/env node

/**
 * Socket.IO Server for Broadcast Communication
 * This server enables real-time communication between React Native devices using Socket.IO
 */

const { Server } = require('socket.io');
const express = require('express');
const cors = require('cors');
const http = require('http');
const { spawn } = require('child_process');
const config = require('./config');
const { createRelayGuard, extractDeviceId } = require('./relay-security');

const guard = createRelayGuard(config);

const app = express();
const server = http.createServer(app);
const PORT = config.SOCKETIO_PORT;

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

// Mutable dynamic config initialized from static config
let dynamicConfig = { ...config };

// Store connected clients and their information
const clients = new Map();
const channels = new Map(); // channel -> Set of client IDs

// Socket.IO server
const io = new Server(server, {
  cors: {
    origin: config.CORS_ORIGINS,
    methods: ["GET", "POST"]
  }
});

io.use((socket, next) => {
  const auth = guard.authorizeRequest(socket.request, socket.handshake.auth);
  if (!auth.ok) {
    return next(new Error(auth.error));
  }

  const channel = socket.handshake.query.channel || dynamicConfig.DEFAULT_CHANNEL;
  const deviceId = extractDeviceId(socket.request, socket.handshake.query);
  const slotCheck = guard.canAcquireChannelSlot(channel, deviceId);
  if (!slotCheck.ok) {
    return next(new Error(slotCheck.error));
  }

  socket.data.pairingChannel = slotCheck.channel;
  socket.data.pairingDeviceId = slotCheck.deviceId;
  next();
});

console.log(`🚀 Socket.IO Broadcast Server starting on port ${PORT}`);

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

// Get current dynamic config (without secrets)
app.get('/config', (req, res) => {
  res.json(guard.sanitizeConfig(dynamicConfig));
});

// Update dynamic config (only certain fields)
app.post('/config', (req, res) => {
  const allowedFields = ['DEFAULT_CHANNEL'];
  const updates = req.body;

  for (const key in updates) {
    if (allowedFields.includes(key)) {
      dynamicConfig[key] = updates[key];
      console.log(`🔧 Config updated: ${key} = ${updates[key]}`);
    } else {
      return res.status(400).json({ error: `Field '${key}' is not allowed to be updated` });
    }
  }

  res.json({ message: 'Config updated successfully', config: guard.sanitizeConfig(dynamicConfig) });
});

// Server control endpoints (localhost only for security)
const isLocalhost = (req) => {
  return req.ip === '127.0.0.1' || req.ip === '::1' || req.connection.remoteAddress === '127.0.0.1';
};

app.post('/control/stop', (req, res) => {
  if (!isLocalhost(req)) {
    return res.status(403).json({ error: 'Access denied: only localhost allowed' });
  }

  console.log('🛑 Stopping server via API...');
  res.json({ message: 'Server stopping...' });

  // Gracefully close server and exit
  setTimeout(() => {
    server.close(() => {
      console.log('✅ Server stopped');
      process.exit(0);
    });
  }, 1000);
});

app.post('/control/restart', (req, res) => {
  if (!isLocalhost(req)) {
    return res.status(403).json({ error: 'Access denied: only localhost allowed' });
  }

  console.log('🔄 Restarting server via API...');
  res.json({ message: 'Server restarting...' });

  // Spawn new server process
  const child = spawn('node', [__filename], {
    detached: true,
    stdio: 'inherit'
  });

  child.unref();

  // Exit current process after a short delay
  setTimeout(() => {
    server.close(() => {
      console.log('✅ Server restarted');
      process.exit(0);
    });
  }, 1000);
});

io.on('connection', (socket) => {
  const slot = guard.acquireChannelSlot(socket.data.pairingChannel, socket.data.pairingDeviceId);
  if (!slot.ok) {
    socket.emit('error', { message: slot.error, timestamp: Date.now() });
    socket.disconnect(true);
    return;
  }
  const { deviceId, channel } = slot;

  console.log(`📱 Device connected: ${deviceId} on channel: ${channel}`);

  // Store client information
  clients.set(socket.id, {
    deviceId,
    channel,
    connectedAt: new Date(),
    lastHeartbeat: new Date()
  });

  // Join channel room
  socket.join(channel);

  // Add to channel tracking
  if (!channels.has(channel)) {
    channels.set(channel, new Set());
  }
  channels.get(channel).add(deviceId);

  // Send welcome message
  socket.emit('system', {
    message: 'Connected to broadcast server',
    channel,
    timestamp: Date.now()
  });

  // Handle incoming messages
  socket.on('broadcast', (message) => {
    try {
      // Update heartbeat for device tracking
      if (clients.has(socket.id)) {
        clients.get(socket.id).lastHeartbeat = new Date();
      }

      // Broadcast to all clients in the same channel (except sender)
      socket.to(channel).emit('broadcast', message);

    } catch (error) {
      console.error('❌ Failed to process Socket.IO message:', error);
      socket.emit('error', {
        message: 'Failed to process message',
        timestamp: Date.now()
      });
    }
  });

  // Handle heartbeat
  socket.on('heartbeat', () => {
    if (clients.has(socket.id)) {
      clients.get(socket.id).lastHeartbeat = new Date();
    }
  });

  // Handle client disconnection
  socket.on('disconnect', () => {
    if (clients.has(socket.id)) {
      const clientInfo = clients.get(socket.id);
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

      // Notify other clients in the same channel
      socket.to(clientInfo.channel).emit('device-disconnected', {
        timestamp: Date.now()
      });

      clients.delete(socket.id);
    }
  });

  // Handle errors
  socket.on('error', (error) => {
    console.error(`❌ Socket.IO error for device ${deviceId}:`, error);
  });
});

// Cleanup intervals tracking
const cleanupIntervals = [];

// Clean up inactive clients every 5 minutes
const cleanupInterval = setInterval(() => {
  const now = new Date();
  const timeout = 10 * 60 * 1000; // 10 minutes

  clients.forEach((clientInfo, socketId) => {
    if (now.getTime() - clientInfo.lastHeartbeat.getTime() > timeout) {
      console.log(`⏰ Removing inactive device: ${clientInfo.deviceId}`);
      const socket = io.sockets.sockets.get(socketId);
      if (socket) {
        socket.disconnect();
      }
    }
  });
}, 5 * 60 * 1000);
cleanupIntervals.push(cleanupInterval);

// Graceful shutdown
function gracefulShutdown(signal) {
  console.log(`\n🛑 ${signal} received, shutting down Socket.IO server...`);

  // Clear all intervals
  cleanupIntervals.forEach(interval => clearInterval(interval));

  server.close(() => {
    console.log('✅ Socket.IO server closed');
    process.exit(0);
  });
}

process.on('SIGINT', () => gracefulShutdown('SIGINT'));
process.on('SIGTERM', () => gracefulShutdown('SIGTERM'));

server.listen(PORT, () => {
  console.log(`\n🌐 Socket.IO Broadcast Server Ready!\n`);
  console.log(`📍 Server: ws://localhost:${PORT}`);
  console.log(`📋 Health Check: http://localhost:${PORT}/health`);
  console.log(`\n🔧 Usage:`);
  console.log(`1. Devices connect with: ws://localhost:${PORT}?channel=default`);
  console.log(`2. Messages are automatically broadcasted to all devices in the same channel`);
  console.log(`3. Use different channels to create separate communication groups`);
  console.log(`\n📊 Monitoring:`);
  console.log(`- Connected clients: ${clients.size}`);
  console.log(`- Active channels: ${channels.size}`);
});
