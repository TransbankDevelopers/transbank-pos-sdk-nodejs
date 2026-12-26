import { MAX_TIMEOUT_MS, systemClock } from "./link";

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
            this.waitForLastFrame();
        }, timeoutMs);
    }

    extend(): void {
        if (!this.policy.requiresAck) {
            this.start();
        }
    }

    cancel(): void {
        this.cancelTimer();
    }

    private waitForLastFrame(): void {
        const timeLeftMs = this.receivingTimeLeftMs();

        if (timeLeftMs === 0) {
            this.onExpire();

            return;
        }

        this.schedule(this.onExpire, timeLeftMs);
    }

    private schedule(callback: () => void, delayMs: number): void {
        this.cancelTimer();

        this.cancelTimer = systemClock.schedule(
            callback,
            Math.min(delayMs, MAX_TIMEOUT_MS)
        );
    }
}
