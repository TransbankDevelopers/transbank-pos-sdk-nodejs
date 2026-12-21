const {
    ACK,
    NACK,
    buildCommandFrame,
    buildResponseFrame,
    buildIntegradoResponseFrame,
    buildFrameWithInvalidLrc
} = require("./frames");

const MODEL = Object.freeze({
    AUTOSERVICIO: "autoservicio",
    INTEGRADO: "integrado"
});

const INTER_BYTE_GAP_MS = 100;
const MAX_TURNS = 500;

const nextTurn = () => new Promise((resolve) => setImmediate(resolve));

const settle = async (turns = 20) => {
    for (let turn = 0; turn < turns; turn++) {
        await nextTurn();
    }
};

const hex = (bytes) =>
    [...bytes].map((byte) => `0x${byte.toString(16).padStart(2, "0")}`);

class PosSimulator {
    constructor(pos, model) {
        this.pos = pos;
        this.model = model;
        this.cursor = 0;
    }

    async binding() {
        for (let turn = 0; turn < MAX_TURNS; turn++) {
            const binding = this.pos.raw_serial_port()?.port;
            if (binding) {
                return binding;
            }

            await nextTurn();
        }

        throw new Error("el cliente no abrió el puerto");
    }

    async expectCommand(payload) {
        await this.expectBytes(buildCommandFrame(payload), "trama de comando");
    }

    async expectAck() {
        await this.expectBytes(Buffer.from([ACK]), "ACK");
    }

    async expectNack() {
        await this.expectBytes(Buffer.from([NACK]), "NACK");
    }

    async sendAck() {
        await this.sendBytes(Buffer.from([ACK]));
    }

    async sendNack() {
        await this.sendBytes(Buffer.from([NACK]));
    }

    async sendResponse(payload) {
        const frame =
            this.model === MODEL.INTEGRADO
                ? buildIntegradoResponseFrame(payload)
                : buildResponseFrame(payload);
        await this.sendBytes(frame);
    }

    async acknowledgeAndRespond(payload) {
        await this.sendAck();
        await this.sendResponse(payload);
        await this.expectAck();
    }

    async nackInvalidThenAcceptValid(payload) {
        await this.sendBytes(buildFrameWithInvalidLrc(payload));
        await this.expectNack();
        await this.sendResponse(payload);
        await this.expectAck();
    }

    async sendFragmented(frame, quietMs) {
        const half = Math.floor(frame.length / 2);
        await this.sendBytes(frame.subarray(0, half));
        await this.assertNoWriteWithin(quietMs);
        await this.sendBytes(frame.subarray(half));
        await this.expectAck();
    }

    async sendBytes(bytes) {
        const binding = await this.binding();
        binding.emitData(Buffer.from(bytes));
        await this.elapse(INTER_BYTE_GAP_MS);
    }

    async elapse(ms) {
        await settle();
        await jest.advanceTimersByTimeAsync(ms);
        await settle();
    }

    async written() {
        const binding = await this.binding();
        return binding.recording.subarray(this.cursor);
    }

    async assertNoWriteWithin(ms) {
        await this.elapse(ms);
        const pending = await this.written();
        if (pending.length > 0) {
            throw new Error(
                `el cliente escribió antes de tiempo: ${hex(pending)}`
            );
        }
    }

    async assertNoMoreWrites() {
        await settle();
        const pending = await this.written();
        if (pending.length > 0) {
            throw new Error(`el cliente escribió bytes extra: ${hex(pending)}`);
        }
    }

    async expectBytes(expected, what) {
        const binding = await this.binding();
        for (let turn = 0; turn < MAX_TURNS; turn++) {
            if (binding.recording.length >= this.cursor + expected.length) {
                break;
            }

            await nextTurn();
        }

        const received = binding.recording.subarray(
            this.cursor,
            this.cursor + expected.length
        );
        if (received.length < expected.length) {
            throw new Error(
                `el cliente no escribió ${what}; recibido: ${hex(received)}`
            );
        }

        expect(hex(received)).toEqual(hex(expected));
        this.cursor += expected.length;
    }
}

module.exports = {
    MODEL,
    INTER_BYTE_GAP_MS,
    PosSimulator,
    settle
};
