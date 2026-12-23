import { describe, expect, it } from "@jest/globals";
import { Protocol } from "../../../../src/link/protocol";
import type { Output } from "../../../../src/link/protocol";
import {
    ACK,
    NACK,
    buildCommandFrame,
    buildFrameWithInvalidLrc,
    buildIntegradoResponseFrame,
    buildResponseFrame
} from "../../../support/frames";

const REPEATABLE = { retransmitOnAckTimeout: true };
const NOT_REPEATABLE = { retransmitOnAckTimeout: false };

const bytesOf = (payload: string): Uint8Array =>
    Uint8Array.from(Buffer.from(payload));

const createProtocol = (ackRetries = 3): Protocol =>
    new Protocol({ ackRetries, responseLrc: "includesStx" });

const transmit = (bytes: Uint8Array): Output => ({
    type: "transmit",
    bytes: Uint8Array.from(bytes)
});

const transmission = (payload: string): Output[] => [
    transmit(buildCommandFrame(payload)),
    { type: "armAckTimer" }
];

const sendAck = transmit(Uint8Array.of(ACK));
const sendNack = transmit(Uint8Array.of(NACK));

const ackEvent: Output = { type: "event", event: { type: "ack" } };

const frameEvent = (payload: string): Output => ({
    type: "event",
    event: { type: "frame", payload: bytesOf(payload) }
});

const intermediateEvent = (payload: string): Output => ({
    type: "event",
    event: { type: "intermediate", payload: bytesOf(payload) }
});

describe("protocol commands", () => {
    it("transmits the frame and arms the ACK timer", () => {
        const protocol = createProtocol();

        const outputs = protocol.send(bytesOf("0100"), REPEATABLE);

        expect(outputs).toStrictEqual(transmission("0100"));
        expect(protocol.isAwaitingAck()).toBe(true);
    });

    it("completes the pending command on ACK", () => {
        const protocol = createProtocol();
        protocol.send(bytesOf("0100"), REPEATABLE);

        const outputs = protocol.receive(Uint8Array.of(ACK));

        expect(outputs).toStrictEqual([ackEvent]);
        expect(protocol.isAwaitingAck()).toBe(false);
        expect(protocol.ackTimedOut()).toStrictEqual([]);
    });

    it("cancels the retransmission when the command finishes", () => {
        const protocol = createProtocol();
        protocol.send(bytesOf("0800"), REPEATABLE);

        protocol.finish();

        expect(protocol.isAwaitingAck()).toBe(false);
        expect(protocol.ackTimedOut()).toStrictEqual([]);
    });

    it("restores the retries for each command", () => {
        const protocol = createProtocol(1);
        protocol.send(bytesOf("0100"), REPEATABLE);
        protocol.ackTimedOut();
        protocol.send(bytesOf("0800"), REPEATABLE);

        const outputs = protocol.ackTimedOut();

        expect(outputs).toStrictEqual(transmission("0800"));
    });
});

