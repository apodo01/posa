import { decodeBlePayload, encodeBlePayload, parseBlePacket } from '../utils/bleProtocol';

describe('BLE message protocol', () => {
  it('transfers scan messages without requiring a win status', () => {
    const payload = {
      type: 'scanResult' as const,
      message: 'Ticket Machi Diali',
      at: 123456,
    };
    const packets = encodeBlePayload(payload, 7);
    const bytes = packets.flatMap(packet => parseBlePacket(packet)?.bytes ?? []);

    expect(decodeBlePayload(bytes)).toEqual(payload);
  });

  it('chunks and reconstructs a Unicode payload', () => {
    const payload = {
      type: 'liveInput' as const,
      items: [{ number: '123', price: 2.5 }, { number: '٤٥٦', price: 10 }],
      at: 123456,
    };
    const packets = encodeBlePayload(payload, 42);

    expect(packets.length).toBeGreaterThan(1);
    expect(packets.every(packet => packet.length <= 20)).toBe(true);

    const chunks = new Map<number, number[]>();
    let total = 0;
    for (const packet of packets.reverse()) {
      const parsed = parseBlePacket(packet);
      expect(parsed?.messageId).toBe(42);
      if (parsed) {
        total = parsed.total;
        chunks.set(parsed.sequence, parsed.bytes);
      }
    }

    const bytes = Array.from({ length: total }, (_, sequence) => chunks.get(sequence) || []).flat();
    expect(decodeBlePayload(bytes)).toEqual(payload);
  });

  it('rejects malformed or oversized BLE packets', () => {
    expect(parseBlePacket([0, 0, 0, 0, 0, 0, 0, 1])).toBeNull();
    expect(parseBlePacket([0x53, 0x42, 0, 1, 0, 1, 0, 1])).toBeNull();

    const payload = {
      type: 'randomNumber' as const,
      number: '1'.repeat(9000),
      at: 123456,
    };
    expect(() => encodeBlePayload(payload, 1)).toThrow('BLE message is too large');
  });
});
