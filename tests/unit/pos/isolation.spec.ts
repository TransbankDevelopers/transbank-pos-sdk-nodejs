import { describe, expect, it, jest } from "@jest/globals";
import { SerialPortMock } from "serialport";
import { ConnectionError } from "../../../src/errors.js";
import { track } from "../../support/track.js";
import { ACK } from "../../support/frames.js";
import { lastOpenedPort } from "../../support/openedPorts.js";
import { setupPos } from "../../support/pos.js";
import { settle } from "../../support/posSimulator.js";
import { failClose } from "../../support/serialTransport.js";

const FAILING_PORT = "/dev/a-pos";
const ANSWERING_PORT = "/dev/b-pos";
const CONNECTION_LIMIT_MS = 4000;

const { connectPos, createPos } = setupPos();

const openedPort = () => {
    const port = lastOpenedPort();

    if (!port) {
        throw new Error("No port was opened");
    }

    return port;
};

const connectAfterFailedClose = async () => {
    SerialPortMock.binding.reset();
    SerialPortMock.binding.createPort(FAILING_PORT, { record: true });
    SerialPortMock.binding.createPort(ANSWERING_PORT, { record: true });
    const pos = createPos();
    const events: string[] = [];

    pos.on("connected", (port) => {
        events.push(`connected ${port}`);
    });

    pos.on("disconnected", () => {
        events.push("disconnected");
    });

    const searching = track(pos.autoconnect());
    await settle();
    const failed = openedPort();
    failClose(failed, new Error("Driver error"));
    await jest.advanceTimersByTimeAsync(CONNECTION_LIMIT_MS);
    await settle();
    const answering = openedPort();
    answering.emitData(Buffer.from([ACK]));
    await searching;

    return { pos, events, failed, answering };
};

describe("Pos port that failed to close", () => {
    it("does not affect the next connection", async () => {
        const { pos, events, failed, answering } =
            await connectAfterFailedClose();

        await jest.advanceTimersByTimeAsync(CONNECTION_LIMIT_MS);
        await settle();

        expect(failed.isOpen).toBe(false);
        expect(answering.isOpen).toBe(true);
        expect(pos.connectedPort).toBe(ANSWERING_PORT);
        expect(events).toStrictEqual([`connected ${ANSWERING_PORT}`]);
    });

    it("leaves no port open after disconnecting", async () => {
        const { pos, events, failed, answering } =
            await connectAfterFailedClose();

        await pos.disconnect();

        expect([failed.isOpen, answering.isOpen]).toStrictEqual([false, false]);
        expect(events).toStrictEqual([
            `connected ${ANSWERING_PORT}`,
            "disconnected"
        ]);
    });
});

describe("Pos disconnected listener that throws", () => {
    const connectWithFailingListener = async () => {
        const context = await connectPos();

        context.pos.on("disconnected", () => {
            throw new Error("Listener error");
        });

        return context;
    };

    it("disconnects and throws the error afterwards", async () => {
        const { pos, sim } = await connectWithFailingListener();

        await expect(pos.disconnect()).resolves.toBeUndefined();

        await expect(sim.elapse(0)).rejects.toThrow("Listener error");
        expect(pos.connectedPort).toBeNull();
        expect(openedPort().isOpen).toBe(false);
    });

    it("rejects the command when the port is lost", async () => {
        const { pos, sim } = await connectWithFailingListener();
        const loadKeys = track(pos.loadKeys());
        await sim.expectCommand("0800");
        const losing = sim.loseConnection();

        await expect(losing).rejects.toThrow("Listener error");
        await expect(loadKeys).rejects.toThrow(ConnectionError);
        expect(pos.connectedPort).toBeNull();
    });
});
