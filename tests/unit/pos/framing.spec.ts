import { describe, expect, it } from "@jest/globals";
import {
    ACK,
    buildFrameWithInvalidLrc,
    buildResponseFrame
} from "../../support/frames.js";
import { setupPos } from "../../support/pos.js";
import { track } from "../../support/track.js";

const APPROVED = "0810|00|597029414300|IM750164";
const RESPONSE = buildResponseFrame(APPROVED);
const FRAME_TIMEOUT_MS = 2000;

const { connectPos } = setupPos();

const startLoadKeys = async () => {
    const { pos, sim } = await connectPos();
    const loadKeys = track(pos.loadKeys());
    await sim.expectCommand("0800");

    return { pos, sim, loadKeys };
};

describe("Pos response frames", () => {
    it("asks again for a response with an invalid LRC", async () => {
        const { sim, loadKeys } = await startLoadKeys();

        await sim.sendAck();
        await sim.nackInvalidThenAcceptValid(APPROVED);

        await expect(loadKeys).resolves.toHaveProperty("raw", APPROVED);
        await sim.assertNoMoreWrites();
    });

    it("answers a fragmented response once it is complete", async () => {
        const { sim, loadKeys } = await startLoadKeys();

        await sim.sendAck();
        await sim.sendFragmented(RESPONSE, 1000);

        await expect(loadKeys).resolves.toHaveProperty("raw", APPROVED);
    });

    it("accepts the ACK and the response in a single read", async () => {
        const { sim, loadKeys } = await startLoadKeys();

        await sim.sendBytes(Buffer.concat([Buffer.from([ACK]), RESPONSE]));
        await sim.expectAck();

        await expect(loadKeys).resolves.toHaveProperty("raw", APPROVED);
    });

    it("answers an invalid and a valid frame of a single read", async () => {
        const { sim, loadKeys } = await startLoadKeys();

        await sim.sendAck();
        await sim.sendBytes(
            Buffer.concat([buildFrameWithInvalidLrc(APPROVED), RESPONSE])
        );
        await sim.expectNack();
        await sim.expectAck();

        await expect(loadKeys).resolves.toHaveProperty("raw", APPROVED);
    });

    it("keeps the spaces of the raw response", async () => {
        const { sim, loadKeys } = await startLoadKeys();

        await sim.acknowledgeAndRespond(`${APPROVED}  `);

        await expect(loadKeys).resolves.toMatchObject({
            terminalId: "IM750164",
            raw: `${APPROVED}  `
        });
    });
});

describe("Pos truncated frames", () => {
    it("receives the response after a truncated message", async () => {
        const { sim, loadKeys } = await startLoadKeys();
        await sim.sendAck();
        await sim.sendBytes(buildResponseFrame("0900|80").subarray(0, 6));

        await sim.sendBytes(RESPONSE);
        await sim.expectAck();

        await expect(loadKeys).resolves.toHaveProperty("raw", APPROVED);
    });

    it("completes a command after an older truncated frame", async () => {
        const { pos, sim } = await connectPos();
        await sim.sendBytes(RESPONSE.subarray(0, 10));
        await sim.elapse(FRAME_TIMEOUT_MS);

        const loadKeys = track(pos.loadKeys());
        await sim.expectCommand("0800");
        await sim.acknowledgeAndRespond(APPROVED);

        await expect(loadKeys).resolves.toHaveProperty("raw", APPROVED);
    });
});

describe("Pos frames without a command", () => {
    it("answers ACK to a valid frame", async () => {
        const { sim } = await connectPos();

        await sim.sendResponse(APPROVED);

        await expect(sim.expectAck()).resolves.toBeUndefined();
    });

    it("answers NACK to an invalid frame", async () => {
        const { sim } = await connectPos();

        await sim.sendBytes(buildFrameWithInvalidLrc(APPROVED));

        await expect(sim.expectNack()).resolves.toBeUndefined();
    });
});
