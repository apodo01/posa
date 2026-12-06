const crypto = require('crypto');

function normalizeIp(rawIp) {
  if (!rawIp || typeof rawIp !== 'string') return '';
  let ip = rawIp.trim();
  if (ip.startsWith('::ffff:')) {
    ip = ip.slice(7);
  }
  const zoneIndex = ip.indexOf('%');
  if (zoneIndex !== -1) {
    ip = ip.slice(0, zoneIndex);
  }
  return ip.toLowerCase();
}

function parseIpv4Octets(ip) {
  const parts = ip.split('.');
  if (parts.length !== 4) return null;
  const octets = parts.map(part => (/^\d{1,3}$/.test(part) ? Number(part) : NaN));
  if (octets.some(n => !Number.isInteger(n) || n < 0 || n > 255)) return null;
  return octets;
}

/**
 * Returns true only for loopback, RFC1918 private LAN, and link-local addresses.
 */
function isLocalNetworkIp(rawIp) {
  const ip = normalizeIp(rawIp);
  if (!ip) return false;
  if (ip === '::1' || ip === 'localhost') return true;

  // IPv6 unique local (fc00::/7) and link-local (fe80::/10)
  if (ip.includes(':')) {
    return /^f[cd][0-9a-f]{2}:/i.test(ip) || /^fe[89ab][0-9a-f]:/i.test(ip);
  }

  const octets = parseIpv4Octets(ip);
  if (!octets) return false;
  const [a, b] = octets;
  if (a === 127) return true; // 127.0.0.0/8 loopback
  if (a === 10) return true; // 10.0.0.0/8 private
  if (a === 172 && b >= 16 && b <= 31) return true; // 172.16.0.0/12 private
  if (a === 192 && b === 168) return true; // 192.168.0.0/16 private
  if (a === 169 && b === 254) return true; // 169.254.0.0/16 link-local
  return false;
}

function extractToken(req, socketAuth) {
  if (socketAuth && typeof socketAuth.token === 'string' && socketAuth.token.trim()) {
    return socketAuth.token.trim();
  }

  const authHeader = req?.headers?.authorization;
  if (typeof authHeader === 'string' && authHeader.startsWith('Bearer ')) {
    const token = authHeader.slice(7).trim();
    if (token) return token;
  }

  const apiKeyHeader = req?.headers?.['x-api-key'];
  if (typeof apiKeyHeader === 'string' && apiKeyHeader.trim()) {
    return apiKeyHeader.trim();
  }

  if (req?.query && typeof req.query.token === 'string' && req.query.token.trim()) {
    return req.query.token.trim();
  }

  if (typeof req?.url === 'string') {
    try {
      const parsed = new URL(req.url, 'http://localhost');
      const queryToken = parsed.searchParams.get('token');
      if (queryToken && queryToken.trim()) return queryToken.trim();
    } catch {
      // Ignore malformed request URLs; verification will fail closed.
    }
  }

  return '';
}

function extractDeviceId(req, socketQuery) {
  if (socketQuery && typeof socketQuery.deviceId === 'string' && socketQuery.deviceId.trim()) {
    return socketQuery.deviceId.trim();
  }
  const headerId = req?.headers?.['x-device-id'];
  if (typeof headerId === 'string' && headerId.trim()) {
    return headerId.trim();
  }
  if (req?.query && typeof req.query.deviceId === 'string' && req.query.deviceId.trim()) {
    return req.query.deviceId.trim();
  }
  if (typeof req?.url === 'string') {
    try {
      const parsed = new URL(req.url, 'http://localhost');
      const queryId = parsed.searchParams.get('deviceId');
      if (queryId && queryId.trim()) return queryId.trim();
    } catch {
      // Ignore malformed URL.
    }
  }
  return '';
}

function verifyRelayToken(providedToken, expectedKey) {
  if (typeof providedToken !== 'string' || typeof expectedKey !== 'string') return false;
  if (!providedToken || !expectedKey) return false;
  const providedDigest = crypto.createHash('sha256').update(providedToken).digest();
  const expectedDigest = crypto.createHash('sha256').update(expectedKey).digest();
  return crypto.timingSafeEqual(providedDigest, expectedDigest);
}

/**
 * Creates shared LAN-only, token-auth, and 2-device channel pairing guards for relay servers.
 */
