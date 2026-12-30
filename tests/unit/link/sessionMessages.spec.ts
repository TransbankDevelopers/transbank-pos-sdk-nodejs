import { describe, expect, it } from "@jest/globals";
import {
    ACK,
    NACK,
    STX,
    buildFrameWithInvalidLrc,
    buildResponseFrame
} from "../../support/frames.js";
import { settle } from "../../support/posSimulator.js";
import {
    ACK_TIMEOUT_MS,
    FRAME_TIMEOUT_MS,
    NOT_REPEATABLE,
    REPEATABLE,
    SALE,
    commandHex,
    ACK_HEX,
    describeEvent,
    createSession,
    openSession,
    send,
    sendAfterNextFrame
} from "../../support/session.js";
import { callUntyped } from "../../support/untyped.js";

describe("session reads with several messages", () => {
    it("does not repeat a sale when a NACK follows its response", async () => {
        const { session, transport } = await openSession();

        session.subscribe(() => {
            session.finish();
        });

        send(session, SALE, NOT_REPEATABLE);

        transport.receive(
            Buffer.concat([buildResponseFrame("0210|00"), Uint8Array.of(NACK)])
        );

        expect(transport.writes).toStrictEqual([commandHex(SALE), ACK_HEX]);
    });

    it("stops handling a read when the port closes in the middle", async () => {
        const { transport, events } = await openSession();
        const frame = buildResponseFrame("0810|00");

        transport.onNextWrite = () => {
            transport.disconnect(null);
        };

        transport.receive(Buffer.concat([frame, frame]));

        expect(transport.writes).toStrictEqual([ACK_HEX]);
        expect(events).toStrictEqual(["disconnected closed"]);
    });
});

describe("session messages older than a command", () => {
    it("does not repeat a sale sent after the response that precedes a NACK", async () => {
        const { session, transport } = await openSession();
        sendAfterNextFrame(session, SALE);

        transport.receive(
            Buffer.concat([buildResponseFrame("0810|00"), Uint8Array.of(NACK)])
        );

        expect(transport.writes).toStrictEqual([ACK_HEX, commandHex(SALE)]);
    });

    it("does not repeat a sale sent after the message that follows a NACK", async () => {
        const { session, transport } = await openSession();
        send(session, "0800");
        sendAfterNextFrame(session, SALE);

        transport.receive(
            Buffer.concat([Uint8Array.of(NACK), buildResponseFrame("0900|78")])
        );

        expect(transport.writes).toStrictEqual([
            commandHex("0800"),
            commandHex(SALE)
        ]);
    });

    it("does not confirm a command with an ACK received before it", async () => {
        const { session, transport, clock, events } = await openSession();
        sendAfterNextFrame(session, "0100");
        transport.receive(
            Buffer.concat([buildResponseFrame("0810|00"), Uint8Array.of(ACK)])
        );

        clock.advance(ACK_TIMEOUT_MS);

        const poll = commandHex("0100");
        expect(events).toStrictEqual(["frame 0810|00"]);
        expect(transport.writes).toStrictEqual([ACK_HEX, poll, poll]);
    });

    it("does not publish older messages as the response of a new command", async () => {
        const { session, transport, events } = await openSession();
        sendAfterNextFrame(session, SALE);

        transport.receive(
            Buffer.concat([
                buildResponseFrame("0210|00"),
                buildResponseFrame("0900|78"),
                buildFrameWithInvalidLrc("0210|00"),
                buildResponseFrame("0210|00")
            ])
        );

        expect(events).toStrictEqual(["frame 0210|00", "olderFrame 0210|00"]);
        expect(transport.writes).toStrictEqual([
            ACK_HEX,
            commandHex(SALE),
            ACK_HEX,
            ACK_HEX
        ]);
    });

    it("retransmits a command sent before an older frame stopped", async () => {
        const { session, transport, clock } = await openSession();
        sendAfterNextFrame(session, "0100");
        transport.receive(
            Buffer.concat([buildResponseFrame("0810|00"), Uint8Array.of(STX)])
        );

        clock.advance(ACK_TIMEOUT_MS);

        const poll = commandHex("0100");
        expect(transport.writes).toStrictEqual([ACK_HEX, poll, poll]);
    });

    it("handles the next read against the new command", async () => {
        const { session, transport, events } = await openSession();
        sendAfterNextFrame(session, SALE);
        transport.receive(buildResponseFrame("0810|00"));

        transport.receive(Uint8Array.of(ACK));
        transport.receive(buildResponseFrame("0210|00"));

        expect(events).toStrictEqual(["frame 0810|00", "ack", "frame 0210|00"]);
    });
});

