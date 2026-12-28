import { describe, expect, it } from "@jest/globals";
import fc from "fast-check";
import { Protocol } from "../../../../src/link/protocol";
import type { Output, ResponseLrc } from "../../../../src/link/protocol";
import {
    ACK,
    ETX,
    NACK,
    STX,
    buildCommandFrame,
    buildFrameWithInvalidLrc,
    buildIntegradoResponseFrame,
    buildResponseFrame
} from "../../../support/frames";

const LATE_PAYLOAD = "0810|00|A\\";
const REPEATABLE = { retransmitOnAckTimeout: true };
const NOT_REPEATABLE = { retransmitOnAckTimeout: false };

const bytesOf = (payload: string): Uint8Array =>
    Uint8Array.from(Buffer.from(payload));

const createProtocol = (ackRetries = 3): Protocol =>
    new Protocol({ ackRetries, responseLrc: "includesStx" });

const receive = (protocol: Protocol, bytes: Uint8Array): Output[] =>
    Array.from(protocol.receive(bytes));

const transmit = (
    purpose: "command" | "answer",
    bytes: Uint8Array
): Output => ({
    type: "transmit",
    purpose,
    bytes: Uint8Array.from(bytes)
});

const transmission = (payload: string): Output[] => [
    transmit("command", buildCommandFrame(payload)),
    { type: "armAckTimer" }
];

const transmittedBytes = (outputs: Output[]): Uint8Array[] =>
    outputs.flatMap((output) =>
        output.type === "transmit" ? [output.bytes] : []
    );

const sendAck = transmit("answer", Uint8Array.of(ACK));
const sendNack = transmit("answer", Uint8Array.of(NACK));

const ackEvent: Output = { type: "event", event: { type: "ack" } };

const frameEvent = (payload: string, build = buildResponseFrame): Output => ({
    type: "event",
    event: {
        type: "frame",
        payload: bytesOf(payload),
        raw: Uint8Array.from(build(payload))
    }
});

const intermediateEvent = (
    payload: string,
    build = buildResponseFrame
): Output => ({
    type: "event",
    event: {
        type: "intermediate",
        payload: bytesOf(payload),
        raw: Uint8Array.from(build(payload))
    }
});

const armFrameTimer: Output = { type: "armFrameTimer" };

const withoutFrameTimers = (outputs: Output[]): Output[] =>
    outputs.filter(({ type }) => type !== "armFrameTimer");

const unacknowledged = (reason: "nack" | "ackTimeout"): Output => ({
    type: "event",
    event: { type: "unacknowledged", reason }
});

const splitAt = (bytes: Buffer, sizes: number[]): Buffer[] => {
    const chunks: Buffer[] = [];
    let start = 0;

    for (const size of sizes) {
        chunks.push(bytes.subarray(start, start + size));
        start += size;
    }

    return [...chunks, bytes.subarray(start)];
};

const payloads = fc
    .uint8Array({ maxLength: 64 })
    .map((bytes) =>
        Buffer.from(
            bytes.filter((byte) => byte !== STX && byte !== ETX)
        ).toString("latin1")
    );

const publishesFramesSplitAnywhere = (
    build: (payload: string) => Buffer,
    responseLrc: ResponseLrc
) =>
    fc.property(
        fc.array(payloads, { minLength: 1, maxLength: 4 }),
        fc.array(fc.nat({ max: 40 }), { maxLength: 12 }),
        (sent, sizes) => {
            const protocol = new Protocol({ ackRetries: 3, responseLrc });
            const bytes = Buffer.concat(sent.map(build));

            const outputs = splitAt(bytes, sizes).flatMap((chunk) =>
                receive(protocol, chunk)
            );

            expect(withoutFrameTimers(outputs)).toStrictEqual(
                sent.flatMap((payload) => [
                    sendAck,
                    {
                        type: "event",
                        event: {
                            type: "frame",
                            payload: Uint8Array.from(
                                Buffer.from(payload, "latin1")
                            ),
                            raw: Uint8Array.from(build(payload))
                        }
                    }
                ])
            );
        }
    );

const autoservicioFrames = publishesFramesSplitAnywhere(
    buildResponseFrame,
    "includesStx"
);
const integradoFrames = publishesFramesSplitAnywhere(
    buildIntegradoResponseFrame,
    "excludesStx"
);

const recoversFromNoise = fc.property(
    fc.uint8Array({ maxLength: 512 }),
    (noise) => {
        const protocol = createProtocol();
        receive(protocol, noise);
        protocol.frameTimedOut();

        const outputs = receive(protocol, buildResponseFrame("0810|00"));

        expect(outputs).toStrictEqual([sendAck, frameEvent("0810|00")]);
    }
);

