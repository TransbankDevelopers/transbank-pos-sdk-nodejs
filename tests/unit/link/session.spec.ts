import { describe, expect, it } from "@jest/globals";
import { Session } from "../../../src/link";
import type { LinkConfig, SessionEvent } from "../../../src/link";
import {
    ACK,
    NACK,
    STX,
    buildCommandFrame,
    buildFrameWithInvalidLrc,
    buildResponseFrame
} from "../../support/frames";
import {
    FakeTransport,
    ManualClock,
    createRecordingLogger
} from "../../support/link";
import { settle } from "../../support/posSimulator";

const ACK_TIMEOUT_MS = 1000;
const FRAME_TIMEOUT_MS = 2000;
const CONFIG: LinkConfig = {
    ackTimeoutMs: ACK_TIMEOUT_MS,
    ackRetries: 3,
    frameTimeoutMs: FRAME_TIMEOUT_MS,
    responseLrc: "includesStx"
};
const REPEATABLE = { retransmitOnAckTimeout: true };
const NOT_REPEATABLE = { retransmitOnAckTimeout: false };
const SALE = "0200|1000|1|0|0";

const hexOf = (bytes: Uint8Array): string => Buffer.from(bytes).toString("hex");

const commandHex = (payload: string): string =>
    hexOf(buildCommandFrame(payload));

const ACK_HEX = hexOf(Uint8Array.of(ACK));
const NACK_HEX = hexOf(Uint8Array.of(NACK));

const describeEvent = (event: SessionEvent): string => {
    switch (event.type) {
        case "frame":
        case "intermediate":
            return `${event.type} ${Buffer.from(event.payload).toString()}`;
        case "unacknowledged":
            return `${event.type} ${event.reason}`;
        case "writeFailed":
            return `${event.type} ${event.error.message}`;
        case "disconnected":
            return `${event.type} ${event.error?.message ?? "closed"}`;
        case "ack":
            return event.type;
    }
};

const createSession = () => {
    const transport = new FakeTransport();
    const clock = new ManualClock();
    const logger = createRecordingLogger();
    const events: string[] = [];
    const session = new Session(transport, CONFIG, { clock, logger });

    const unsubscribe = session.subscribe((event) => {
        events.push(describeEvent(event));
    });

    return { session, transport, clock, logger, events, unsubscribe };
};

const openSession = async () => {
    const context = createSession();
    await context.session.open();

    return context;
};

const send = (
    session: Session,
    payload: string,
    options = REPEATABLE
): void => {
    session.send(Buffer.from(payload), options);
};

const sendAfterNextFrame = (session: Session, payload: string): void => {
    const unsubscribe = session.subscribe(() => {
        unsubscribe();
        send(session, payload, { retransmitOnAckTimeout: payload !== SALE });
    });
};

describe("session exchange", () => {
    it("writes the command and publishes the ACK and the response", async () => {
        const { session, transport, events } = await openSession();

        send(session, "0800");
        transport.receive(Uint8Array.of(ACK));
        transport.receive(buildResponseFrame("0810|00"));

        expect(transport.writes).toStrictEqual([commandHex("0800"), ACK_HEX]);
        expect(events).toStrictEqual(["ack", "frame 0810|00"]);
    });

    it("answers NACK to an invalid frame without a command", async () => {
        const { transport, events } = await openSession();

        transport.receive(buildFrameWithInvalidLrc("0810|00"));

        expect(transport.writes).toStrictEqual([NACK_HEX]);
        expect(events).toStrictEqual([]);
    });

    it("publishes intermediate messages without answering", async () => {
        const { transport, events } = await openSession();

        transport.receive(buildResponseFrame("0900|78"));

        expect(transport.writes).toStrictEqual([]);
        expect(events).toStrictEqual(["intermediate 0900|78"]);
    });

    it("stops publishing to a listener that unsubscribed", async () => {
        const { transport, events, unsubscribe } = await openSession();

        unsubscribe();
        transport.receive(Uint8Array.of(ACK));

        expect(events).toStrictEqual([]);
    });

    it("does not deliver the current event to a listener added by another", async () => {
        const { session, transport } = await openSession();
        const late: string[] = [];

        const recordLate = (event: SessionEvent): void => {
            late.push(describeEvent(event));
        };

        session.subscribe(() => {
            session.subscribe(recordLate);
        });

        transport.receive(buildResponseFrame("0810|00"));
        const duringFirst = late.splice(0);
        transport.receive(Uint8Array.of(ACK));

        expect(duringFirst).toStrictEqual([]);
        expect(late).toStrictEqual(["ack"]);
    });

    it("lets a listener send the next command", async () => {
        const { session, transport } = await openSession();

        const next = session.subscribe((event) => {
            next();
            expect(event.type).toBe("frame");
            send(session, "0100");
        });

        transport.receive(buildResponseFrame("0810|00"));

        expect(transport.writes).toStrictEqual([ACK_HEX, commandHex("0100")]);
    });
});

