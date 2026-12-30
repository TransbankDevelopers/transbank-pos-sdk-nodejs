import { describe, expect, it, jest } from "@jest/globals";
import { SerialPortMock } from "serialport";
import {
    BusyError,
    ConnectionError,
    NotConnectedError,
    TimeoutError
} from "../../../src/errors.js";
import { track } from "../../support/track.js";
import { PORT_PATH } from "../../support/fakePort.js";
import { ACK } from "../../support/frames.js";
import { lastOpenedPort } from "../../support/openedPorts.js";
import { reconnect, setupPos } from "../../support/pos.js";
import type { TestPos } from "../../support/pos.js";
import { settle } from "../../support/posSimulator.js";

const MISSING_PORT = "/dev/missing-pos";
const CONNECTION_LIMIT_MS = 4000;

const { startPos, connectPos, createPos } = setupPos();

const answerPoll = (): void => {
    lastOpenedPort()?.emitData(Buffer.from([ACK]));
};

const recordEvents = (pos: TestPos): string[] => {
    const events: string[] = [];

    pos.on("connected", (port) => {
        events.push(`connected ${port}`);
    });

    pos.on("disconnected", (error) => {
        events.push(`disconnected ${error?.message ?? "closed"}`);
    });

    return events;
};

describe("Pos connection", () => {
    it("connects once the POS answers the poll", async () => {
        const { pos, sim, connecting } = await startPos();
        const events = recordEvents(pos);
        const whileConnecting = pos.connectedPort;
        await sim.sendAck();
        await connecting;

        expect(whileConnecting).toBeNull();
        expect(pos.connectedPort).toBe(PORT_PATH);
        expect(events).toStrictEqual([`connected ${PORT_PATH}`]);
    });

    it("tells the reason when the port cannot be opened", async () => {
        const pos = createPos();
        const connecting = track(pos.connect(MISSING_PORT));

        await expect(connecting).rejects.toThrow(ConnectionError);
        await expect(connecting).rejects.toHaveProperty("cause");
        expect(pos.connectedPort).toBeNull();
    });

    it("rejects an empty port name", async () => {
        const result = createPos().connect("");

        await expect(result).rejects.toThrow(TypeError);
    });

    it("closes the port when the POS does not answer", async () => {
        const { pos, sim, connecting } = await startPos();
        const events = recordEvents(pos);

        await sim.elapse(CONNECTION_LIMIT_MS);

        await expect(connecting).rejects.toThrow(TimeoutError);
        expect(lastOpenedPort()?.isOpen).toBe(false);
        expect(events).toStrictEqual([]);
    });

    it("rejects another connection while it connects", async () => {
        const { pos, sim, connecting } = await startPos();

        await expect(pos.connect(PORT_PATH)).rejects.toThrow(BusyError);
        await sim.sendAck();
        await connecting;

        expect(pos.connectedPort).toBe(PORT_PATH);
    });

    it("connects again after a failure", async () => {
        const pos = createPos();
        await expect(pos.connect(MISSING_PORT)).rejects.toThrow();

        const connecting = track(pos.connect(PORT_PATH));
        await settle();
        answerPoll();
        await connecting;

        expect(pos.connectedPort).toBe(PORT_PATH);
    });

    it("stays connected when a connected listener throws", async () => {
        const { pos, sim, connecting } = await startPos();

        pos.on("connected", () => {
            throw new Error("Listener error");
        });

        const answering = sim.sendAck();

        await expect(answering).rejects.toThrow("Listener error");
        await expect(connecting).resolves.toBeUndefined();
        expect(pos.connectedPort).toBe(PORT_PATH);
    });
});

describe("Pos disconnection", () => {
    it("closes the port and tells it once", async () => {
        const { pos } = await connectPos();
        const events = recordEvents(pos);

        await pos.disconnect();
        await pos.disconnect();

        expect(events).toStrictEqual(["disconnected closed"]);
        expect(pos.connectedPort).toBeNull();
        expect(lastOpenedPort()?.isOpen).toBe(false);
    });

    it("does nothing before connecting", async () => {
        const result = createPos().disconnect();

        await expect(result).resolves.toBeUndefined();
    });

    it("tells why the port was lost", async () => {
        const { pos, sim } = await connectPos();
        const events = recordEvents(pos);

        await sim.loseConnection();

        expect(events).toStrictEqual(["disconnected Port lost"]);
        expect(pos.connectedPort).toBeNull();
    });

    it("stops a connection in progress", async () => {
        const { pos, connecting } = await startPos();

        await pos.disconnect();

        await expect(connecting).rejects.toThrow(ConnectionError);
        expect(pos.connectedPort).toBeNull();
    });

    it("connects again on the same port", async () => {
        const { pos, sim } = await connectPos();
        const events = recordEvents(pos);

        await reconnect(pos, sim);

        expect(events).toStrictEqual([
            "disconnected closed",
            `connected ${PORT_PATH}`
        ]);
    });

    it("rejects a command without a connection", async () => {
        const result = createPos().poll();

        await expect(result).rejects.toThrow(NotConnectedError);
    });
});

describe("Pos port search", () => {
    it("connects to the first port that answers", async () => {
        SerialPortMock.binding.reset();
        SerialPortMock.binding.createPort("/dev/silent", { record: true });
        SerialPortMock.binding.createPort(PORT_PATH, { record: true });
        const pos = createPos();
        const searching = track(pos.autoconnect());
        await settle();
        const silent = lastOpenedPort();
        await jest.advanceTimersByTimeAsync(CONNECTION_LIMIT_MS);
        await settle();
        answerPoll();

        await expect(searching).resolves.toMatchObject({ path: PORT_PATH });
        expect(silent?.isOpen).toBe(false);
        expect(pos.connectedPort).toBe(PORT_PATH);
    });

    it("finds nothing without ports", async () => {
        SerialPortMock.binding.reset();

        const result = createPos().autoconnect();

        await expect(result).resolves.toBeNull();
    });

    it("rejects a search while it connects", async () => {
        const { pos } = await startPos();

        await expect(pos.autoconnect()).rejects.toThrow(BusyError);
    });
});

describe("Pos options", () => {
    it.each([
        ["timeoutMs", 0],
        ["ackTimeoutMs", Number.NaN],
        ["ackRetries", -1],
        ["baudRate", 0]
    ])("rejects %s = %p", (option, value) => {
        const create = () => createPos({ [option]: value });

        expect(create).toThrow(RangeError);
    });

    it("uses the configured ACK policy", async () => {
        const { sim, connecting } = await startPos({
            ackTimeoutMs: 300,
            ackRetries: 1
        });

        await sim.elapse(300);
        await sim.expectCommand("0100");
        await sim.elapse(300);

        await expect(connecting).rejects.toThrow(TimeoutError);
    });
});
