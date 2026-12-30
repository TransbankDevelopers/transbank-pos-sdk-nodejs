import { describe, expect, it } from "@jest/globals";
import {
    BusyError,
    ConnectionError,
    MalformedResponseError,
    RejectedError,
    TimeoutError
} from "../../../src/errors.js";
import type { IntermediateMessage } from "../../../src/response/index.js";
import { track } from "../../support/track.js";
import { ACK, buildResponseFrame } from "../../support/frames.js";
import { createRecordingLogger } from "../../support/link.js";
import { setupPos } from "../../support/pos.js";

const APPROVED = "0810|00|597029414300|IM750164";
const TIMEOUT_MS = 5000;

const { connectPos } = setupPos();

describe("Pos common commands", () => {
    it("polls the POS", async () => {
        const { pos, sim } = await connectPos();

        const poll = track(pos.poll());
        await sim.expectCommand("0100");
        await sim.sendAck();

        await expect(poll).resolves.toBeUndefined();
    });

    it("loads the keys", async () => {
        const { pos, sim } = await connectPos();

        const loadKeys = track(pos.loadKeys());
        await sim.expectCommand("0800");
        await sim.sendAck();
        await sim.sendResponse("0210|00");
        await sim.expectAck();
        await sim.sendResponse(APPROVED);
        await sim.expectAck();

        await expect(loadKeys).resolves.toMatchObject({
            responseCode: { value: 0, isSuccess: true },
            terminalId: "IM750164",
            raw: APPROVED
        });
    });

    it("reads the response as Latin-1", async () => {
        const { pos, sim } = await connectPos();

        const loadKeys = track(pos.loadKeys());
        await sim.expectCommand("0800");
        await sim.sendAck();
        await sim.sendResponse("0810|00|597029414300|ÑANDÚ");
        await sim.expectAck();

        await expect(loadKeys).resolves.toHaveProperty("terminalId", "ÑANDÚ");
    });

    it("rejects a malformed response", async () => {
        const { pos, sim } = await connectPos();

        const loadKeys = track(pos.loadKeys());
        await sim.expectCommand("0800");
        await sim.sendAck();
        await sim.sendResponse("0810|XX");
        await sim.expectAck();

        await expect(loadKeys).rejects.toThrow(MalformedResponseError);
    });
});

describe("Pos failed commands", () => {
    it("rejects a second command and keeps the first", async () => {
        const { pos, sim } = await connectPos();

        const first = track(pos.loadKeys());
        await sim.expectCommand("0800");
        await expect(pos.poll()).rejects.toThrow(BusyError);
        await sim.sendAck();
        await sim.sendResponse(APPROVED);
        await sim.expectAck();

        await expect(first).resolves.toHaveProperty("raw", APPROVED);
    });

    it.each([
        [true, [ACK]],
        [false, []]
    ])(
        "tells if the POS acknowledged the command before the timeout (%p)",
        async (isAcknowledged, answers) => {
            const { pos, sim } = await connectPos({
                timeoutMs: TIMEOUT_MS,
                ackRetries: 0
            });

            const loadKeys = track(pos.loadKeys());
            await sim.expectCommand("0800");
            await sim.sendBytes(Buffer.from(answers));
            await sim.elapse(TIMEOUT_MS);

            await expect(loadKeys).rejects.toBeInstanceOf(TimeoutError);
            await expect(loadKeys).rejects.toHaveProperty(
                "isAcknowledged",
                isAcknowledged
            );
        }
    );

    it("tells that the POS rejected the command", async () => {
        const { pos, sim } = await connectPos({ ackRetries: 0 });

        const loadKeys = track(pos.loadKeys());
        await sim.expectCommand("0800");
        await sim.sendNack();

        await expect(loadKeys).rejects.toThrow(RejectedError);
    });

    it("rejects the command when the port is lost", async () => {
        const { pos, sim } = await connectPos();

        const loadKeys = track(pos.loadKeys());
        await sim.expectCommand("0800");
        await sim.loseConnection();

        await expect(loadKeys).rejects.toThrow(ConnectionError);
    });

    it("accepts a command after a failure", async () => {
        const { pos, sim } = await connectPos({ ackRetries: 0 });
        const failed = track(pos.loadKeys());
        await sim.expectCommand("0800");
        await sim.sendNack();
        await expect(failed).rejects.toThrow();

        const poll = track(pos.poll());
        await sim.expectCommand("0100");
        await sim.sendAck();

        await expect(poll).resolves.toBeUndefined();
    });
});

describe("Pos intermediate messages", () => {
    it("publishes the readable messages in order", async () => {
        const { pos, sim } = await connectPos();
        const messages: IntermediateMessage[] = [];

        pos.on("intermediate", (message) => {
            messages.push(message);
        });

        await sim.sendResponse("0900|78");
        await sim.sendResponse("0900|XX");
        await sim.sendResponse("0900|82");

        expect(messages.map(({ raw }) => raw)).toStrictEqual([
            "0900|78",
            "0900|82"
        ]);
        await sim.assertNoMoreWrites();
    });

    it("completes the command when a listener throws", async () => {
        const { pos, sim } = await connectPos();

        pos.on("intermediate", () => {
            throw new Error("Listener error");
        });

        const loadKeys = track(pos.loadKeys());
        await sim.expectCommand("0800");
        await sim.sendAck();
        const intermediate = sim.sendResponse("0900|78");
        await expect(intermediate).rejects.toThrow("Listener error");
        await sim.sendResponse(APPROVED);
        await sim.expectAck();

        await expect(loadKeys).resolves.toHaveProperty("raw", APPROVED);
    });
});

describe("Pos logger", () => {
    it("only shows the transaction data at trace level", async () => {
        const logger = createRecordingLogger();
        const { pos, sim } = await connectPos({ logger });

        const loadKeys = track(pos.loadKeys());
        await sim.expectCommand("0800");
        await sim.sendAck();
        await sim.sendResponse(APPROVED);
        await loadKeys;

        const bytes = buildResponseFrame(APPROVED).toString("hex");

        const debug = logger.entries.filter((entry) =>
            entry.startsWith("debug")
        );

        const trace = logger.entries.map((entry) => entry.replaceAll(" ", ""));

        expect(debug.join()).not.toContain("597029414300");
        expect(trace).toContain(`traceread${bytes}`);
    });
});
