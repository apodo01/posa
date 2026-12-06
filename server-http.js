#!/usr/bin/env node

/**
 * HTTP Server for Broadcast Communication
 * This server provides REST endpoints for polling-based communication
 */

const express = require('express');
const cors = require('cors');
const fs = require('fs').promises;
const path = require('path');
const config = require('./config');
const { createRelayGuard, extractDeviceId } = require('./relay-security');

const guard = createRelayGuard(config);

const app = express();
const PORT = config.HTTP_PORT;

// In-memory storage (in production, use a database)
let broadcasts = [];
let broadcastId = 0;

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

// Apply rate limiting and LAN + pairing-token auth to all routes
app.use(rateLimitMiddleware);
app.use(guard.httpMiddleware);

// Ensure data directory exists
const DATA_DIR = path.join(__dirname, 'data');
async function ensureDataDir() {
  try {
    await fs.access(DATA_DIR);
  } catch {
    await fs.mkdir(DATA_DIR, { recursive: true });
  }
}

// Load broadcasts from file (for persistence)
async function loadBroadcasts() {
  try {
    const data = await fs.readFile(path.join(DATA_DIR, 'broadcasts.json'), 'utf8');
    const saved = JSON.parse(data);
    broadcasts = saved.broadcasts || [];
    broadcastId = saved.nextId || 0;
  } catch (error) {
    // File doesn't exist, start fresh
    broadcasts = [];
    broadcastId = 0;
  }
}

// Save broadcasts to file
async function saveBroadcasts() {
  try {
    await ensureDataDir();
    await fs.writeFile(
      path.join(DATA_DIR, 'broadcasts.json'),
      JSON.stringify({ broadcasts, nextId: broadcastId }, null, 2)
    );
  } catch (error) {
    console.error('Failed to save broadcasts:', error);
  }
}

// Load data on startup
loadBroadcasts().then(() => {
  console.log(`📦 Loaded ${broadcasts.length} stored broadcasts`);
});

// Health check endpoint
app.get('/health', (req, res) => {
  res.json({
    status: 'ok',
    storedBroadcasts: broadcasts.length,
    uptime: process.uptime(),
    timestamp: new Date().toISOString(),
    auth: config.AUTH_REQUIRED ? 'enabled' : 'disabled',
    localNetworkOnly: config.LOCAL_NETWORK_ONLY !== false,
    rateLimit: `${config.RATE_LIMIT_MAX} requests per ${config.RATE_LIMIT_WINDOW}ms`
  });
});

// Get broadcasts since timestamp (for polling)
app.get('/broadcasts', (req, res) => {
  const since = parseInt(req.query.since) || 0;
  const channel = req.query.channel || config.DEFAULT_CHANNEL;
  const deviceId = extractDeviceId(req);
  const slot = guard.acquireChannelSlot(channel, deviceId, { persistent: false });
  if (!slot.ok) {
    return res.status(slot.status).json({ error: slot.error });
  }

  const filteredBroadcasts = broadcasts
    .filter(b => b.at > since && (b.channel || config.DEFAULT_CHANNEL) === slot.channel)
    .sort((a, b) => a.at - b.at); // Chronological order

  res.json(filteredBroadcasts);
});

// Send a broadcast message
app.post('/broadcast', async (req, res) => {
  try {
    const payload = req.body;
    const channel = payload?.channel || req.query.channel || config.DEFAULT_CHANNEL;
    const deviceId = extractDeviceId(req) || (typeof payload?.deviceId === 'string' ? payload.deviceId.trim() : '');
    const slot = guard.acquireChannelSlot(channel, deviceId, { persistent: false });
    if (!slot.ok) {
      return res.status(slot.status).json({ error: slot.error });
    }

    if (!payload || !payload.type) {
      return res.status(400).json({
        error: 'Invalid payload',
        message: 'Payload must include a type field'
      });
    }

    // Input validation and sanitization
    if (typeof payload.type !== 'string' || payload.type.length > 50) {
      return res.status(400).json({
        error: 'Invalid payload',
        message: 'Type must be a string with max 50 characters'
      });
    }

    // Add metadata
    const broadcast = {
      id: ++broadcastId,
      ...payload,
      channel: slot.channel,
      deviceId: slot.deviceId,
      receivedAt: Date.now(),
      ip: req.ip || req.connection.remoteAddress
    };

    // Store broadcast
    broadcasts.push(broadcast);

    // Keep only last 1000 broadcasts to prevent memory issues
    if (broadcasts.length > config.MAX_STORED_BROADCASTS) {
      broadcasts = broadcasts.slice(-config.MAX_STORED_BROADCASTS);
    }

    // Save to disk periodically (every 10 broadcasts)
    if (broadcastId % config.SAVE_INTERVAL === 0) {
      await saveBroadcasts();
    }

    console.log(`📨 Broadcast stored: ${broadcast.type} (${broadcast.id})`);

    res.json({
      success: true,
      id: broadcast.id,
      stored: broadcasts.length
    });

  } catch (error) {
    console.error('❌ Failed to store broadcast:', error);
    res.status(500).json({
      error: 'Internal server error',
      message: error.message
    });
  }
});

