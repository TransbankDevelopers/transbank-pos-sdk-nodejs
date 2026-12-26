import { expect } from "@jest/globals";
import Transbank from "../../../src/index";
import { buildCommandFrame, buildResponseFrame } from "../../support/frames";
import { lastOpenedPort } from "../../support/openedPorts";
import type { MockBinding } from "../../support/openedPorts";
import type { AnyPos } from "../../support/posSimulator";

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

const getBinding = async (): Promise<MockBinding> => {
    for (let attempt = 0; attempt < MAX_BINDING_ATTEMPTS; attempt += 1) {
        const binding = lastOpenedPort();

        if (binding) {
            return binding;
        }

        await sleep(1);
    }

    throw new Error("Timeout waiting for the port binding");
};

const buildReply = (pos: AnyPos, payload: string): Buffer =>
    pos instanceof Transbank.POSAutoservicio
        ? buildResponseFrame(payload)
        : buildCommandFrame(payload);

const sendDeviceReply = async (
    pos: AnyPos,
    binding: MockBinding,
    reply: Reply
): Promise<void> => {
    if (reply === ACK_BYTE) {
        binding.emitData(Buffer.from([ACK_BYTE]));

        return;
    }

    if (typeof reply === "string") {
        await sleep(RESPONSE_DELAY_MS);
        binding.emitData(buildReply(pos, reply));

        return;
    }

    throw new Error("Invalid POS reply. Use ACK or a payload string.");
};

export const captureSend = async (): Promise<Buffer> => {
    const binding = await getBinding();

    return waitForHostWrite(binding, binding.lastWrite);
};

export const sendReply = async (pos: AnyPos, reply: Reply): Promise<void> => {
    const binding = await getBinding();

    await sendDeviceReply(pos, binding, reply);
};

export const connectWithPollAck = async (pos: AnyPos): Promise<void> => {
    const connected = pos.connect(PORT_PATH);
    await waitForHostWrite(await getBinding(), null);
    await sendReply(pos, ACK_BYTE);
    await connected;
};

export const cleanupPos = async (pos: AnyPos | null): Promise<void> => {
    if (!pos) {
        return;
    }

    if (pos.isConnected()) {
        await pos.disconnect();
    }
};
