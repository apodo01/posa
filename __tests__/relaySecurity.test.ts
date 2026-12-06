import { isLocalNetworkIp, createRelayGuard } from '../relay-security';

describe('relay-security (LAN only + pairing key + A/B exclusive channel)', () => {
  it('allows only loopback and private LAN IPs', () => {
    expect(isLocalNetworkIp('127.0.0.1')).toBe(true);
    expect(isLocalNetworkIp('::1')).toBe(true);
    expect(isLocalNetworkIp('::ffff:192.168.1.42')).toBe(true);
    expect(isLocalNetworkIp('10.0.5.12')).toBe(true);
    expect(isLocalNetworkIp('172.16.0.1')).toBe(true);
    expect(isLocalNetworkIp('172.31.255.254')).toBe(true);
    expect(isLocalNetworkIp('192.168.0.100')).toBe(true);

    expect(isLocalNetworkIp('8.8.8.8')).toBe(false);
    expect(isLocalNetworkIp('172.32.0.1')).toBe(false);
    expect(isLocalNetworkIp('192.169.1.1')).toBe(false);
    expect(isLocalNetworkIp('2001:4860:4860::8888')).toBe(false);
  });

  it('rejects non-LAN IPs and invalid/missing pairing keys', () => {
    const guard = createRelayGuard({
      LOCAL_NETWORK_ONLY: true,
      AUTH_REQUIRED: true,
      API_KEY: 'secret-pair-key',
      MAX_PEERS_PER_CHANNEL: 2,
      DEFAULT_CHANNEL: 'default',
    });

    const publicResult = guard.authorizeRequest({
      ip: '8.8.8.8',
      headers: { authorization: 'Bearer secret-pair-key' },
    });
    expect(publicResult.ok).toBe(false);
    expect(publicResult.status).toBe(403);

    const missingToken = guard.authorizeRequest({
      ip: '192.168.1.10',
      headers: {},
    });
    expect(missingToken.ok).toBe(false);
    expect(missingToken.status).toBe(401);

    const badToken = guard.authorizeRequest({
      ip: '192.168.1.10',
      headers: { authorization: 'Bearer wrong' },
    });
    expect(badToken.ok).toBe(false);
    expect(badToken.status).toBe(401);

    const valid = guard.authorizeRequest({
      ip: '::ffff:192.168.1.10',
      headers: { authorization: 'Bearer secret-pair-key' },
    });
    expect(valid.ok).toBe(true);
  });

  it('allows device A and device B on a channel and rejects a 3rd device C', () => {
    const guard = createRelayGuard({
      LOCAL_NETWORK_ONLY: true,
      AUTH_REQUIRED: true,
      API_KEY: 'secret-pair-key',
      MAX_PEERS_PER_CHANNEL: 2,
      DEFAULT_CHANNEL: 'default',
    });

    expect(guard.acquireChannelSlot('pair-1', 'device-A').ok).toBe(true);
    expect(guard.acquireChannelSlot('pair-1', 'device-B').ok).toBe(true);

    // Reconnecting an already-paired device A works
    expect(guard.acquireChannelSlot('pair-1', 'device-A').ok).toBe(true);

    // A 3rd device C cannot join the same paired connection
    const thirdDevice = guard.acquireChannelSlot('pair-1', 'device-C');
    expect(thirdDevice.ok).toBe(false);
    expect(thirdDevice.status).toBe(409);

    // Releasing both connections of device A frees its slot
    guard.releaseChannelSlot('pair-1', 'device-A');
    guard.releaseChannelSlot('pair-1', 'device-A');
    expect(guard.acquireChannelSlot('pair-1', 'device-C').ok).toBe(true);
  });

  it('strips sensitive fields in sanitizeConfig', () => {
    const guard = createRelayGuard({ AUTH_REQUIRED: true, API_KEY: 'top-secret' });
    const sanitized = guard.sanitizeConfig({
      WS_PORT: 8080,
      API_KEY: 'top-secret',
      JWT_SECRET: 'jwt-secret',
    });
    expect(sanitized).toEqual({ WS_PORT: 8080 });
  });
});