describe("session older frame split between reads", () => {
    const older = buildResponseFrame("0210|00");

    it("publishes it as older than a command sent in the first read", async () => {
        const { session, transport, events } = await openSession();
        sendAfterNextFrame(session, SALE);

        transport.receive(
            Buffer.concat([buildResponseFrame("0810|00"), older.subarray(0, 5)])
        );

        transport.receive(older.subarray(5));

        expect(events).toStrictEqual(["frame 0810|00", "olderFrame 0210|00"]);
        expect(transport.writes).toStrictEqual([
            ACK_HEX,
            commandHex(SALE),
            ACK_HEX
        ]);
    });

    it("publishes it as older than a command sent between reads", async () => {
        const { session, transport, events } = await openSession();
        transport.receive(older.subarray(0, 5));
        send(session, SALE, NOT_REPEATABLE);

        transport.receive(older.subarray(5));

        expect(events).toStrictEqual(["olderFrame 0210|00"]);
        expect(transport.writes).toStrictEqual([commandHex(SALE), ACK_HEX]);
    });

    it("does not ask to resend it when its LRC is invalid", async () => {
        const { session, transport, events } = await openSession();
        const corrupt = buildFrameWithInvalidLrc("0210|00");
        transport.receive(corrupt.subarray(0, 5));
        send(session, SALE, NOT_REPEATABLE);

        transport.receive(corrupt.subarray(5));

        expect(events).toStrictEqual([]);
        expect(transport.writes).toStrictEqual([commandHex(SALE), ACK_HEX]);
    });

    it("receives a response after a stray STX", async () => {
        const { session, transport, events } = await openSession();
        transport.receive(Uint8Array.of(STX));
        send(session, SALE, NOT_REPEATABLE);

        transport.receive(Uint8Array.of(ACK));
        transport.receive(older);

        expect(events).toStrictEqual(["frame 0210|00"]);
        expect(transport.writes).toStrictEqual([commandHex(SALE), ACK_HEX]);
    });

    it("publishes the response that follows it in the same read", async () => {
        const { session, transport, events } = await openSession();
        transport.receive(older.subarray(0, 5));
        send(session, SALE, NOT_REPEATABLE);

        transport.receive(
            Buffer.concat([
                older.subarray(5),
                Uint8Array.of(ACK),
                buildResponseFrame("0210|01")
            ])
        );

        expect(events).toStrictEqual([
            "olderFrame 0210|00",
            "ack",
            "frame 0210|01"
        ]);
    });
});

describe("session stray STX before a command", () => {
    const response = buildResponseFrame("0210|00");

    it("publishes as older a frame that follows it before the command", async () => {
        const { session, transport, events } = await openSession();
        transport.receive(
            Buffer.concat([Uint8Array.of(STX), response.subarray(0, 5)])
        );
        send(session, SALE, NOT_REPEATABLE);

        transport.receive(response.subarray(5));

        expect(events).toStrictEqual(["olderFrame 0210|00"]);
        expect(transport.writes).toStrictEqual([commandHex(SALE), ACK_HEX]);
    });

    it("keeps the response that is arriving when the ACK timer expires", async () => {
        const { session, transport, clock, events } = await openSession();
        transport.receive(Uint8Array.of(STX));
        send(session, SALE, NOT_REPEATABLE);
        transport.receive(
            Buffer.concat([Uint8Array.of(ACK), response.subarray(0, 5)])
        );

        clock.advance(ACK_TIMEOUT_MS);
        transport.receive(response.subarray(5));

        expect(events).toStrictEqual(["frame 0210|00"]);
        expect(transport.writes).toStrictEqual([commandHex(SALE), ACK_HEX]);
    });

    it("reports a sale without ACK when that response stops", async () => {
        const { session, transport, clock, events } = await openSession();
        transport.receive(Uint8Array.of(STX));
        send(session, SALE, NOT_REPEATABLE);
        transport.receive(response.subarray(0, 5));

        clock.advance(ACK_TIMEOUT_MS);
        clock.advance(FRAME_TIMEOUT_MS);
        clock.advance(ACK_TIMEOUT_MS);

        expect(events).toStrictEqual(["unacknowledged ackTimeout"]);
        expect(clock.pendingTimers()).toBe(0);
    });
});

