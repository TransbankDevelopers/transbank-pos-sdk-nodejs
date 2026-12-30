import { afterEach, describe, expect, it, jest } from "@jest/globals";
import { SerialPortMock } from "serialport";
import { BusyError, ConnectionError } from "../../../src/errors.js";
import { track } from "../../support/track.js";
import { PORT_PATH } from "../../support/fakePort.js";
import { ACK } from "../../support/frames.js";
import { lastOpenedPort } from "../../support/openedPorts.js";
import { setupPos } from "../../support/pos.js";
import { settle } from "../../support/posSimulator.js";

const APPROVED = "0810|00|597029414300|IM750164";
const POLL_LENGTH = 7;
const FIRST_PORT = "/dev/a-pos";
const SECOND_PORT = "/dev/b-pos";

const { connectPos, createPos } = setupPos();

afterEach(() => {
    jest.restoreAllMocks();
});

const createTwoPorts = (): void => {
    SerialPortMock.binding.reset();
    SerialPortMock.binding.createPort(FIRST_PORT, { record: true });
    SerialPortMock.binding.createPort(SECOND_PORT, { record: true });
};

const answerPoll = (): void => {
    lastOpenedPort()?.emitData(Buffer.from([ACK]));
};

describe("Pos connection during a command", () => {
    it.each(["connect", "autoconnect"] as const)(
        "%s does not interrupt the command",
        async (operation) => {
            const { pos, sim } = await connectPos();
            const loadKeys = track(pos.loadKeys());
            await sim.expectCommand("0800");
            await sim.sendAck();

            const connecting = track<unknown>(pos[operation](PORT_PATH));

            await expect(connecting).rejects.toThrow(BusyError);
            await sim.sendResponse(APPROVED);
            await sim.expectAck();
            await expect(loadKeys).resolves.toHaveProperty("raw", APPROVED);
        }
    );

    it("rejects a command while it searches a port", async () => {
        const { pos, sim } = await connectPos();
        const searching = track(pos.autoconnect());

        await expect(pos.loadKeys()).rejects.toThrow(BusyError);

        await settle();
        answerPoll();
        await searching;
        await sim.restart();
        expect(pos.connectedPort).toBe(PORT_PATH);
    });

    it("connects again from a disconnected listener", async () => {
        const { pos, sim } = await connectPos();
        const reconnections: Promise<void>[] = [];

        pos.once("disconnected", () => {
            const reconnection = track(pos.connect(PORT_PATH));
            reconnections.push(reconnection);
        });

        const loadKeys = track(pos.loadKeys());
        await sim.expectCommand("0800");
        await sim.loseConnection();
        await settle();
        answerPoll();

        await expect(Promise.all(reconnections)).resolves.toHaveLength(1);
        await expect(loadKeys).rejects.toThrow(ConnectionError);
        expect(pos.connectedPort).toBe(PORT_PATH);
    });
});

describe("Pos cancelled connection", () => {
    it.each([0, 1, 2, 3, 5, 10])(
        "leaves nothing open after %p turns",
        async (turns) => {
            const pos = createPos();
            const events: string[] = [];

            pos.on("connected", () => {
                events.push("connected");
            });

            const connecting = track(pos.connect(PORT_PATH));
            await settle(turns);
            await pos.disconnect();
            await settle();

            await expect(connecting).rejects.toThrow(ConnectionError);
            expect(events).toStrictEqual([]);
            expect(pos.connectedPort).toBeNull();
            expect(lastOpenedPort()?.isOpen).not.toBe(true);
        }
    );

    it("does not connect again after disconnecting while it reconnects", async () => {
        const { pos } = await connectPos();

        const connecting = track(pos.connect(PORT_PATH));
        await pos.disconnect();
        await settle();

        await expect(connecting).rejects.toThrow(ConnectionError);
        expect(lastOpenedPort()?.isOpen).toBe(false);
    });

    it("stops the search of a port", async () => {
        createTwoPorts();
        const pos = createPos();
        const searching = track(pos.autoconnect());
        await settle();
        const first = lastOpenedPort();

        await pos.disconnect();
        await settle();

        await expect(searching).rejects.toThrow(ConnectionError);
        expect(lastOpenedPort()).toBe(first);
        expect(first?.isOpen).toBe(false);
    });

    it.each([0, 1, 3, 8])(
        "can connect right after cancelling at turn %p",
        async (turns) => {
            const pos = createPos();
            const cancelled = track(pos.connect(PORT_PATH));
            await settle(turns);
            await pos.disconnect();

            const again = track(pos.connect(PORT_PATH));
            await settle();
            answerPoll();
            await again;

            await expect(cancelled).rejects.toThrow(ConnectionError);
            expect(pos.connectedPort).toBe(PORT_PATH);
        }
    );

    it("never opens the port again after disconnecting", async () => {
        const { pos } = await connectPos();
        const previous = lastOpenedPort();

        const connecting = track(pos.connect(PORT_PATH));
        await pos.disconnect();
        await settle();

        await expect(connecting).rejects.toThrow(ConnectionError);
        expect(lastOpenedPort()).toBe(previous);
        expect(previous?.recording).toHaveLength(POLL_LENGTH);
    });

    it("leaves the previous port when it searches without ports", async () => {
        const { pos } = await connectPos();
        const previous = lastOpenedPort();
        jest.spyOn(SerialPortMock, "list").mockResolvedValue([]);

        await expect(pos.autoconnect()).resolves.toBeNull();

        expect(pos.connectedPort).toBeNull();
        expect(previous?.isOpen).toBe(false);
    });
});

describe("Pos port search overlap", () => {
    it("rejects a second search", async () => {
        const pos = createPos();
        const first = track(pos.autoconnect());

        await expect(pos.autoconnect()).rejects.toThrow(BusyError);
        await expect(pos.connect(PORT_PATH)).rejects.toThrow(BusyError);
        await settle();
        answerPoll();

        await expect(first).resolves.toMatchObject({ path: PORT_PATH });
    });

    it("tells the port when it finds the POS", async () => {
        const pos = createPos();
        const ports: string[] = [];

        pos.on("connected", (port) => {
            ports.push(port);
        });

        const searching = track(pos.autoconnect());
        await settle();
        answerPoll();
        await searching;

        expect(ports).toStrictEqual([PORT_PATH]);
    });
});
