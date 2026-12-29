import { Deadline } from "./deadline";
import type { DeadlinePolicy } from "./deadline";
import type { Session, SessionEvent, UnacknowledgedReason } from "./link";

export type Step<T> =
    | { type: "ignore" }
    | { type: "continue" }
    | { type: "settle"; value: T; afterMs: number }
    | { type: "done"; value: T };

export type ReceivedFrame = { payload: Uint8Array; raw: Uint8Array };

export type ExchangeHandlers<T> = {
    onAck: () => Step<T>;
    onFrame: (frame: ReceivedFrame) => Step<T>;
    onIntermediate: (frame: ReceivedFrame) => void;
};

export type ExchangePolicy = DeadlinePolicy;

export type ExchangeOptions = ExchangePolicy & {
    payload: Uint8Array;
    isRepeatable: boolean;
};

export type ExchangeFailure =
    | { reason: UnacknowledgedReason }
    | { reason: "timeout"; isAcknowledged: boolean }
    | {
          reason: "writeFailed" | "disconnected";
          isAcknowledged: boolean;
          error: Error | null;
      };

export class ExchangeError extends Error {
    readonly failure: ExchangeFailure;

    constructor(failure: ExchangeFailure) {
        super(`The exchange failed: ${failure.reason}.`);
        this.failure = failure;
    }
}

type ExchangeState = { requiresAck: boolean; isAcknowledged: boolean };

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
            return {
                reason: "writeFailed",
                isAcknowledged,
                error: event.error
            };
        case "disconnected":
            return {
                reason:
                    event.isWriteError && !isAcknowledged
                        ? "writeFailed"
                        : "disconnected",
                isAcknowledged,
                error: event.error
            };
        case "ack":
        case "frame":
        case "olderFrame":
        case "intermediate":
            return null;
    }
};

const timeoutFailure = ({
    requiresAck,
    isAcknowledged
}: ExchangeState): ExchangeFailure =>
    requiresAck
        ? { reason: "ackTimeout" }
        : { reason: "timeout", isAcknowledged };

export const exchange = <T>(
    session: Session,
    options: ExchangeOptions,
    handlers: ExchangeHandlers<T>
): Promise<T> =>
    new Promise((resolve, reject) => {
        const { requiresAck } = options;
        let isAcknowledged = false;

        const release = (): void => {
            deadline.cancel();
            unsubscribe();
            session.finish();
        };

        const fail = (error: unknown): void => {
            release();
            reject(error);
        };

        const deadline = new Deadline(
            options,
            () => session.receivingTimeLeftMs(),
            () => {
                const state = { requiresAck, isAcknowledged };
                fail(new ExchangeError(timeoutFailure(state)));
            }
        );

        const finish = (value: T): void => {
            release();
            resolve(value);
        };

        const run = (handler: () => Step<T>): void => {
            try {
                const step = handler();

                if (step.type === "done") {
                    finish(step.value);
                } else if (step.type === "settle") {
                    deadline.settle(step.afterMs, () => {
                        finish(step.value);
                    });
                } else if (step.type === "continue") {
                    deadline.extend();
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
                run(() => handlers.onFrame(event));
            } else if (event.type === "intermediate") {
                isAcknowledged = true;
                deadline.extend();
                handlers.onIntermediate(event);
            }
        });

        try {
            session.send(options.payload, {
                retransmitOnAckTimeout: options.isRepeatable,
                ackTimeoutMs: options.ackTimeoutMs,
                ackRetries: options.ackRetries
            });

            deadline.start();
        } catch (error) {
            fail(error);
        }
    });
