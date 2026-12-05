#!/usr/bin/env node
import { WebSocketServer } from 'ws';
import http from 'http';
import url from 'url';

// Simple CLI args
const args = new Map();
for (let i = 2; i < process.argv.length; i += 1) {
  const a = process.argv[i];
  if (a.startsWith('--')) {
    const [k, v] = a.slice(2).split('=');
    if (v !== undefined) args.set(k, v);
    else if (i + 1 < process.argv.length && !process.argv[i + 1].startsWith('--')) args.set(k, process.argv[++i]);
    else args.set(k, 'true');
  }
}

const HOST = args.get('host') || process.env.HOST || '127.0.0.1';
const PORT = Number(args.get('port') || process.env.PORT || 8080);
const MAX_MSG_BYTES = 32 * 1024; // 32KB safety cap

// HTTP server for upgrade and basic health
const server = http.createServer((req, res) => {
  if (req.url === '/health') {
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ ok: true }));
    return;
  }
  res.writeHead(404);
  res.end();
});

const wss = new WebSocketServer({ noServer: true });

// Channel map: channelId -> Set<WebSocket>
const channels = new Map();

function getOrCreateChannel(id) {
  let set = channels.get(id);
  if (!set) {
    set = new Set();
    channels.set(id, set);
  }
  return set;
}

function cleanup(ws) {
  // Remove from all channels
  for (const [id, set] of channels.entries()) {
    if (set.has(ws)) {
      set.delete(ws);
      if (set.size === 0) channels.delete(id);
    }
  }
}

wss.on('connection', (ws, request, clientInfo) => {
  const { channelId, deviceId } = clientInfo;

  // Register into channel
  const ch = getOrCreateChannel(channelId);
  ch.add(ws);

  // Send welcome
  const hello = JSON.stringify({ type: 'server-info', value: 'connected', timestamp: Date.now(), deviceId: 'relay', channelId });
  try { ws.send(hello); } catch {}

  // Heartbeat handling
  ws.isAlive = true;
  ws.on('pong', () => { ws.isAlive = true; });

  ws.on('message', (data) => {
    try {
      if (typeof data === 'string') {
        if (data.length > MAX_MSG_BYTES) return; // drop oversized
        const msg = JSON.parse(data);
        // Broadcast to same channel except sender
        for (const peer of ch) {
          if (peer !== ws && peer.readyState === peer.OPEN) {
            try { peer.send(JSON.stringify(msg)); } catch {}
          }
        }
      } else if (Buffer.isBuffer(data)) {
        if (data.length > MAX_MSG_BYTES) return;
        // Binary not supported; ignore
      }
    } catch {
      // ignore malformed
    }
  });

  ws.on('close', () => {
    cleanup(ws);
  });
  ws.on('error', () => {
    cleanup(ws);
  });
});

// Health check interval
const interval = setInterval(() => {
  for (const ch of channels.values()) {
    for (const ws of ch) {
      if (ws.isAlive === false) { ws.terminate(); continue; }
      ws.isAlive = false;
      try { ws.ping(); } catch {}
    }
  }
}, 30000);

interval.unref?.();

server.on('upgrade', (req, socket, head) => {
  const { query } = url.parse(req.url, true);
  const channelId = typeof query.channel === 'string' && query.channel.trim() ? query.channel.trim() : 'default';
  const deviceId = typeof query.deviceId === 'string' && query.deviceId.trim() ? query.deviceId.trim() : 'unknown';

  wss.handleUpgrade(req, socket, head, (ws) => {
    wss.emit('connection', ws, req, { channelId, deviceId });
  });
});

server.listen(PORT, HOST, () => {
  console.log(`[ws-relay] listening on ws://${HOST}:${PORT}`);
  console.log(`[ws-relay] channels are query param ?channel=<id> (default="default")`);
});
