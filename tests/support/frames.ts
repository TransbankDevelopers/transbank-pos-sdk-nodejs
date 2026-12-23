export const STX = 0x02;
export const ETX = 0x03;
export const ACK = 0x06;
export const NACK = 0x15;

const xor = (initial: number, payload: string): number =>
    Buffer.from(payload, "latin1").reduce((lrc, byte) => lrc ^ byte, initial);

const frame = (payload: string, lrc: number): Buffer =>
    Buffer.concat([
        Buffer.from([STX]),
        Buffer.from(payload, "latin1"),
        Buffer.from([ETX, lrc])
    ]);

export const buildCommandFrame = (payload: string): Buffer =>
    frame(payload, xor(ETX, payload));

export const buildResponseFrame = (payload: string): Buffer =>
    frame(payload, xor(STX, payload) ^ ETX);

export const buildIntegradoResponseFrame = (payload: string): Buffer =>
    frame(payload, xor(ETX, payload));

export const buildFrameWithInvalidLrc = (payload: string): Buffer =>
    frame(payload, 0x00);
