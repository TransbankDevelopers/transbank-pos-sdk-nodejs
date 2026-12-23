import { expect, jest } from "@jest/globals";
import { SerialPortMock } from "serialport";
import type Transbank from "../../src/index";
import {
    ACK,
    NACK,
    buildCommandFrame,
    buildResponseFrame,
    buildIntegradoResponseFrame,
    buildFrameWithInvalidLrc
} from "./frames";

export type AnyPos = Transbank.POSIntegrado | Transbank.POSAutoservicio;

export const MODEL = {
    AUTOSERVICIO: "autoservicio",
    INTEGRADO: "integrado"
} as const;

export type Model = (typeof MODEL)[keyof typeof MODEL];

export type MockBinding = NonNullable<SerialPortMock["port"]>;

export const INTER_BYTE_GAP_MS = 100;
const MAX_TURNS = 500;

const nextTurn = (): Promise<void> =>
    new Promise((resolve) => {
        setImmediate(resolve);
    });

export const settle = async (turns = 20): Promise<void> => {
    for (let turn = 0; turn < turns; turn++) {
        await nextTurn();
    }
};

export const findBinding = (pos: AnyPos): MockBinding | undefined => {
    const serialPort: unknown = pos.raw_serial_port();

    return serialPort instanceof SerialPortMock ? serialPort.port : undefined;
};

const hex = (bytes: Buffer): string[] =>
    [...bytes].map((byte) => `0x${byte.toString(16).padStart(2, "0")}`);

export class PosSimulator {
    cursor = 0;

    private readonly pos: AnyPos;

    private readonly model: Model;

    constructor(pos: AnyPos, model: Model) {
        this.pos = pos;
        this.model = model;
    }

    async binding(): Promise<MockBinding> {
        for (let turn = 0; turn < MAX_TURNS; turn++) {
            const binding = findBinding(this.pos);

            if (binding) {
                return binding;
            }

            await nextTurn();
        }

        throw new Error("el cliente no abrió el puerto");
    }

    async restart(): Promise<void> {
        await settle();
        this.cursor = 0;
    }

    async expectCommand(payload: string): Promise<void> {
        await this.expectBytes(buildCommandFrame(payload), "trama de comando");
    }

    async expectAck(): Promise<void> {
        await this.expectBytes(Buffer.from([ACK]), "ACK");
    }

    async expectNack(): Promise<void> {
        await this.expectBytes(Buffer.from([NACK]), "NACK");
    }

    async sendAck(): Promise<void> {
        await this.sendBytes(Buffer.from([ACK]));
    }

    async sendNack(): Promise<void> {
        await this.sendBytes(Buffer.from([NACK]));
    }

    async sendResponse(payload: string): Promise<void> {
        const frame =
            this.model === MODEL.INTEGRADO
                ? buildIntegradoResponseFrame(payload)
                : buildResponseFrame(payload);
        await this.sendBytes(frame);
    }

    async acknowledgeAndRespond(payload: string): Promise<void> {
        await this.sendAck();
        await this.sendResponse(payload);
        await this.expectAck();
    }

    async nackInvalidThenAcceptValid(payload: string): Promise<void> {
        await this.sendBytes(buildFrameWithInvalidLrc(payload));
        await this.expectNack();
        await this.sendResponse(payload);
        await this.expectAck();
    }

    async sendFragmented(frame: Buffer, quietMs: number): Promise<void> {
        const half = Math.floor(frame.length / 2);
        await this.sendBytes(frame.subarray(0, half));
        await this.assertNoWriteWithin(quietMs);
        await this.sendBytes(frame.subarray(half));
        await this.expectAck();
    }

    async sendBytes(bytes: Buffer): Promise<void> {
        const binding = await this.binding();
        binding.emitData(Buffer.from(bytes));
        await this.elapse(INTER_BYTE_GAP_MS);
    }

    async elapse(ms: number): Promise<void> {
        await settle();
        await jest.advanceTimersByTimeAsync(ms);
        await settle();
    }

    async written(): Promise<Buffer> {
        const binding = await this.binding();

        return binding.recording.subarray(this.cursor);
    }

    async assertNoWriteWithin(ms: number): Promise<void> {
        await this.elapse(ms);
        const pending = await this.written();

        if (pending.length > 0) {
            throw new Error(
                `el cliente escribió antes de tiempo: ${hex(pending).join(", ")}`
            );
        }
    }

    async assertNoMoreWrites(): Promise<void> {
        await settle();
        const pending = await this.written();

        if (pending.length > 0) {
            throw new Error(
                `el cliente escribió bytes extra: ${hex(pending).join(", ")}`
            );
        }
    }

    async expectBytes(expected: Buffer, what: string): Promise<void> {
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
                `el cliente no escribió ${what}; recibido: ${hex(received).join(", ")}`
            );
        }

        expect(hex(received)).toStrictEqual(hex(expected));
        this.cursor += expected.length;
    }
}
