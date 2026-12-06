import {
  broadcastService,
  HTTPTransport,
  isLocalNetworkUrl,
  SocketIOTransport,
  type BroadcastPayload,
  type BroadcastTransport,
} from '../services/broadcastService';

describe('broadcastService incoming transport messages', () => {
  it('sends scan result messages to connected device transports', async () => {
    const send = jest.fn<Promise<void>, [BroadcastPayload]>().mockResolvedValue();
    const transport: BroadcastTransport = {
      send,
      subscribe: () => () => {},
      getConnectionStatus: () => 'connected',
    };
    const onMessage = jest.fn();
    const payload: BroadcastPayload = {
      type: 'scanResult',
      message: 'Ticket Machi Diali',
      isWin: null,
      at: Date.now() + 10000,
    };

    broadcastService.addTransport(transport);
    const unsubscribe = broadcastService.subscribe(onMessage);

    await broadcastService.publish(payload);

    expect(send).toHaveBeenCalledWith(payload);
    expect(onMessage).toHaveBeenCalledWith(payload);

    unsubscribe();
    broadcastService.removeTransport(transport);
  });

  it('updates local subscribers without sending the message back to transports', () => {
    let receiveFromTransport: ((payload: BroadcastPayload) => void) | undefined;
    const send = jest.fn<Promise<void>, [BroadcastPayload]>().mockResolvedValue();
    const transport: BroadcastTransport = {
      send,
      subscribe: callback => {
        receiveFromTransport = callback;
        return () => { receiveFromTransport = undefined; };
      },
      getConnectionStatus: () => 'connected',
    };
    const onMessage = jest.fn();

    broadcastService.addTransport(transport);
    const unsubscribe = broadcastService.subscribe(onMessage);
    const payload: BroadcastPayload = {
      type: 'randomNumber',
      number: '874',
      at: Date.now(),
    };

    receiveFromTransport?.(payload);

    expect(onMessage).toHaveBeenCalledWith(payload);
    expect(broadcastService.getLast()).toEqual(payload);
    expect(send).not.toHaveBeenCalled();

    unsubscribe();
    broadcastService.removeTransport(transport);
  });

  it('allows only local network URLs and requires a pairing key for relay transports', () => {
    expect(isLocalNetworkUrl('ws://192.168.1.100:8081')).toBe(true);
    expect(isLocalNetworkUrl('http://10.0.0.5:3000')).toBe(true);
    expect(isLocalNetworkUrl('ws://localhost:8080')).toBe(true);
    expect(isLocalNetworkUrl('wss://example.com:8081')).toBe(false);
    expect(isLocalNetworkUrl('http://8.8.8.8:3000')).toBe(false);

    expect(() => new SocketIOTransport('wss://example.com:8081', 'dev-a', 'default', 'key')).toThrow(
      'Only local network URLs',
    );
    expect(() => new HTTPTransport('http://192.168.1.100:3000', 'default', '')).toThrow(
      'Pairing key is required',
    );
  });
});
