export const STX = 0x02;
export const ETX = 0x03;
export const ACK = 0x06;
export const NACK = 0x15;

export type ResponseLrc = "includesStx" | "excludesStx";

export const xorOf = (bytes: Iterable<number>): number => {
    let result = 0;

    for (const byte of bytes) {
        result ^= byte;
    }

    return result;
};

export const responseLrcOf = (
    responseLrc: ResponseLrc,
    payload: Iterable<number>
): number => {
    const lrc = xorOf(payload) ^ ETX;

    return responseLrc === "includesStx" ? lrc ^ STX : lrc;
};

export const encodeResponse = (
    responseLrc: ResponseLrc,
    payload: Uint8Array
): Uint8Array =>
    Uint8Array.from([
        STX,
        ...payload,
        ETX,
        responseLrcOf(responseLrc, payload)
    ]);

export const encodeCommand = (payload: Uint8Array): Uint8Array => {
    const frame = new Uint8Array(payload.length + 3);
    frame.set([STX]);
    frame.set(payload, 1);
    frame.set([ETX, xorOf(payload) ^ ETX], payload.length + 1);

    return frame;
};
