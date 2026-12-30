import { describe, expect, it } from "@jest/globals";
import { STX, buildResponseFrame } from "../../support/frames.js";
import { lastOpenedPort } from "../../support/openedPorts.js";
import { setupPos } from "../../support/pos.js";
import { track } from "../../support/track.js";

const APPROVED = "0810|00|597029414300|IM750164";
const RESPONSE = buildResponseFrame(APPROVED);
const TIMEOUT_MS = 5000;
const FRAME_TIMEOUT_MS = 2000;
const CONNECTION_LIMIT_MS = 4000;

const { startPos, connectPos } = setupPos();

const startLoadKeys = async () => {
    const { pos, sim } = await connectPos({ timeoutMs: TIMEOUT_MS });
    const loadKeys = track(pos.loadKeys());
    await sim.expectCommand("0800");

    return { pos, sim, loadKeys };
};

describe("Pos response timeout", () => {
    it("loses a response that arrives after the timeout", async () => {
        const { pos, sim, loadKeys } = await startLoadKeys();
        await sim.sendAck();
        await sim.elapse(TIMEOUT_MS);
        await expect(loadKeys).rejects.toHaveProperty("name", "TimeoutError");

        await sim.sendResponse(APPROVED);
        await sim.expectAck();
        const poll = track(pos.poll());
        await sim.expectCommand("0100");
        await sim.sendAck();

        await expect(poll).resolves.toBeUndefined();
        await sim.assertNoMoreWrites();
    });

    it("keeps a response that is arriving when the time ends", async () => {
        const { sim, loadKeys } = await startLoadKeys();
        await sim.sendAck();
        await sim.elapse(TIMEOUT_MS - 200);
        await sim.sendBytes(RESPONSE.subarray(0, 5));
        await sim.elapse(500);
        const settledEarly = loadKeys.state.settled;

        await sim.sendBytes(RESPONSE.subarray(5));
        await sim.expectAck();

        expect(settledEarly).toBe(false);
        await expect(loadKeys).resolves.toHaveProperty("raw", APPROVED);
    });

    it("fails when the response that is arriving never ends", async () => {
        const { sim, loadKeys } = await startLoadKeys();
        await sim.sendAck();
        await sim.elapse(TIMEOUT_MS - 200);
        await sim.sendBytes(RESPONSE.subarray(0, 5));

        await sim.elapse(FRAME_TIMEOUT_MS + 200);

        expect(loadKeys.state.settled).toBe(true);
        await expect(loadKeys).rejects.toHaveProperty("isAcknowledged", true);
    });

    it("restarts with each message", async () => {
        const { sim, loadKeys } = await startLoadKeys();
        await sim.sendAck();
        await sim.elapse(TIMEOUT_MS - 1000);
        await sim.sendResponse("0900|78");
        await sim.elapse(TIMEOUT_MS - 1000);
        const settledEarly = loadKeys.state.settled;

        await sim.elapse(1000);

        expect(settledEarly).toBe(false);
        await expect(loadKeys).rejects.toHaveProperty("name", "TimeoutError");
    });

    it("takes a message as the ACK of the command", async () => {
        const { sim, loadKeys } = await startLoadKeys();
        await sim.sendResponse("0900|80");

        await sim.elapse(TIMEOUT_MS);

        await expect(loadKeys).rejects.toMatchObject({
            name: "TimeoutError",
            isAcknowledged: true
        });
    });

    it("does not end the next command with an old timeout", async () => {
        const { pos, sim } = await connectPos({ timeoutMs: TIMEOUT_MS });
        const poll = track(pos.poll());
        await sim.expectCommand("0100");
        await sim.sendAck();
        await poll;
        await sim.elapse(TIMEOUT_MS - 1000);

        const loadKeys = track(pos.loadKeys());
        await sim.expectCommand("0800");
        await sim.elapse(950);
        await sim.sendNack();

        await sim.expectCommand("0800");
        expect(loadKeys.state.settled).toBe(false);
    });
});

describe("Pos connection limit", () => {
    it("ends when a busy POS sends messages without ACK", async () => {
        const { pos, sim, connecting } = await startPos();

        for (let elapsed = 0; elapsed < CONNECTION_LIMIT_MS; elapsed += 1000) {
            await sim.sendResponse("0900|80");
            await sim.elapse(900);
        }

        expect(connecting.state.settled).toBe(true);
        await expect(connecting).rejects.toHaveProperty("name", "TimeoutError");
        expect(pos.connectedPort).toBeNull();
        expect(lastOpenedPort()?.isOpen).toBe(false);
    });

    it("ends when another device never stops a frame", async () => {
        const { sim, connecting } = await startPos();
        await sim.sendBytes(Buffer.from([STX]));

        for (let elapsed = 0; elapsed < CONNECTION_LIMIT_MS; elapsed += 500) {
            await sim.sendBytes(Buffer.from("AAAA"));
            await sim.elapse(400);
        }

        expect(connecting.state.settled).toBe(true);
        await expect(connecting).rejects.toHaveProperty("name", "TimeoutError");
    });
});