describe("session ACK timer", () => {
    it("retransmits until the retries run out", async () => {
        const { session, transport, clock, events } = await openSession();
        send(session, "0100");

        [1, 2, 3, 4].forEach(() => {
            clock.advance(ACK_TIMEOUT_MS);
        });

        const poll = commandHex("0100");
        expect(transport.writes).toStrictEqual([poll, poll, poll, poll]);
        expect(events).toStrictEqual(["unacknowledged ackTimeout"]);
        expect(clock.pendingTimers()).toBe(0);
    });

    it("does not retransmit before the timer expires", async () => {
        const { session, transport, clock } = await openSession();
        send(session, "0100");

        clock.advance(ACK_TIMEOUT_MS - 1);

        expect(transport.writes).toStrictEqual([commandHex("0100")]);
    });

    it("restarts the timer when the POS answers NACK", async () => {
        const { session, transport, clock } = await openSession();
        send(session, SALE, NOT_REPEATABLE);
        clock.advance(ACK_TIMEOUT_MS - 1);
        transport.receive(Uint8Array.of(NACK));

        clock.advance(ACK_TIMEOUT_MS - 1);

        const sale = commandHex(SALE);
        expect(transport.writes).toStrictEqual([sale, sale]);
        expect(clock.pendingTimers()).toBe(1);
    });

    it("does not repeat a sale without ACK and still gets its response", async () => {
        const { session, transport, clock, events } = await openSession();
        send(session, SALE, NOT_REPEATABLE);

        clock.advance(ACK_TIMEOUT_MS);
        transport.receive(buildResponseFrame("0210|00"));

        expect(transport.writes).toStrictEqual([commandHex(SALE), ACK_HEX]);
        expect(events).toStrictEqual([
            "unacknowledged ackTimeout",
            "frame 0210|00"
        ]);
    });

    it("keeps a sale response that is arriving when the timer expires", async () => {
        const { session, transport, clock, events, logger } =
            await openSession();
        const response = buildResponseFrame("0210|00");
        send(session, SALE, NOT_REPEATABLE);
        transport.receive(response.subarray(0, 5));

        clock.advance(ACK_TIMEOUT_MS);
        transport.receive(response.subarray(5));

        expect(events).toStrictEqual(["frame 0210|00"]);
        expect(transport.writes).toStrictEqual([commandHex(SALE), ACK_HEX]);
        expect(logger.entries).not.toContain("debug command retransmitted");
    });

    it("stops when the ACK arrives", async () => {
        const { session, transport, clock } = await openSession();
        send(session, "0100");

        transport.receive(Uint8Array.of(ACK));

        expect(clock.pendingTimers()).toBe(0);
    });

    it("stops when the command finishes", async () => {
        const { session, clock, transport } = await openSession();
        send(session, "0100");

        session.finish();
        clock.advance(ACK_TIMEOUT_MS);

        expect(clock.pendingTimers()).toBe(0);
        expect(transport.writes).toHaveLength(1);
    });
});