describe("protocol configuration", () => {
    it.each([-1, 1.5, Number.NaN, Number.POSITIVE_INFINITY])(
        "rejects %p ACK retries",
        (ackRetries) => {
            expect(() => createProtocol(ackRetries)).toThrow(RangeError);
        }
    );

    it("does not retransmit without retries", () => {
        const protocol = createProtocol(0);
        protocol.send(bytesOf("0100"), REPEATABLE);

        expect(protocol.ackTimedOut()).toStrictEqual([
            unacknowledged("ackTimeout")
        ]);
    });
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

        const outputs = receive(protocol, Uint8Array.of(ACK));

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
        expect(protocol.ackTimedOut()).toStrictEqual([
            unacknowledged("ackTimeout")
        ]);
        expect(protocol.isAwaitingAck()).toBe(true);
    });

    it("retransmits the original frame when the caller changes the bytes", () => {
        const protocol = createProtocol();
        const [sent] = transmittedBytes(
            protocol.send(bytesOf("0100"), REPEATABLE)
        );
        sent?.fill(0);
        const [retransmitted] = transmittedBytes(protocol.ackTimedOut());
        retransmitted?.fill(0);

        expect(protocol.ackTimedOut()).toStrictEqual(transmission("0100"));
    });

    it("retransmits on NACK until the retries run out", () => {
        const protocol = createProtocol(1);
        protocol.send(bytesOf("0100"), REPEATABLE);
        const nack = Uint8Array.of(NACK);

        expect(receive(protocol, nack)).toStrictEqual(transmission("0100"));
        expect(receive(protocol, nack)).toStrictEqual([unacknowledged("nack")]);
        expect(protocol.isAwaitingAck()).toBe(false);
    });

    it("does not retransmit a non repeatable command on ACK timeout", () => {
        const protocol = createProtocol();
        protocol.send(bytesOf("0200|1000|1|0|0"), NOT_REPEATABLE);

        expect(protocol.ackTimedOut()).toStrictEqual([
            unacknowledged("ackTimeout")
        ]);
        expect(protocol.isAwaitingAck()).toBe(false);
    });

    it("retransmits a non repeatable command on NACK", () => {
        const protocol = createProtocol();
        protocol.send(bytesOf("0200|1000|1|0|0"), NOT_REPEATABLE);

        const outputs = receive(protocol, Uint8Array.of(NACK));

        expect(outputs).toStrictEqual(transmission("0200|1000|1|0|0"));
    });

    it("ignores a NACK without a pending command", () => {
        const outputs = receive(createProtocol(), Uint8Array.of(NACK));

        expect(outputs).toStrictEqual([]);
    });

    it("keeps waiting for the ACK after a late frame", () => {
        const protocol = createProtocol();
        protocol.send(bytesOf("0800"), REPEATABLE);

        receive(protocol, buildResponseFrame("0810"));

        expect(protocol.isAwaitingAck()).toBe(true);
        expect(protocol.ackTimedOut()).toStrictEqual(transmission("0800"));
    });
});

describe("protocol frames", () => {
    it("answers ACK and publishes a valid frame split across reads", () => {
        const protocol = createProtocol();
        const frame = buildResponseFrame("0810|00");

        const first = receive(protocol, frame.subarray(0, 5));
        const second = receive(protocol, frame.subarray(5));

        expect(first).toStrictEqual([armFrameTimer]);
        expect(second).toStrictEqual([sendAck, frameEvent("0810|00")]);
    });

    it("answers NACK without publishing a frame with an invalid LRC", () => {
        const frame = buildFrameWithInvalidLrc("0810|00");

        const outputs = receive(createProtocol(), frame);

        expect(outputs).toStrictEqual([sendNack]);
    });

    it("keeps the pending command after a frame with an invalid LRC", () => {
        const protocol = createProtocol();
        protocol.send(bytesOf("0800"), REPEATABLE);

        receive(protocol, buildFrameWithInvalidLrc("0810"));

        expect(protocol.isAwaitingAck()).toBe(true);
    });

    it("validates the LRC of the configured model", () => {
        const protocol = new Protocol({
            ackRetries: 3,
            responseLrc: "excludesStx"
        });

        const valid = receive(protocol, buildIntegradoResponseFrame("0810"));
        const invalid = receive(protocol, buildResponseFrame("0810"));

        expect(valid).toStrictEqual([
            sendAck,
            frameEvent("0810", buildIntegradoResponseFrame)
        ]);
        expect(invalid).toStrictEqual([sendNack]);
    });

    it("answers each frame of a single read", () => {
        const read = Buffer.concat([
            buildFrameWithInvalidLrc("0810"),
            buildResponseFrame("0810")
        ]);

        const outputs = receive(createProtocol(), read);

        expect(outputs).toStrictEqual([sendNack, sendAck, frameEvent("0810")]);
    });
});

