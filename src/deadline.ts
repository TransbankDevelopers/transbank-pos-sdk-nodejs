import { MAX_TIMEOUT_MS, systemClock } from "./link/index.js";

export type DeadlinePolicy = {
    timeoutMs: number;
    ackTimeoutMs: number;
    ackRetries: number;
    requiresAck: boolean;
};

export class Deadline {
    private readonly policy: DeadlinePolicy;

    private readonly receivingTimeLeftMs: () => number;

    private readonly onExpire: () => void;

    private isSettling = false;

    private cancelTimer: () => void = () => undefined;

    constructor(
        policy: DeadlinePolicy,
        receivingTimeLeftMs: () => number,
        onExpire: () => void
    ) {
        this.policy = policy;
        this.receivingTimeLeftMs = receivingTimeLeftMs;
        this.onExpire = onExpire;
    }

    start(): void {
        const { requiresAck, ackTimeoutMs, ackRetries, timeoutMs } =
            this.policy;

        if (requiresAck) {
            this.schedule(this.onExpire, ackTimeoutMs * (ackRetries + 1));

            return;
        }

        this.schedule(() => {
            this.waitForLastFrame(this.onExpire);
        }, timeoutMs);
    }

    extend(): void {
        if (!this.policy.requiresAck && !this.isSettling) {
            this.start();
        }
    }

    settle(delayMs: number, onSettled: () => void): void {
        this.isSettling = true;

        this.schedule(() => {
            this.waitForLastFrame(onSettled);
        }, delayMs);
    }

    cancel(): void {
        this.cancelTimer();
    }

    private waitForLastFrame(onFinished: () => void): void {
        const timeLeftMs = this.receivingTimeLeftMs();

        if (timeLeftMs === 0) {
            onFinished();

            return;
        }

        this.schedule(onFinished, timeLeftMs);
    }

    private schedule(callback: () => void, delayMs: number): void {
        this.cancelTimer();

        this.cancelTimer = systemClock.schedule(
            callback,
            Math.min(delayMs, MAX_TIMEOUT_MS)
        );
    }
}
