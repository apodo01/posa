const WebSocket = require('ws');
const config = require('./config');

// Simple rate limiting store (in production, use Redis)
const rateLimitStore = new Map();

// Rate limiting function
function checkRateLimit(ip) {
  const now = Date.now();
  const windowStart = now - config.RATE_LIMIT_WINDOW;

  if (!rateLimitStore.has(ip)) {
    rateLimitStore.set(ip, []);
  }

  const requests = rateLimitStore.get(ip);
  // Remove old requests outside the window
  const validRequests = requests.filter(time => time > windowStart);

  if (validRequests.length >= config.RATE_LIMIT_MAX) {
    return false; // Rate limit exceeded
  }

  validRequests.push(now);
  rateLimitStore.set(ip, validRequests);
  return true;
}

// Authentication function
function authenticate(token) {
  if (!config.AUTH_REQUIRED) return true;
  if (!token) return false;

  // Simple token check (in production, use JWT verification)
  return token === config.API_KEY;
}

// Create WebSocket server on configured port
const wss = new WebSocket.Server({
  host: '0.0.0.0',
  port: config.SIMPLE_WS_PORT,
  // Add basic auth check
  verifyClient: (info, callback) => {
    const token = info.req.headers['sec-websocket-protocol'] ||
                  info.req.url.split('token=')[1]?.split('&')[0];

    if (config.AUTH_REQUIRED && !authenticate(token)) {
      callback(false, 401, 'Unauthorized');
      return;
    }

    // Rate limiting check
    const clientIP = info.req.socket.remoteAddress;
    if (!checkRateLimit(clientIP)) {
      callback(false, 429, 'Too Many Requests');
      return;
    }

    callback(true);
  }
});

console.log(`WebSocket server started on ws://localhost:${config.SIMPLE_WS_PORT}`);
console.log(`Authentication: ${config.AUTH_REQUIRED ? 'ENABLED' : 'DISABLED'}`);
console.log('Waiting for connections...');

// Store connected clients
const clients = new Map();

// Cleanup intervals
const cleanupIntervals = [];

wss.on('connection', function connection(ws, req) {
  const clientId = `client-${Date.now()}-${Math.random().toString(36).substr(2, 9)}`;
  clients.set(ws, { id: clientId, ip: req.socket.remoteAddress });
  
  console.log(`New client connected: ${clientId} from ${req.socket.remoteAddress}`);
  console.log(`Total connected clients: ${clients.size}`);

  // Send welcome message
  ws.send(JSON.stringify({
    type: 'server-info',
    value: 'Connected to WebSocket server',
    timestamp: Date.now(),
    deviceId: 'server'
  }));

  ws.on('message', function incoming(data) {
    try {
      const message = JSON.parse(data.toString());
      console.log(`Message from ${clientId}:`, message);
      
      // Broadcast message to all other connected clients
      clients.forEach((clientInfo, client) => {
        if (client !== ws && client.readyState === WebSocket.OPEN) {
          client.send(data.toString());
        }
      });
      
      // Log message details
      console.log(`Broadcasted ${message.type} message to ${clients.size - 1} other clients`);
      
    } catch (error) {
      console.error('Error parsing message:', error);
      console.log('Raw message:', data.toString());
    }
  });

  ws.on('close', function close() {
    clients.delete(ws);
    console.log(`Client ${clientId} disconnected`);
    console.log(`Total connected clients: ${clients.size}`);
  });

  ws.on('error', function error(err) {
    console.error(`WebSocket error for client ${clientId}:`, err);
  });
});

wss.on('error', function error(err) {
  console.error('WebSocket server error:', err);
});

// Log server stats every 30 seconds
const statsInterval = setInterval(() => {
  if (clients.size > 0) {
    console.log(`Server stats - Connected clients: ${clients.size}`);
    clients.forEach((clientInfo, client) => {
      console.log(`  - ${clientInfo.id} (${clientInfo.ip}) - State: ${client.readyState === WebSocket.OPEN ? 'OPEN' : 'CLOSED'}`);
    });
  }
}, 30000);
cleanupIntervals.push(statsInterval);

// Handle server shutdown gracefully
process.on('SIGINT', function() {
  console.log('\nShutting down WebSocket server...');

  // Clear all intervals
  cleanupIntervals.forEach(interval => clearInterval(interval));

  wss.close(function() {
    console.log('WebSocket server closed');
    process.exit(0);
  });
});