describe("session response whose ACK was lost", () => {
    it.each([
        ["a repeatable command", "0800", "0810|00", REPEATABLE],
        ["a sale", SALE, "0210|00", NOT_REPEATABLE]
    ])(
        "ends %s when the listener finishes it",
        async (_name, command, response, options) => {
            const { session, transport, clock, events } = await openSession();

            session.subscribe(() => {
                session.finish();
            });

            send(session, command, options);

            transport.receive(buildResponseFrame(response));
            clock.advance(ACK_TIMEOUT_MS);

            expect(events).toStrictEqual([`frame ${response}`]);
            expect(transport.writes).toStrictEqual([
                commandHex(command),
                ACK_HEX
            ]);
            expect(clock.pendingTimers()).toBe(0);
        }
    );

    it("sends the command again when the frame does not finish it", async () => {
        const { session, transport, clock, events } = await openSession();
        send(session, "0100");

        transport.receive(buildResponseFrame("0810|00"));
        clock.advance(ACK_TIMEOUT_MS);

        const poll = commandHex("0100");
        expect(events).toStrictEqual(["frame 0810|00"]);
        expect(transport.writes).toStrictEqual([poll, ACK_HEX, poll]);
    });

    it("reports a sale without ACK when the frame does not finish it", async () => {
        const { session, transport, clock, events } = await openSession();
        send(session, SALE, NOT_REPEATABLE);

        transport.receive(buildResponseFrame("0810|00"));
        clock.advance(ACK_TIMEOUT_MS);

        expect(events).toStrictEqual([
            "frame 0810|00",
            "unacknowledged ackTimeout"
        ]);
        expect(transport.writes).toStrictEqual([commandHex(SALE), ACK_HEX]);
    });
});

describe("session failed writes with the port open", () => {
    it("keeps a command when an older answer fails to be written", async () => {
        const { session, transport, clock, events } = await openSession();
        const failAnswer = transport.delayNextWriteFailure();
        sendAfterNextFrame(session, "0100");
        transport.receive(buildResponseFrame("0810|00"));

        failAnswer(new Error("Write error"));
        await settle();
        clock.advance(ACK_TIMEOUT_MS);

        const poll = commandHex("0100");
        expect(events).toStrictEqual(["frame 0810|00"]);
        expect(transport.writes).toStrictEqual([ACK_HEX, poll, poll]);
    });

    it("keeps a command when the write of a finished one fails", async () => {
        const { session, transport, events } = await openSession();
        const failFirst = transport.delayNextWriteFailure();
        send(session, "0800");
        session.finish();
        send(session, "0100");

        failFirst(new Error("Write error"));
        await settle();
        transport.receive(Uint8Array.of(ACK));

        expect(events).toStrictEqual(["ack"]);
    });

    it("reports the failed write after rejecting an invalid command", async () => {
        const { session, transport, events } = await openSession();
        const failWrite = transport.delayNextWriteFailure();
        send(session, "0100");

        const sendInvalid = (): void => {
            callUntyped(session, "send", null, REPEATABLE);
        };

        expect(sendInvalid).toThrow();
        failWrite(new Error("Write error"));
        await settle();

        expect(events).toStrictEqual(["writeFailed Write error"]);
    });

    it("reports the failed retransmission of the current command", async () => {
        const { session, transport, clock, events } = await openSession();
        send(session, "0100");
        const failRetry = transport.delayNextWriteFailure();
        clock.advance(ACK_TIMEOUT_MS);

        failRetry(new Error("Write error"));
        await settle();

        expect(events).toStrictEqual(["writeFailed Write error"]);
        expect(clock.pendingTimers()).toBe(0);
    });

    it("logs which write failed", async () => {
        const { session, transport, logger } = await openSession();
        const failAnswer = transport.delayNextWriteFailure();
        transport.receive(buildResponseFrame("0810|00"));
        failAnswer(new Error("Write error"));
        await settle();
        const failCommand = transport.delayNextWriteFailure();
        send(session, "0100");
        failCommand(new Error("Write error"));
        await settle();

        const failures = logger.entries.filter((entry) =>
            entry.includes("failed")
        );

        expect(failures).toStrictEqual([
            "debug answer write failed: Write error",
            "debug command write failed: Write error"
        ]);
    });
});