describe("session finished command", () => {
    it("does not repeat a sale when a late NACK arrives", async () => {
        const { session, transport } = await openSession();
        send(session, SALE, NOT_REPEATABLE);
        session.finish();

        transport.receive(Uint8Array.of(NACK));

        expect(transport.writes).toStrictEqual([commandHex(SALE)]);
    });
});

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

    it("answers but does not publish older messages to a new command", async () => {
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

        expect(events).toStrictEqual(["frame 0210|00"]);
        expect(transport.writes).toStrictEqual([
            ACK_HEX,
            commandHex(SALE),
            NACK_HEX,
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

describe("session errors", () => {
    it("rejects opening when the transport fails", async () => {
        const { session, transport } = createSession();
        transport.openError = new Error("No such port");

        await expect(session.open()).rejects.toThrow("No such port");
        expect(session.isOpen()).toBe(false);
    });

    it("throws when sending without an open transport", () => {
        const { session } = createSession();

        expect(() => {
            send(session, "0100");
        }).toThrow("The session is not open.");
    });

    it("publishes a failed write and accepts the next command", async () => {
        const { session, transport, clock, events } = await openSession();
        transport.writeError = new Error("Write error");
        send(session, "0100");
        await settle();
        const timersAfterFailure = clock.pendingTimers();
        transport.writeError = null;

        send(session, "0100");
        transport.receive(Uint8Array.of(ACK));

        expect(timersAfterFailure).toBe(0);
        expect(events).toStrictEqual(["writeFailed Write error", "ack"]);
        expect(transport.writes).toStrictEqual([commandHex("0100")]);
    });

    it("publishes an unexpected disconnection and stops the timers", async () => {
        const { session, transport, clock, events } = await openSession();
        send(session, "0100");
        transport.receive(Uint8Array.of(STX));

        transport.disconnect(new Error("Unplugged"));

        expect(events).toStrictEqual(["disconnected Unplugged"]);
        expect(clock.pendingTimers()).toBe(0);
        expect(session.isOpen()).toBe(false);
    });

    it("ignores bytes that arrive after closing", async () => {
        const { session, transport, events } = await openSession();

        await session.close();
        transport.receive(buildResponseFrame("0810|00"));

        expect(events).toStrictEqual(["disconnected closed"]);
        expect(transport.writes).toStrictEqual([]);
    });

    it("forgets a partial frame when it is opened again", async () => {
        const { session, transport, events } = await openSession();
        transport.receive(Uint8Array.of(STX));
        await session.close();
        await session.open();

        transport.receive(Uint8Array.of(ACK));

        expect(events).toStrictEqual(["disconnected closed", "ack"]);
    });
});

describe("session diagnostics", () => {
    it("works without a clock or a logger", async () => {
        const transport = new FakeTransport();
        const session = new Session(transport, CONFIG);
        await session.open();

        send(session, "0100");
        transport.receive(Uint8Array.of(ACK));

        expect(transport.writes).toStrictEqual([commandHex("0100")]);
    });

    it("reports why the port closed and why a write failed", async () => {
        const { session, transport, logger } = await openSession();
        transport.writeError = new Error("Write error");
        send(session, "0100");
        await settle();
        transport.disconnect(new Error("Unplugged"));

        expect(logger.entries.slice(-2)).toStrictEqual([
            "debug write failed: Write error",
            "debug port closed: Unplugged"
        ]);
    });

    it("reports the bytes at trace level", async () => {
        const { session, transport, logger } = await openSession();

        send(session, "0100");
        transport.receive(Uint8Array.of(ACK));

        expect(logger.entries).toStrictEqual([
            "debug port opened",
            "trace written 02 30 31 30 30 03 02",
            "trace read 06",
            "debug ACK received"
        ]);
    });

    it("reports retransmissions, NACK and discarded frames", async () => {
        const { session, transport, clock, logger } = await openSession();
        transport.receive(buildFrameWithInvalidLrc("0810|00"));
        transport.receive(Uint8Array.of(STX));
        clock.advance(FRAME_TIMEOUT_MS);
        send(session, "0100");
        clock.advance(ACK_TIMEOUT_MS);

        const debug = logger.entries.filter((entry) =>
            entry.startsWith("debug")
        );

        expect(debug).toStrictEqual([
            "debug port opened",
            "debug invalid frame, NACK sent",
            "debug incomplete frame discarded",
            "debug no ACK in time",
            "debug command retransmitted"
        ]);
    });
});
