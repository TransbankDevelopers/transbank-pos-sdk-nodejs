import { describe, expect, it } from "@jest/globals";
import { Session } from "../../../src/link/index.js";
import type { SessionEvent } from "../../../src/link/index.js";
import {
    ACK,
    NACK,
    STX,
    buildFrameWithInvalidLrc,
    buildResponseFrame
} from "../../support/frames.js";
import { FakeTransport } from "../../support/link.js";
import { settle } from "../../support/posSimulator.js";
import {
    ACK_TIMEOUT_MS,
    FRAME_TIMEOUT_MS,
    CONFIG,
    NOT_REPEATABLE,
    REPEATABLE,
    SALE,
    commandHex,
    ACK_HEX,
    NACK_HEX,
    describeEvent,
    createSession,
    openSession,
    send,
    sendAfterNextFrame
} from "../../support/session.js";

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

    it("reports the messages older than a command", async () => {
        const { session, transport, logger } = await openSession();
        sendAfterNextFrame(session, SALE);
        transport.receive(
            Buffer.concat([
                buildResponseFrame("0810|00"),
                buildResponseFrame("0210|00"),
                buildResponseFrame("0900|78"),
                Uint8Array.of(NACK)
            ])
        );

        const older = logger.entries.filter((entry) => entry.includes("older"));

        expect(older).toStrictEqual([
            "debug frame older than the command received: 0210, 7 bytes",
            "debug frame older than the command ignored: 0900, 7 bytes",
            "debug NACK older than the command ignored"
        ]);
    });

    it("reports why the port closed and why a write failed", async () => {
        const { session, transport, logger } = await openSession();
        transport.writeError = new Error("Write error");
        send(session, "0100");
        await settle();
        transport.disconnect(new Error("Unplugged"));

        expect(logger.entries.slice(-2)).toStrictEqual([
            "debug command write failed: Write error",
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

describe("session ACK policy of a command", () => {
    it("uses the timeout and the retries of the command", async () => {
        const { session, transport, clock, events } = await openSession();
        session.send(Buffer.from("0100"), {
            ...REPEATABLE,
            ackTimeoutMs: 300,
            ackRetries: 1
        });

        clock.advance(300);
        clock.advance(300);

        const poll = commandHex("0100");
        expect(transport.writes).toStrictEqual([poll, poll]);
        expect(events).toStrictEqual(["unacknowledged ackTimeout"]);
    });

    it("goes back to the configured timeout with the next command", async () => {
        const { session, transport, clock } = await openSession();
        session.send(Buffer.from("0100"), { ...REPEATABLE, ackTimeoutMs: 300 });
        session.finish();
        send(session, "0800");

        clock.advance(ACK_TIMEOUT_MS - 1);
        const early = transport.writes.length;
        clock.advance(1);

        expect(early).toBe(2);
        expect(transport.writes).toHaveLength(3);
    });

    it("rejects invalid retries without replacing the command", async () => {
        const { session, transport } = await openSession();

        const sendInvalid = (): void => {
            session.send(Buffer.from("0100"), {
                ...REPEATABLE,
                ackRetries: -1
            });
        };

        expect(sendInvalid).toThrow(RangeError);
        expect(transport.writes).toStrictEqual([]);
    });
});

describe("session command waiting for its ACK", () => {
    it("rejects another command and keeps the first one", async () => {
        const { session, transport } = await openSession();
        send(session, SALE, NOT_REPEATABLE);

        const sendAnother = (): void => {
            send(session, "0200|2000|2|0|0", NOT_REPEATABLE);
        };

        expect(sendAnother).toThrow("Another command is waiting for its ACK.");
        transport.receive(Uint8Array.of(NACK));
        const sale = commandHex(SALE);
        expect(transport.writes).toStrictEqual([sale, sale]);
    });
});

describe("session timeouts", () => {
    const invalid = [Number.NaN, 0, -1, 2 ** 31, Number.POSITIVE_INFINITY];

    it.each(invalid)("rejects %p in the configuration", (timeout) => {
        const transport = new FakeTransport();

        expect(
            () => new Session(transport, { ...CONFIG, ackTimeoutMs: timeout })
        ).toThrow(RangeError);
        expect(
            () => new Session(transport, { ...CONFIG, frameTimeoutMs: timeout })
        ).toThrow(RangeError);
    });

    it.each(invalid)("rejects %p as the ACK timeout", async (timeout) => {
        const { session, transport, clock } = await openSession();

        const sendInvalid = (): void => {
            session.send(Buffer.from("0100"), {
                ...REPEATABLE,
                ackTimeoutMs: timeout
            });
        };

        expect(sendInvalid).toThrow(RangeError);
        expect(transport.writes).toStrictEqual([]);
        expect(clock.pendingTimers()).toBe(0);
    });
});

describe("session timeout limits", () => {
    it.each([1, 2 ** 31 - 1])("accepts %p", (timeout) => {
        const config = { ...CONFIG, ackTimeoutMs: timeout };

        const transport = new FakeTransport();

        expect(() => new Session(transport, config)).not.toThrow();
    });
});

describe("session debug log", () => {
    it("tells the function code of each frame", async () => {
        const { transport, logger } = await openSession();

        transport.receive(buildResponseFrame("0810|00"));

        expect(logger.entries).toContain("debug frame received: 0810, 7 bytes");
    });

    it("never includes a frame without separators", async () => {
        const { session, transport, logger } = await openSession();
        const secret = "0210 00 597029414300 IM750164 1234";
        sendAfterNextFrame(session, SALE);

        transport.receive(
            Buffer.concat([
                buildResponseFrame("0810|00"),
                buildResponseFrame(secret),
                buildFrameWithInvalidLrc(secret)
            ])
        );

        const older = logger.entries.filter((entry) =>
            entry.startsWith("debug frame older")
        );

        expect(older).toStrictEqual([
            "debug frame older than the command received: 0210, 34 bytes",
            "debug frame older than the command ignored: 0210, 34 bytes"
        ]);
    });
});
