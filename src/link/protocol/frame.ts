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

export const encodeCommand = (payload: Uint8Array): Uint8Array =>
    Uint8Array.of(STX, ...payload, ETX, xorOf(payload) ^ ETX);