describe("protocol frames split across reads", () => {
    it("publishes any Autoservicio frames", () => {
        expect(() => {
            fc.assert(autoservicioFrames);
        }).not.toThrow();
    });

    it("publishes any Integrado frames", () => {
        expect(() => {
            fc.assert(integradoFrames);
        }).not.toThrow();
    });
});

describe("protocol partial frames", () => {
    it("asks for the frame timer after each read that leaves a frame open", () => {
        const protocol = createProtocol();
        const frame = buildResponseFrame("0810");

        const first = receive(protocol, frame.subarray(0, 3));
        const second = receive(protocol, frame.subarray(3, 5));
        const last = receive(protocol, frame.subarray(5));

        expect(first).toStrictEqual([armFrameTimer]);
        expect(second).toStrictEqual([armFrameTimer]);
        expect(last).toStrictEqual([sendAck, frameEvent("0810")]);
    });

    it("asks for the frame timer when a read ends with the start of a frame", () => {
        const read = Buffer.concat([
            buildResponseFrame("0810"),
            buildResponseFrame("0210").subarray(0, 2)
        ]);

        const outputs = receive(createProtocol(), read);

        expect(outputs).toStrictEqual([
            sendAck,
            frameEvent("0810"),
            armFrameTimer
        ]);
    });

    it("completes the next command after a partial response times out", () => {
        const protocol = createProtocol();
        receive(protocol, buildResponseFrame("0810|00").subarray(0, 5));
        protocol.finish();
        protocol.frameTimedOut();
        protocol.send(bytesOf("0200|1000|1|0|0"), NOT_REPEATABLE);

        const ack = receive(protocol, Uint8Array.of(ACK));
        const response = receive(protocol, buildResponseFrame("0210|00"));

        expect(ack).toStrictEqual([ackEvent]);
        expect(response).toStrictEqual([sendAck, frameEvent("0210|00")]);
    });

    it("keeps the pending command when a partial frame times out", () => {
        const protocol = createProtocol();
        protocol.send(bytesOf("0800"), REPEATABLE);
        receive(protocol, buildResponseFrame("0810").subarray(0, 3));

        protocol.frameTimedOut();

        expect(protocol.isAwaitingAck()).toBe(true);
    });

    it("ignores the frame timer when the frame already ended", () => {
        const protocol = createProtocol();
        const frame = buildResponseFrame("0810");
        receive(protocol, frame.subarray(0, 3));
        receive(protocol, frame.subarray(3));

        protocol.frameTimedOut();
        const outputs = receive(protocol, buildResponseFrame("0210"));

        expect(outputs).toStrictEqual([sendAck, frameEvent("0210")]);
    });

    it("recovers from any noise once the frame timer expires", () => {
        expect(() => {
            fc.assert(recoversFromNoise);
        }).not.toThrow();
    });
});

describe("protocol ACK timeout during a response", () => {
    it("keeps the response of a sale whose ACK was lost", () => {
        const protocol = createProtocol();
        const response = buildResponseFrame("0210|00");
        protocol.send(bytesOf("0200|1000|1|0|0"), NOT_REPEATABLE);
        receive(protocol, response.subarray(0, 5));

        const timedOut = protocol.ackTimedOut();
        const outputs = receive(protocol, response.subarray(5));

        expect(timedOut).toStrictEqual([{ type: "armAckTimer" }]);
        expect(outputs).toStrictEqual([sendAck, frameEvent("0210|00")]);
    });

    it("waits for the response instead of repeating the command", () => {
        const protocol = createProtocol(1);
        protocol.send(bytesOf("0800"), REPEATABLE);
        receive(protocol, buildResponseFrame("0810|00").subarray(0, 5));

        const whileReceiving = protocol.ackTimedOut();
        protocol.frameTimedOut();
        const afterDiscarding = protocol.ackTimedOut();

        expect(whileReceiving).toStrictEqual([{ type: "armAckTimer" }]);
        expect(afterDiscarding).toStrictEqual(transmission("0800"));
    });

    it("keeps a response that starts after an older frame ends", () => {
        const protocol = createProtocol();
        const older = buildResponseFrame("0510|00");
        const response = buildResponseFrame("0210|00");
        receive(protocol, older.subarray(0, 5));
        protocol.send(bytesOf("0200|1000|1|0|0"), NOT_REPEATABLE);
        receive(protocol, older.subarray(5));
        receive(protocol, response.subarray(0, 5));

        protocol.ackTimedOut();
        const outputs = receive(protocol, response.subarray(5));

        expect(outputs).toStrictEqual([sendAck, frameEvent("0210|00")]);
    });

    it("keeps a response that starts after an older frame is discarded", () => {
        const protocol = createProtocol();
        const response = buildResponseFrame("0210|00");
        receive(protocol, Uint8Array.of(STX));
        protocol.send(bytesOf("0200|1000|1|0|0"), NOT_REPEATABLE);
        protocol.frameTimedOut();
        receive(protocol, response.subarray(0, 5));

        protocol.ackTimedOut();
        const outputs = receive(protocol, response.subarray(5));

        expect(outputs).toStrictEqual([sendAck, frameEvent("0210|00")]);
    });

    it("keeps a response that starts in the same read as the end of an older frame", () => {
        const protocol = createProtocol();
        const older = buildResponseFrame("0510|00");
        const response = buildResponseFrame("0210|00");
        receive(protocol, older.subarray(0, 5));
        protocol.send(bytesOf("0200|1000|1|0|0"), NOT_REPEATABLE);
        receive(
            protocol,
            Buffer.concat([older.subarray(5), response.subarray(0, 5)])
        );

        protocol.ackTimedOut();
        const outputs = receive(protocol, response.subarray(5));

        expect(outputs).toStrictEqual([sendAck, frameEvent("0210|00")]);
    });
});

