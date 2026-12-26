import { MAX_TIMEOUT_MS, systemClock } from "./link";

export type DeadlinePolicy = {
    timeoutMs: number;
};

export class Deadline {
    private readonly policy: DeadlinePolicy;

    private readonly onExpire: () => void;

    private cancelTimer: () => void = () => undefined;

    constructor(policy: DeadlinePolicy, onExpire: () => void) {
        this.policy = policy;
        this.onExpire = onExpire;
    }

    start(): void {
        this.schedule(this.onExpire, this.policy.timeoutMs);
    }

    extend(): void {
        this.start();
    }

    cancel(): void {
        this.cancelTimer();
    }

    private schedule(callback: () => void, delayMs: number): void {
        this.cancelTimer();

        this.cancelTimer = systemClock.schedule(
            callback,
            Math.min(delayMs, MAX_TIMEOUT_MS)
        );
    }
}
