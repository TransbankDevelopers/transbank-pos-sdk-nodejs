import { describe, expect, it } from "@jest/globals";
import {
    ACK,
    NACK,
    STX,
    buildFrameWithInvalidLrc,
    buildResponseFrame
} from "../../support/frames";
import {
    ACK_TIMEOUT_MS,
    FRAME_TIMEOUT_MS,
    NOT_REPEATABLE,
    SALE,
    commandHex,
    ACK_HEX,
    NACK_HEX,
    describeEvent,
    createSession,
    openSession,
    send,
    sendAfterNextFrame
} from "../../support/session";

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
