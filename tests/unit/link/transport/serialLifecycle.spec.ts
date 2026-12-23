import { beforeEach, describe, expect, it } from "@jest/globals";
import { SerialPortMock } from "serialport";
import { SerialTransport } from "../../../../src/link/transport/serial";
import { settle } from "../../../support/posSimulator";

const PORT_PATH = "/dev/mock-pos";

const createHandlers = () => {
    const received: string[] = [];
    const closed: (string | null)[] = [];

    return {
        received,
        closed,
        onData: (bytes: Uint8Array) => {
            received.push(Buffer.from(bytes).toString());
        },
        onClose: (error: Error | null) => {
            closed.push(error?.message ?? null);
        }
    };
};

const createTransport = (): SerialTransport =>
    new SerialTransport({ path: PORT_PATH, baudRate: 19200 });

const bindingOf = (transport: SerialTransport) => {
    const port: unknown = transport.serialPort;

    if (!(port instanceof SerialPortMock) || !port.port) {
        throw new Error("The mock port is not open");
    }

    return port.port;
};

const openTransport = async () => {
    const transport = createTransport();
    const handlers = createHandlers();
    await transport.open(handlers);

    return { transport, handlers, binding: bindingOf(transport) };
};

const failReads = async (
    binding: ReturnType<typeof bindingOf>,
    failure: Error
): Promise<void> => {
    binding.read = () => Promise.reject(failure);
    binding.emitData(Buffer.from("x"));
    await settle();
};

beforeEach(() => {
    SerialPortMock.binding.reset();
    SerialPortMock.binding.createPort(PORT_PATH, { echo: false, record: true });
});

describe("serial transport closed while it changes", () => {
    it("closes a port that is still opening", async () => {
        const transport = createTransport();
        const handlers = createHandlers();
        const opening = transport.open(handlers);

        await transport.close();
        await opening;

        expect(transport.serialPort?.isOpen).toBe(false);
        expect(handlers.closed).toStrictEqual([null]);
    });

    it("resolves when the pending opening fails", async () => {
        SerialPortMock.binding.reset();
        const transport = createTransport();
        const opening = transport.open(createHandlers());
        const rejected = expect(opening).rejects.toThrow("does not exist");

        await expect(transport.close()).resolves.toBeUndefined();
        await rejected;
    });

    it("waits for a close in progress", async () => {
        const { transport, binding } = await openTransport();

        const first = transport.close();
        await transport.close();

        expect(binding.isOpen).toBe(false);
        await first;
    });

    it("waits for the close that follows a lost connection", async () => {
        const { transport, binding, handlers } = await openTransport();
        const close = binding.close.bind(binding);
        let finishClose: () => void = () => undefined;

        binding.close = async () => {
            await new Promise<void>((resolve) => {
                finishClose = resolve;
            });

            await close();
        };

        await failReads(binding, new Error("USB lost"));
        let resolved = false;

        const closing = transport.close().then(() => {
            resolved = true;
        });

        await settle();
        const resolvedEarly = resolved;
        finishClose();
        await closing;

        expect(resolvedEarly).toBe(false);
        expect(handlers.closed).toStrictEqual(["USB lost"]);
    });

    it("opens again right after an unfinished close", async () => {
        const { transport } = await openTransport();
        const closing = transport.close();

        await transport.open(createHandlers());
        await closing;

        expect(transport.serialPort?.isOpen).toBe(true);
        await transport.close();
    });
});

describe("serial transport options", () => {
    it("rejects an invalid baud rate and can be closed", async () => {
        const transport = new SerialTransport({
            path: PORT_PATH,
            baudRate: Number.NaN
        });
        const opening = transport.open(createHandlers());

        await expect(opening).rejects.toThrow();
        await expect(transport.close()).resolves.toBeUndefined();
    });
});

describe("serial transport lost connection", () => {
    it("reports why the connection was lost", async () => {
        const { binding, handlers } = await openTransport();

        await failReads(binding, new Error("USB lost"));

        expect(handlers.closed).toStrictEqual(["USB lost"]);
    });

    it("reports it when the port cannot be closed", async () => {
        const { binding, handlers } = await openTransport();
        binding.close = () => Promise.reject(new Error("Driver error"));

        await failReads(binding, new Error("USB lost"));

        expect(handlers.closed).toStrictEqual(["Driver error"]);
    });

    it("can open again after a port that could not be closed", async () => {
        const { transport, binding, handlers } = await openTransport();
        binding.close = () => Promise.reject(new Error("Driver error"));
        await failReads(binding, new Error("USB lost"));
        SerialPortMock.binding.reset();
        SerialPortMock.binding.createPort(PORT_PATH, { record: true });
        const secondHandlers = createHandlers();

        await transport.open(secondHandlers);
        bindingOf(transport).emitData(Buffer.from("0810"));
        await settle();

        expect(secondHandlers.received).toStrictEqual(["0810"]);
        expect(handlers.received).not.toContain("0810");
        await transport.close();
    });

    it("reports the end of the port data", async () => {
        const { transport, binding, handlers } = await openTransport();
        binding.read = (buffer) => Promise.resolve({ buffer, bytesRead: 0 });
        binding.emitData(Buffer.from("x"));
        await settle();

        expect(handlers.closed).toStrictEqual(["The serial port ended."]);
        expect(transport.serialPort?.isOpen).toBe(false);
    });

    it("reports a failed write to its caller and the lost port once", async () => {
        const { transport, binding, handlers } = await openTransport();
        binding.write = () => Promise.reject(new Error("Write error"));
        const writing = transport.write(Buffer.from("0100"));

        await expect(writing).rejects.toThrow("Write error");
        await settle();

        expect(handlers.closed).toStrictEqual(["Write error"]);
    });
});