describe("session listener errors", () => {
    it("answers every frame and notifies the other listeners", async () => {
        const { session, transport, clock } = createSession();
        const received: string[] = [];

        session.subscribe(() => {
            throw new Error("Listener error");
        });

        session.subscribe((event) => {
            received.push(describeEvent(event));
        });

        await session.open();

        transport.receive(
            Buffer.concat([
                buildResponseFrame("0810|00"),
                buildResponseFrame("0510|00")
            ])
        );

        expect(transport.writes).toStrictEqual([ACK_HEX, ACK_HEX]);
        expect(received).toStrictEqual(["frame 0810|00", "frame 0510|00"]);
        expect(clock.pendingTimers()).toBe(2);
    });

    it("does not hide the error", async () => {
        const { session, transport, clock } = createSession();

        session.subscribe(() => {
            throw new Error("Listener error");
        });

        await session.open();
        transport.receive(Uint8Array.of(ACK));

        const runPending = (): void => {
            clock.advance(0);
        };

        expect(runPending).toThrow("Listener error");
    });
});

describe("session frame timer", () => {
    it("stops when the frame ends", async () => {
        const { transport, clock } = await openSession();
        const frame = buildResponseFrame("0810|00");
        transport.receive(frame.subarray(0, 4));
        const timersWhileOpen = clock.pendingTimers();

        transport.receive(frame.subarray(4));

        expect(timersWhileOpen).toBe(1);
        expect(clock.pendingTimers()).toBe(0);
    });

    it("accepts a response with a pause of one second", async () => {
        const { transport, clock, events } = await openSession();
        const frame = buildResponseFrame("0810|00");

        transport.receive(frame.subarray(0, 4));
        clock.advance(1000);
        transport.receive(frame.subarray(4));

        expect(events).toStrictEqual(["frame 0810|00"]);
    });

    it("counts from the last byte received", async () => {
        const { transport, clock, events } = await openSession();
        const frame = buildResponseFrame("0810|00");

        [0, 1, 2, 3].forEach((index) => {
            transport.receive(frame.subarray(index, index + 1));
            clock.advance(FRAME_TIMEOUT_MS - 1);
        });

        transport.receive(frame.subarray(4));

        expect(events).toStrictEqual(["frame 0810|00"]);
    });

    it("completes a sale after a truncated response", async () => {
        const { session, transport, clock, events } = await openSession();
        transport.receive(buildResponseFrame("0810|00").subarray(0, 5));
        clock.advance(FRAME_TIMEOUT_MS);

        send(session, SALE, NOT_REPEATABLE);
        transport.receive(Uint8Array.of(ACK));
        transport.receive(buildResponseFrame("0210|00"));

        expect(events).toStrictEqual(["ack", "frame 0210|00"]);
        expect(clock.pendingTimers()).toBe(0);
    });

    it("receives the ACK after a stray STX", async () => {
        const { session, transport, clock, events } = await openSession();
        transport.receive(Uint8Array.of(STX));
        clock.advance(FRAME_TIMEOUT_MS);

        send(session, "0100");
        transport.receive(Uint8Array.of(ACK));

        expect(events).toStrictEqual(["ack"]);
        expect(transport.writes).toHaveLength(1);
    });
});