describe("protocol stray STX", () => {
    it("receives the ACK of the retransmission", () => {
        const protocol = createProtocol();
        receive(protocol, Uint8Array.of(STX));
        protocol.send(bytesOf("0100"), REPEATABLE);
        const swallowed = receive(protocol, Uint8Array.of(ACK));

        const retransmission = protocol.ackTimedOut();
        const outputs = receive(protocol, Uint8Array.of(ACK));

        expect(swallowed).toStrictEqual([armFrameTimer]);
        expect(retransmission).toStrictEqual(transmission("0100"));
        expect(outputs).toStrictEqual([ackEvent]);
    });

    it("receives the response of a command that is not retransmitted", () => {
        const protocol = createProtocol();
        receive(protocol, Uint8Array.of(STX));
        protocol.send(bytesOf("0200|1000|1|0|0"), NOT_REPEATABLE);
        receive(protocol, Uint8Array.of(ACK));
        protocol.ackTimedOut();

        const outputs = receive(protocol, buildResponseFrame("0210|00"));

        expect(outputs).toStrictEqual([sendAck, frameEvent("0210|00")]);
    });

    it("does not repeat a sale when a late frame with LRC 0x15 ends", () => {
        const protocol = createProtocol();
        const late = buildResponseFrame(LATE_PAYLOAD);
        receive(protocol, late.subarray(0, 6));
        protocol.send(bytesOf("0200|1000|1|0|0"), NOT_REPEATABLE);

        const outputs = receive(protocol, late.subarray(6));

        expect(late.at(-1)).toBe(NACK);
        expect(outputs).toStrictEqual([
            sendAck,
            {
                type: "event",
                event: {
                    type: "olderFrame",
                    payload: bytesOf(LATE_PAYLOAD),
                    raw: Uint8Array.from(late)
                }
            }
        ]);
    });
});

describe("protocol intermediate messages", () => {
    it("publishes them without answering", () => {
        const outputs = receive(
            createProtocol(),
            buildResponseFrame("0900|78")
        );

        expect(outputs).toStrictEqual([intermediateEvent("0900|78")]);
    });

    it("publishes them without NACK when the LRC is invalid", () => {
        const frame = buildFrameWithInvalidLrc("0900|80");

        const outputs = receive(createProtocol(), frame);

        expect(outputs).toStrictEqual([
            intermediateEvent("0900|80", buildFrameWithInvalidLrc)
        ]);
    });

    it("recognizes the function code with spaces around it", () => {
        const outputs = receive(
            createProtocol(),
            buildResponseFrame(" 0900 |78")
        );

        expect(outputs).toStrictEqual([intermediateEvent(" 0900 |78")]);
    });

    it("recognizes a message that only has the function code", () => {
        const outputs = receive(createProtocol(), buildResponseFrame("0900"));

        expect(outputs).toStrictEqual([intermediateEvent("0900")]);
    });

    it("answers a frame that only contains the code in another field", () => {
        const outputs = receive(
            createProtocol(),
            buildResponseFrame("0810|0900")
        );

        expect(outputs).toStrictEqual([sendAck, frameEvent("0810|0900")]);
    });

    it("complete the pending command", () => {
        const protocol = createProtocol();
        protocol.send(bytesOf("0200|1000|1|0|1"), NOT_REPEATABLE);

        receive(protocol, buildResponseFrame("0900|78"));

        expect(protocol.isAwaitingAck()).toBe(false);
    });
});
