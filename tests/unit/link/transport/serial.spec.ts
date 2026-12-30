import { beforeEach, describe, expect, it } from "@jest/globals";
import { SerialPortMock } from "serialport";
import {
    SerialTransport,
    listSerialPorts
} from "../../../../src/link/transport/serial.js";
import { settle } from "../../../support/posSimulator.js";

const PORT_PATH = "/dev/mock-pos";

const createHandlers = () => {
    const received: string[] = [];
    const closed: (Error | null)[] = [];

    return {
        received,
        closed,
        onData: (bytes: Uint8Array) => {
            received.push(Buffer.from(bytes).toString());
        },
        onClose: (error: Error | null) => {
            closed.push(error);
        }
    };
};

const mockPortOf = (transport: SerialTransport): SerialPortMock => {
    const port: unknown = transport.serialPort;

    if (!(port instanceof SerialPortMock)) {
        throw new TypeError("The transport does not use the mock port");
    }

    return port;
};

const failWrites = (port: SerialPortMock, failure: Error): void => {
    if (!port.port) {
        throw new Error("The mock port is not open");
    }

    port.port.write = () => Promise.reject(failure);
};

const openTransport = async () => {
    const transport = new SerialTransport({ path: PORT_PATH, baudRate: 19200 });
    const handlers = createHandlers();
    await transport.open(handlers);

    return { transport, handlers, port: mockPortOf(transport) };
};

beforeEach(() => {
    SerialPortMock.binding.reset();
    SerialPortMock.binding.createPort(PORT_PATH, { echo: false, record: true });
});

describe("serial transport opening", () => {
    it("opens the port with the configured baud rate", async () => {
        const { transport, port } = await openTransport();

        expect(port.isOpen).toBe(true);
        expect(port.baudRate).toBe(19200);
        await transport.close();
    });

    it("rejects a port that does not exist", async () => {
        const transport = new SerialTransport({
            path: "/dev/missing-pos",
            baudRate: 19200
        });

        const opening = transport.open(createHandlers());

        await expect(opening).rejects.toThrow("Port does not exist");
    });

    it("rejects opening twice and keeps the first connection", async () => {
        const { transport, handlers, port } = await openTransport();

        const opening = transport.open(createHandlers());

        await expect(opening).rejects.toThrow(
            "The serial port is already open."
        );
        port.port?.emitData(Buffer.from("0810"));
        await settle();
        await transport.close();

        expect(handlers.received).toStrictEqual(["0810"]);
        expect(handlers.closed).toStrictEqual([null]);
    });

    it("lists the available ports", async () => {
        const ports = await listSerialPorts();

        expect(ports.map(({ path }) => path)).toStrictEqual([PORT_PATH]);
    });
});

describe("serial transport writes", () => {
    it("writes the bytes in order", async () => {
        const { transport, port } = await openTransport();

        await Promise.all([
            transport.write(Buffer.from("0100")),
            transport.write(Buffer.from("0800"))
        ]);

        expect(port.port?.recording.toString()).toBe("01000800");
        await transport.close();
    });

    it("does not raise an uncaught error when a write fails while closing", async () => {
        const { transport, port, handlers } = await openTransport();
        failWrites(port, new Error("Write error"));

        const writing = transport.write(Buffer.from("0100"));
        const closing = transport.close();

        await expect(writing).rejects.toThrow("Write error");
        await closing;
        await settle();
        expect(handlers.closed).toHaveLength(1);
    });

    it("rejects a failed write without an uncaught error", async () => {
        const { transport, port } = await openTransport();
        const failure = new Error("Write error");
        failWrites(port, failure);

        const writing = transport.write(Buffer.from("0100"));

        await expect(writing).rejects.toBe(failure);
        await settle();
    });

    it("rejects a write when the port is not open", async () => {
        const transport = new SerialTransport({
            path: PORT_PATH,
            baudRate: 19200
        });

        const writing = transport.write(Buffer.from("0100"));

        await expect(writing).rejects.toThrow("The serial port is not open.");
    });
});

describe("serial transport reads and close", () => {
    it("delivers the bytes as they arrive", async () => {
        const { transport, handlers, port } = await openTransport();

        port.port?.emitData(Buffer.from("08"));
        await settle();
        port.port?.emitData(Buffer.from("10"));
        await settle();

        expect(handlers.received).toStrictEqual(["08", "10"]);
        await transport.close();
    });

    it("reports a requested close once and without error", async () => {
        const { transport, handlers } = await openTransport();

        await transport.close();
        await transport.close();

        expect(handlers.closed).toStrictEqual([null]);
    });

    it("rejects when the port cannot be closed", async () => {
        const { transport, port } = await openTransport();
        const failure = new Error("Close error");
        const close = port.close.bind(port);
        port.close = (callback) => callback?.(failure);

        await expect(transport.close()).rejects.toBe(failure);
        port.close = close;
        await transport.close();
    });
});

describe("serial transport reconnection", () => {
    it("delivers each byte and close once after opening again", async () => {
        const { transport, handlers } = await openTransport();
        await transport.close();
        const secondHandlers = createHandlers();
        await transport.open(secondHandlers);

        mockPortOf(transport).port?.emitData(Buffer.from("0810"));
        await settle();
        await transport.close();

        expect(secondHandlers.received).toStrictEqual(["0810"]);
        expect(secondHandlers.closed).toStrictEqual([null]);
        expect(handlers.received).toStrictEqual([]);
        expect(handlers.closed).toStrictEqual([null]);
    });

    it("writes after closing with a pending write and opening again", async () => {
        const { transport } = await openTransport();
        const pending = transport.write(Buffer.from("0200"));
        const cancelled = expect(pending).rejects.toThrow("Write canceled");
        await transport.close();
        await cancelled;
        SerialPortMock.binding.reset();
        SerialPortMock.binding.createPort(PORT_PATH, { record: true });
        await transport.open(createHandlers());

        await transport.write(Buffer.from("0100"));

        const written = mockPortOf(transport).port?.recording.toString();
        expect(written).toBe("0100");
        await transport.close();
    });

    it("opens after a failed attempt without duplicating events", async () => {
        SerialPortMock.binding.reset();
        const transport = new SerialTransport({
            path: PORT_PATH,
            baudRate: 19200
        });
        const failed = createHandlers();
        const opening = transport.open(failed);
        await expect(opening).rejects.toThrow("Port does not exist");
        SerialPortMock.binding.createPort(PORT_PATH, { echo: false });
        const handlers = createHandlers();
        await transport.open(handlers);

        mockPortOf(transport).port?.emitData(Buffer.from("0810"));
        await settle();
        await transport.close();

        expect(handlers.received).toStrictEqual(["0810"]);
        expect(failed.received).toStrictEqual([]);
        expect(failed.closed).toStrictEqual([]);
    });
});
