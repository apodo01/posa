import { broadcastService, type BroadcastPayload, type BroadcastTransport } from '../services/broadcastService';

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
});
