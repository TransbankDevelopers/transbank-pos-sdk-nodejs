import type { Session, SessionEvent } from "./link";
import { systemClock } from "./link/clock";
import type { UnacknowledgedReason } from "./link/protocol";
import { TransportWriteError } from "./link/transport";

export type Step<T> =
    { type: "ignore" } | { type: "continue" } | { type: "done"; value: T };

export type ExchangeHandlers<T> = {
    onAck: () => Step<T>;
    onFrame: (payload: Uint8Array) => Step<T>;
    onIntermediate: (payload: Uint8Array) => void;
    onRelease: () => void;
};

export type ExchangeOptions = {
    payload: Uint8Array;
    timeoutMs: number;
    ackTimeoutMs: number;
    ackRetries: number;
    isRepeatable: boolean;
    requiresAck: boolean;
};

export type ExchangeFailure =
    | { reason: UnacknowledgedReason }
    | { reason: "timeout"; isAcknowledged: boolean }
    | { reason: "writeFailed" | "disconnected"; error: Error | null };

export class ExchangeError extends Error {
    readonly failure: ExchangeFailure;

    constructor(failure: ExchangeFailure) {
        super(`The exchange failed: ${failure.reason}.`);
        this.failure = failure;
    }
}

type ExchangeState = { requiresAck: boolean; isAcknowledged: boolean };

const closingFailure = (
    error: Error | null,
    isAcknowledged: boolean
): ExchangeFailure => ({
    reason:
        error instanceof TransportWriteError && !isAcknowledged
            ? "writeFailed"
            : "disconnected",
    error
});

const failureOf = (
    event: SessionEvent,
    { requiresAck, isAcknowledged }: ExchangeState
): ExchangeFailure | null => {
    switch (event.type) {
        case "unacknowledged":
            return event.reason === "nack" || requiresAck
                ? { reason: event.reason }
                : null;
        case "writeFailed":
            return { reason: "writeFailed", error: event.error };
        case "disconnected":
            return closingFailure(event.error, isAcknowledged);
        case "ack":
        case "frame":
        case "olderFrame":
        case "intermediate":
            return null;
    }
};

export const exchange = <T>(
    session: Session,
    { payload, timeoutMs, isRepeatable, requiresAck, ...ack }: ExchangeOptions,
    handlers: ExchangeHandlers<T>
): Promise<T> =>
    new Promise((resolve, reject) => {
        let isAcknowledged = false;
        let cancelTimeout: () => void = () => undefined;

        const release = (): void => {
            cancelTimeout();
            unsubscribe();
            session.finish();
            handlers.onRelease();
        };

        const fail = (error: unknown): void => {
            release();
            reject(error);
        };

        const armTimeout = (): void => {
            cancelTimeout();

            cancelTimeout = systemClock.schedule(() => {
                fail(new ExchangeError({ reason: "timeout", isAcknowledged }));
            }, timeoutMs);
        };

        const run = (handler: () => Step<T>): void => {
            try {
                const step = handler();

                if (step.type === "done") {
                    release();
                    resolve(step.value);
                } else if (step.type === "continue") {
                    armTimeout();
                }
            } catch (error) {
                fail(error);
            }
        };

        const unsubscribe = session.subscribe((event) => {
            const failure = failureOf(event, { requiresAck, isAcknowledged });

            if (failure !== null) {
                fail(new ExchangeError(failure));
            } else if (event.type === "ack") {
                isAcknowledged = true;
                run(handlers.onAck);
            } else if (event.type === "frame") {
                run(() => handlers.onFrame(event.payload));
            } else if (event.type === "intermediate") {
                isAcknowledged = true;
                armTimeout();
                handlers.onIntermediate(event.payload);
            }
        });

        armTimeout();

        try {
            session.send(payload, {
                retransmitOnAckTimeout: isRepeatable,
                ...ack
            });
        } catch (error) {
            fail(error);
        }
    });
