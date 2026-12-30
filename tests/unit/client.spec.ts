import { describe, expect, it } from "@jest/globals";
import { requestAck, requestResponse } from "../../src/client.js";
import { ACK, buildResponseFrame } from "../support/frames.js";
import { settle } from "../support/posSimulator.js";
import { createSession, openSession } from "../support/session.js";
import { track } from "../support/track.js";

const POLICY = {
    timeoutMs: 5000,
    ackTimeoutMs: 1000,
    ackRetries: 0,
    requiresAck: false
};

const POLL = { payload: "0100", isRepeatable: true };
const LOAD_KEYS = { payload: "0800", isRepeatable: true, responseCode: "0810" };

describe("client requests", () => {
    it("ignores a frame while it waits for the ACK", async () => {
        const { session, transport } = await openSession();

        const poll = track(requestAck(session, POLL, POLICY));
        transport.receive(buildResponseFrame("0810|00"));
        await settle();
        const settledEarly = poll.state.settled;
        transport.receive(Uint8Array.of(ACK));

        expect(settledEarly).toBe(false);
        await expect(poll).resolves.toBe(true);
    });

    it("tells that a write failed without losing the port", async () => {
        const { session, transport } = await openSession();
        const error = new Error("EIO");
        transport.writeError = error;

        const loadKeys = requestResponse(session, LOAD_KEYS, POLICY);

        await expect(loadKeys).rejects.toMatchObject({
            failure: { reason: "writeFailed", isAcknowledged: false, error }
        });
    });

    it("rejects a request on a closed session", async () => {
        const { session } = createSession();

        const loadKeys = requestResponse(session, LOAD_KEYS, POLICY);

        await expect(loadKeys).rejects.toThrow("The session is not open.");
    });
});
