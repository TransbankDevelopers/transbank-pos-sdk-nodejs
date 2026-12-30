import type { Clock } from "../../src/link/clock.js";
import type { LinkLogger } from "../../src/link/index.js";
import type {
    Transport,
    TransportHandlers
} from "../../src/link/transport/index.js";

type Timer = { callback: () => void; dueAt: number };

export class ManualClock implements Clock {
    private now = 0;

    private timers: Timer[] = [];

    schedule(callback: () => void, delayMs: number): () => void {
        const timer = { callback, dueAt: this.now + delayMs };
        this.timers.push(timer);

        return () => {
            this.timers = this.timers.filter((other) => other !== timer);
        };
    }

    advance(ms: number): void {
        this.now += ms;
        const due = this.timers.filter(({ dueAt }) => dueAt <= this.now);
        this.timers = this.timers.filter(({ dueAt }) => dueAt > this.now);

        due.forEach(({ callback }) => {
            callback();
        });
    }

    pendingTimers(): number {
        return this.timers.length;
    }
}

export class FakeTransport implements Transport {
    readonly writes: string[] = [];

    writeError: Error | null = null;

    onNextWrite: (() => void) | null = null;

    private failNext: Promise<never> | null = null;

    openError: Error | null = null;

    private handlers: TransportHandlers | null = null;

    open(handlers: TransportHandlers): Promise<void> {
        if (this.openError) {
            return Promise.reject(this.openError);
        }

        this.handlers = handlers;

        return Promise.resolve();
    }

    delayNextWriteFailure(): (error: Error) => void {
        let fail: (error: Error) => void = () => undefined;

        const failure = new Promise<Error>((resolve) => {
            fail = resolve;
        });

        this.failNext = failure.then((error) => {
            throw error;
        });

        return (error) => {
            fail(error);
        };
    }

    write(bytes: Uint8Array): Promise<void> {
        if (this.writeError) {
            return Promise.reject(this.writeError);
        }

        this.writes.push(Buffer.from(bytes).toString("hex"));
        const { onNextWrite } = this;
        this.onNextWrite = null;
        onNextWrite?.();
        const { failNext } = this;
        this.failNext = null;

        if (failNext) {
            return failNext;
        }

        return Promise.resolve();
    }

    close(): Promise<void> {
        this.disconnect(null);

        return Promise.resolve();
    }

    receive(bytes: Uint8Array): void {
        this.handlers?.onData(bytes);
    }

    disconnect(error: Error | null): void {
        this.handlers?.onClose(error);
    }

    takeWrites(): string[] {
        return this.writes.splice(0);
    }
}

export const createRecordingLogger = (): LinkLogger & {
    entries: string[];
} => {
    const entries: string[] = [];

    return {
        entries,
        debug: (message) => {
            entries.push(`debug ${message}`);
        },
        trace: (message) => {
            entries.push(`trace ${message}`);
        }
    };
};
