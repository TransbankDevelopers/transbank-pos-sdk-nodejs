const STX = 0x02;
const ETX = 0x03;
const ACK = 0x06;
const NACK = 0x15;

const xor = (initial, payload) =>
    Buffer.from(payload, "latin1").reduce((lrc, byte) => lrc ^ byte, initial);

const frame = (payload, lrc) =>
    Buffer.concat([
        Buffer.from([STX]),
        Buffer.from(payload, "latin1"),
        Buffer.from([ETX, lrc])
    ]);

const buildCommandFrame = (payload) => frame(payload, xor(ETX, payload));

const buildResponseFrame = (payload) => frame(payload, xor(STX, payload) ^ ETX);

const buildIntegradoResponseFrame = (payload) =>
    frame(payload, xor(ETX, payload));

const buildFrameWithInvalidLrc = (payload) => frame(payload, 0x00);

module.exports = {
    STX,
    ETX,
    ACK,
    NACK,
    buildCommandFrame,
    buildResponseFrame,
    buildIntegradoResponseFrame,
    buildFrameWithInvalidLrc
};