// Get broadcasts for a specific device/channel
app.get('/broadcasts/:deviceId', (req, res) => {
  const deviceId = req.params.deviceId;
  const since = parseInt(req.query.since) || 0;

  const deviceBroadcasts = broadcasts
    .filter(b => b.deviceId === deviceId && b.at > since)
    .sort((a, b) => a.at - b.at);

  res.json(deviceBroadcasts);
});

// Delete old broadcasts (cleanup endpoint)
app.delete('/broadcasts', async (req, res) => {
  const olderThan = parseInt(req.query.olderThan) || (Date.now() - 24 * 60 * 60 * 1000); // 24 hours ago

  const initialCount = broadcasts.length;
  broadcasts = broadcasts.filter(b => b.at > olderThan);

  await saveBroadcasts();

  res.json({
    deleted: initialCount - broadcasts.length,
    remaining: broadcasts.length
  });
});

// Get server statistics
app.get('/stats', (req, res) => {
  const now = Date.now();
  const last24h = broadcasts.filter(b => b.at > (now - 24 * 60 * 60 * 1000));
  const lastHour = broadcasts.filter(b => b.at > (now - 60 * 60 * 1000));

  const typeStats = broadcasts.reduce((acc, b) => {
    acc[b.type] = (acc[b.type] || 0) + 1;
    return acc;
  }, {});

  res.json({
    totalBroadcasts: broadcasts.length,
    broadcastsLast24h: last24h.length,
    broadcastsLastHour: lastHour.length,
    typeDistribution: typeStats,
    channels: [...new Set(broadcasts.map(b => b.channel || 'default'))]
  });
});

// Error handling middleware
app.use((error, req, res, next) => {
  console.error('❌ Unhandled error:', error);
  res.status(500).json({
    error: 'Internal server error',
    message: error.message
  });
});

// 404 handler
app.use((req, res) => {
  res.status(404).json({
    error: 'Not found',
    message: `Endpoint ${req.method} ${req.path} not found`
  });
});

// Graceful shutdown
process.on('SIGINT', async () => {
  console.log('\n🛑 Shutting down HTTP server...');
  await saveBroadcasts();
  process.exit(0);
});

process.on('SIGTERM', async () => {
  console.log('\n🛑 SIGTERM received, shutting down...');
  await saveBroadcasts();
  process.exit(0);
});

// Start server
app.listen(PORT, '0.0.0.0', () => {
  console.log(`
🌐 HTTP Broadcast Server Ready!

📍 Server: http://0.0.0.0:${PORT}
📋 Health Check: http://0.0.0.0:${PORT}/health
📊 Statistics: http://0.0.0.0:${PORT}/stats

🔧 API Endpoints:
• POST /broadcast     - Send a broadcast message
• GET  /broadcasts   - Get broadcasts since timestamp
• GET  /broadcasts/:deviceId - Get broadcasts for specific device
• DELETE /broadcasts  - Clean up old broadcasts
• GET  /stats        - Server statistics

📦 Storage:
• Broadcasts stored in memory and persisted to disk
• Automatic cleanup to prevent memory issues
• Last 1000 broadcasts kept in memory

🚀 Usage:
1. Send: POST http://0.0.0.0:${PORT}/broadcast
   Body: { "type": "liveInput", "items": [...], "at": 1234567890 }

2. Receive: GET http://0.0.0.0:${PORT}/broadcasts?since=1234567890
   Returns all broadcasts newer than the timestamp

💡 For Expo Dev Client, use your computer's IP address instead of localhost
`);
});

module.exports = app;