function createRelayGuard(config) {
  const localOnly = config.LOCAL_NETWORK_ONLY !== false;
  const authRequired = config.AUTH_REQUIRED !== false;
  const maxPeers = Number.isInteger(config.MAX_PEERS_PER_CHANNEL) && config.MAX_PEERS_PER_CHANNEL > 0
    ? config.MAX_PEERS_PER_CHANNEL
    : 2;
  const peerTtlMs = typeof config.INACTIVE_TIMEOUT === 'number' && config.INACTIVE_TIMEOUT > 0
    ? config.INACTIVE_TIMEOUT
    : 10 * 60 * 1000;

  const envKey = typeof process.env.RELAY_API_KEY === 'string' ? process.env.RELAY_API_KEY.trim() : '';
  const configuredKey = typeof config.API_KEY === 'string' ? config.API_KEY.trim() : '';
  const generatedKey = !envKey && !configuredKey ? crypto.randomBytes(16).toString('hex') : '';
  const activeApiKey = envKey || configuredKey || generatedKey;

  if (authRequired && generatedKey) {
    console.log(`🔐 Generated one-time relay pairing key: ${activeApiKey}`);
    console.log('   Enter this key on Device A and Device B (or set RELAY_API_KEY).');
  }

  // channel -> Map<deviceId, { count: number, lastSeen: number }>
  const channelPeers = new Map();

  function pruneStalePeers(channel) {
    const peers = channelPeers.get(channel);
    if (!peers) return null;
    const cutoff = Date.now() - peerTtlMs;
    for (const [id, entry] of peers.entries()) {
      if (entry.count === 0 && entry.lastSeen < cutoff) {
        peers.delete(id);
      }
    }
    if (peers.size === 0) {
      channelPeers.delete(channel);
      return null;
    }
    return peers;
  }

  function authorizeRequest(req, socketAuth) {
    const remoteIp = req?.ip || req?.socket?.remoteAddress || req?.connection?.remoteAddress || '';
    if (localOnly && !isLocalNetworkIp(remoteIp)) {
      return { ok: false, status: 403, error: 'Access denied: local network connections only' };
    }
    if (authRequired) {
      const token = extractToken(req, socketAuth);
      if (!verifyRelayToken(token, activeApiKey)) {
        return { ok: false, status: 401, error: 'Unauthorized: invalid or missing pairing key' };
      }
    }
    return { ok: true };
  }

  function canAcquireChannelSlot(channel, deviceId) {
    if (!deviceId || typeof deviceId !== 'string' || !deviceId.trim()) {
      return { ok: false, status: 400, error: 'Device ID is required for pairing' };
    }
    const cleanChannel = (typeof channel === 'string' && channel.trim()) || config.DEFAULT_CHANNEL || 'default';
    const cleanDeviceId = deviceId.trim();
    const peers = pruneStalePeers(cleanChannel);
    if (peers && !peers.has(cleanDeviceId) && peers.size >= maxPeers) {
      return {
        ok: false,
        status: 409,
        error: `Channel '${cleanChannel}' is already paired between ${maxPeers} devices`,
      };
    }
    return { ok: true, channel: cleanChannel, deviceId: cleanDeviceId };
  }

  function acquireChannelSlot(channel, deviceId, { persistent = true } = {}) {
    const check = canAcquireChannelSlot(channel, deviceId);
    if (!check.ok) return check;
    const peers = pruneStalePeers(check.channel) || new Map();

    const current = peers.get(check.deviceId) || { count: 0, lastSeen: Date.now() };
    current.lastSeen = Date.now();
    if (persistent) {
      current.count += 1;
    }
    peers.set(check.deviceId, current);
    channelPeers.set(check.channel, peers);
    return check;
  }

  function releaseChannelSlot(channel, deviceId) {
    if (!channel || !deviceId) return;
    const peers = channelPeers.get(channel);
    if (!peers || !peers.has(deviceId)) return;
    const current = peers.get(deviceId);
    current.count = Math.max(0, current.count - 1);
    if (current.count === 0) {
      peers.delete(deviceId);
    } else {
      peers.set(deviceId, current);
    }
    if (peers.size === 0) {
      channelPeers.delete(channel);
    }
  }

  function httpMiddleware(req, res, next) {
    const result = authorizeRequest(req);
    if (!result.ok) {
      return res.status(result.status).json({ error: result.error });
    }
    next();
  }

  function sanitizeConfig(cfg) {
    const copy = { ...cfg };
    delete copy.API_KEY;
    delete copy.JWT_SECRET;
    return copy;
  }

  return {
    activeApiKey,
    authorizeRequest,
    canAcquireChannelSlot,
    acquireChannelSlot,
    releaseChannelSlot,
    httpMiddleware,
    sanitizeConfig,
  };
}

module.exports = {
  isLocalNetworkIp,
  extractToken,
  extractDeviceId,
  verifyRelayToken,
  createRelayGuard,
};