describe("protocol retransmissions", () => {
    it("retransmits on ACK timeout until the retries run out", () => {
        const protocol = createProtocol(2);
        protocol.send(bytesOf("0100"), REPEATABLE);

        expect(protocol.ackTimedOut()).toStrictEqual(transmission("0100"));
        expect(protocol.ackTimedOut()).toStrictEqual(transmission("0100"));
        expect(protocol.ackTimedOut()).toStrictEqual([]);
        expect(protocol.isAwaitingAck()).toBe(false);
    });

    it("retransmits on NACK until the retries run out", () => {
        const protocol = createProtocol(1);
        protocol.send(bytesOf("0100"), REPEATABLE);
        const nack = Uint8Array.of(NACK);

        expect(protocol.receive(nack)).toStrictEqual(transmission("0100"));
        expect(protocol.receive(nack)).toStrictEqual([]);
        expect(protocol.isAwaitingAck()).toBe(false);
    });

    it("does not retransmit a non repeatable command on ACK timeout", () => {
        const protocol = createProtocol();
        protocol.send(bytesOf("0200|1000|1|0|0"), NOT_REPEATABLE);

        expect(protocol.ackTimedOut()).toStrictEqual([]);
        expect(protocol.isAwaitingAck()).toBe(false);
    });

    it("retransmits a non repeatable command on NACK", () => {
        const protocol = createProtocol();
        protocol.send(bytesOf("0200|1000|1|0|0"), NOT_REPEATABLE);

        const outputs = protocol.receive(Uint8Array.of(NACK));

        expect(outputs).toStrictEqual(transmission("0200|1000|1|0|0"));
    });

    it("ignores a NACK without a pending command", () => {
        const outputs = createProtocol().receive(Uint8Array.of(NACK));

        expect(outputs).toStrictEqual([]);
    });

    it("keeps waiting for the ACK after a late frame", () => {
        const protocol = createProtocol();
        protocol.send(bytesOf("0800"), REPEATABLE);

        protocol.receive(buildResponseFrame("0810"));

        expect(protocol.isAwaitingAck()).toBe(true);
        expect(protocol.ackTimedOut()).toStrictEqual(transmission("0800"));
    });
});

describe("protocol frames", () => {
    it("answers ACK and publishes a valid frame split across reads", () => {
        const protocol = createProtocol();
        const frame = buildResponseFrame("0810|00");

        const first = protocol.receive(frame.subarray(0, 5));
        const second = protocol.receive(frame.subarray(5));

        expect(first).toStrictEqual([]);
        expect(second).toStrictEqual([sendAck, frameEvent("0810|00")]);
    });

    it("answers NACK without publishing a frame with an invalid LRC", () => {
        const frame = buildFrameWithInvalidLrc("0810|00");

        const outputs = createProtocol().receive(frame);

        expect(outputs).toStrictEqual([sendNack]);
    });

    it("validates the LRC of the configured model", () => {
        const protocol = new Protocol({
            ackRetries: 3,
            responseLrc: "excludesStx"
        });

        const valid = protocol.receive(buildIntegradoResponseFrame("0810"));
        const invalid = protocol.receive(buildResponseFrame("0810"));

        expect(valid).toStrictEqual([sendAck, frameEvent("0810")]);
        expect(invalid).toStrictEqual([sendNack]);
    });

    it("answers each frame of a single read", () => {
        const read = Buffer.concat([
            buildFrameWithInvalidLrc("0810"),
            buildResponseFrame("0810")
        ]);

        const outputs = createProtocol().receive(read);

        expect(outputs).toStrictEqual([sendNack, sendAck, frameEvent("0810")]);
    });
});

describe("protocol intermediate messages", () => {
    it("publishes them without answering", () => {
        const outputs = createProtocol().receive(buildResponseFrame("0900|78"));

        expect(outputs).toStrictEqual([intermediateEvent("0900|78")]);
    });

    it("publishes them without NACK when the LRC is invalid", () => {
        const frame = buildFrameWithInvalidLrc("0900|80");

        const outputs = createProtocol().receive(frame);

        expect(outputs).toStrictEqual([intermediateEvent("0900|80")]);
    });

    it("recognizes the function code with spaces around it", () => {
        const outputs = createProtocol().receive(
            buildResponseFrame(" 0900 |78")
        );

        expect(outputs).toStrictEqual([intermediateEvent(" 0900 |78")]);
    });

    it("answers a frame that only contains the code in another field", () => {
        const outputs = createProtocol().receive(
            buildResponseFrame("0810|0900")
        );

        expect(outputs).toStrictEqual([sendAck, frameEvent("0810|0900")]);
    });

    it("complete the pending command", () => {
        const protocol = createProtocol();
        protocol.send(bytesOf("0200|1000|1|0|1"), NOT_REPEATABLE);

        protocol.receive(buildResponseFrame("0900|78"));

        expect(protocol.isAwaitingAck()).toBe(false);
    });
});
