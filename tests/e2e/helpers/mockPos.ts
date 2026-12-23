import { expect } from "@jest/globals";
import { buildCommandFrame } from "../../support/frames";
import { findBinding } from "../../support/posSimulator";
import type { AnyPos, MockBinding } from "../../support/posSimulator";

export const ACK_BYTE = 0x06;
export const PORT_PATH = "/dev/mock-pos";
const RESPONSE_DELAY_MS = 200;
const MAX_BINDING_ATTEMPTS = 2000;

function sleep(ms: number): Promise<void> {
    return new Promise((resolve) => {
        setTimeout(resolve, ms);
    });
}

type Reply = number | string;

function isAck(buffer: Buffer): boolean {
    return buffer.length === 1 && buffer[0] === ACK_BYTE;
}

export function buildMessage(payload: string): Buffer {
    return buildCommandFrame(payload);
}

export const expectResponseFields = (
    response: object,
    expectedFields: Record<string, unknown>
): void => {
    const fields = new Map<string, unknown>(Object.entries(response));

    Object.entries(expectedFields).forEach(([field, expectedValue]) => {
        expect(fields.get(field)).toBe(expectedValue);
    });
};

const waitForHostWrite = async (
    binding: MockBinding,
    previousWrite: Buffer | null,
    timeoutMs = 2000
): Promise<Buffer> => {
    const startedAt = Date.now();

    while (Date.now() - startedAt < timeoutMs) {
        const currentWrite = binding.lastWrite;

        if (
            currentWrite &&
            currentWrite !== previousWrite &&
            !isAck(currentWrite)
        ) {
            return currentWrite;
        }

        await sleep(5);
    }

    throw new Error("Timeout waiting for host write");
};

const getBinding = async (pos: AnyPos): Promise<MockBinding> => {
    for (let attempt = 0; attempt < MAX_BINDING_ATTEMPTS; attempt += 1) {
        const binding = findBinding(pos);

        if (binding) {
            return binding;
        }

        await sleep(1);
    }

    throw new Error("Timeout waiting for the port binding");
};

const sendDeviceReply = async (
    binding: MockBinding,
    reply: Reply
): Promise<void> => {
    if (reply === ACK_BYTE) {
        binding.emitData(Buffer.from([ACK_BYTE]));

        return;
    }

    if (typeof reply === "string") {
        await sleep(RESPONSE_DELAY_MS);
        binding.emitData(buildMessage(reply));

        return;
    }

    throw new Error("Invalid POS reply. Use ACK or a payload string.");
};

export const captureSend = async (pos: AnyPos): Promise<Buffer> => {
    const binding = await getBinding(pos);
    const hostWrite = await waitForHostWrite(binding, binding.lastWrite);

    return hostWrite;
};

export const sendReply = async (pos: AnyPos, reply: Reply): Promise<void> => {
    const binding = await getBinding(pos);

    await sendDeviceReply(binding, reply);
};

const answerPoll = async (pos: AnyPos): Promise<void> => {
    await captureSend(pos);
    await sendReply(pos, ACK_BYTE);
};

export const connectWithPollAck = async (pos: AnyPos): Promise<void> => {
    const connected = pos.connect(PORT_PATH);

    const answered = new Promise<void>((resolve, reject) => {
        const serialPort = pos.raw_serial_port();

        if (!serialPort) {
            throw new Error("The POS did not create a serial port");
        }

        serialPort.on("open", () => {
            answerPoll(pos).then(resolve, reject);
        });
    });

    await Promise.all([connected, answered]);
};

export const cleanupPos = async (pos: AnyPos | null): Promise<void> => {
    if (!pos) {
        return;
    }

    if (pos.isConnected()) {
        await pos.disconnect();
    }

    pos.raw_parser()?.removeAllListeners();
    pos.raw_parser()?.destroy();
    pos.raw_serial_port()?.removeAllListeners();
};
