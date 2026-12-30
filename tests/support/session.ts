import { Session } from "../../src/link/index.js";
import type { LinkConfig, SessionEvent } from "../../src/link/index.js";
import { ACK, NACK, buildCommandFrame } from "./frames.js";
import { FakeTransport, ManualClock, createRecordingLogger } from "./link.js";

export const ACK_TIMEOUT_MS = 1000;
export const FRAME_TIMEOUT_MS = 2000;
export const CONFIG: LinkConfig = {
    ackTimeoutMs: ACK_TIMEOUT_MS,
    ackRetries: 3,
    frameTimeoutMs: FRAME_TIMEOUT_MS,
    responseLrc: "includesStx"
};
export const REPEATABLE = { retransmitOnAckTimeout: true };
export const NOT_REPEATABLE = { retransmitOnAckTimeout: false };
export const SALE = "0200|1000|1|0|0";

export const hexOf = (bytes: Uint8Array): string =>
    Buffer.from(bytes).toString("hex");

export const commandHex = (payload: string): string =>
    hexOf(buildCommandFrame(payload));

export const ACK_HEX = hexOf(Uint8Array.of(ACK));
export const NACK_HEX = hexOf(Uint8Array.of(NACK));

export const describeEvent = (event: SessionEvent): string => {
    switch (event.type) {
        case "frame":
        case "olderFrame":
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

export const createSession = () => {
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

export const openSession = async () => {
    const context = createSession();
    await context.session.open();

    return context;
};

export const send = (
    session: Session,
    payload: string,
    options = REPEATABLE
): void => {
    session.send(Buffer.from(payload), options);
};

export const sendAfterNextFrame = (session: Session, payload: string): void => {
    const unsubscribe = session.subscribe(() => {
        unsubscribe();
        send(session, payload, { retransmitOnAckTimeout: payload !== SALE });
    });
};
