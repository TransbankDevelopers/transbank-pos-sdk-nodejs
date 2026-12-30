import { beforeEach, describe, expect, it } from "@jest/globals";
import { SerialPortMock } from "serialport";
import { Session } from "../../../src/link/index.js";
import { SerialTransport } from "../../../src/link/transport/serial.js";
import { ACK, buildResponseFrame } from "../../support/frames.js";
import { ManualClock } from "../../support/link.js";
import { settle } from "../../support/posSimulator.js";
import { failClose } from "../../support/serialTransport.js";

const PORT_PATH = "/dev/mock-pos";

const currentBinding = (transport: SerialTransport) => {
    const port: unknown = transport.serialPort;

    if (!(port instanceof SerialPortMock) || !port.port) {
        throw new Error("The mock port is not open");
    }

    return port.port;
};

const createSession = () => {
    const transport = new SerialTransport({
        path: PORT_PATH,
        baudRate: 19200
    });
    const session = new Session(
        transport,
        {
            ackTimeoutMs: 1000,
            ackRetries: 3,
            frameTimeoutMs: 2000,
            responseLrc: "includesStx"
        },
        { clock: new ManualClock() }
    );
    const events: string[] = [];

    session.subscribe((event) => {
        events.push(event.type);
    });

    return { transport, session, events };
};

beforeEach(() => {
    SerialPortMock.binding.reset();
    SerialPortMock.binding.createPort(PORT_PATH, { echo: false, record: true });
});

describe("session over the serial transport", () => {
    it("publishes and answers each frame once after reconnecting", async () => {
        const { transport, session, events } = createSession();
        await session.open();
        await session.close();
        await session.open();
        await session.close();
        await session.open();

        const binding = currentBinding(transport);
        binding.emitData(buildResponseFrame("0810|00"));
        await settle();
        const written = [...binding.recording];
        await session.close();

        expect(written).toStrictEqual([ACK]);
        expect(events).toStrictEqual([
            "disconnected",
            "disconnected",
            "frame",
            "disconnected"
        ]);
    });

    it("ends closed when it is closed while it opens", async () => {
        const { transport, session, events } = createSession();
        const opening = session.open();

        await session.close();
        await opening;

        expect(session.isOpen()).toBe(false);
        expect(transport.serialPort?.isOpen).toBe(false);
        expect(events).toStrictEqual(["disconnected"]);
    });

    it("never reports a failed write while a slow port closes", async () => {
        const { transport, session, events } = createSession();
        await session.open();
        const binding = currentBinding(transport);
        const close = binding.close.bind(binding);
        let finishClose: () => void = () => undefined;

        const released = new Promise<void>((resolve) => {
            finishClose = resolve;
        });

        binding.close = () => released.then(close);
        binding.write = () => Promise.reject(new Error("EIO"));

        session.send(Buffer.from("0100"), { retransmitOnAckTimeout: true });
        await settle();
        const whileClosing = [...events];
        finishClose();
        await settle();

        expect(whileClosing).toStrictEqual([]);
        expect(events).toStrictEqual(["disconnected"]);
        expect(session.isOpen()).toBe(false);
    });

    it("reports a failed write as a disconnection and can open again", async () => {
        const { transport, session, events } = createSession();
        await session.open();

        currentBinding(transport).write = () =>
            Promise.reject(new Error("Write error"));

        session.send(Buffer.from("0100"), { retransmitOnAckTimeout: true });
        await settle();
        const openAfterFailure = session.isOpen();
        SerialPortMock.binding.reset();
        SerialPortMock.binding.createPort(PORT_PATH, { record: true });
        await session.open();

        expect(openAfterFailure).toBe(false);
        expect(events).toStrictEqual(["disconnected"]);
        expect(session.isOpen()).toBe(true);
        await session.close();
    });

    it("ends closed when the port is lost without closing", async () => {
        const { transport, session, events } = createSession();
        await session.open();
        const binding = currentBinding(transport);
        failClose(binding, new Error("Driver error"));
        binding.read = () => Promise.reject(new Error("USB lost"));

        binding.emitData(Buffer.from([ACK]));
        await settle();

        expect(session.isOpen()).toBe(false);
        expect(events.at(-1)).toBe("disconnected");
    });
});

describe("session while a lost port closes", () => {
    const loseSlowPort = async (transport: SerialTransport) => {
        const binding = currentBinding(transport);
        const close = binding.close.bind(binding);
        let finishClose: () => void = () => undefined;

        const released = new Promise<void>((resolve) => {
            finishClose = resolve;
        });

        binding.close = () => released.then(close);
        binding.read = () => Promise.reject(new Error("USB lost"));
        binding.emitData(Buffer.from("x"));
        await settle();

        return (): void => {
            finishClose();
        };
    };

    it("only reports the disconnection for a command sent meanwhile", async () => {
        const { transport, session, events } = createSession();
        await session.open();
        const finishClose = await loseSlowPort(transport);

        session.send(Buffer.from("0100"), { retransmitOnAckTimeout: true });
        await settle();
        const whileClosing = [...events];
        finishClose();
        await settle();

        expect(whileClosing).toStrictEqual([]);
        expect(events).toStrictEqual(["disconnected"]);
    });

    it("stays open after opening again", async () => {
        const { transport, session, events } = createSession();
        await session.open();
        const finishClose = await loseSlowPort(transport);

        const opening = session.open();
        await settle();
        finishClose();
        await opening;
        await settle();

        expect(events).toStrictEqual(["disconnected"]);
        expect(session.isOpen()).toBe(true);
        expect(transport.serialPort?.isOpen).toBe(true);
        await session.close();
    });
});
