import { systemClock } from "./clock";
import type { Clock } from "./clock";
import { Protocol, loggableCodeOf } from "./protocol";
import type {
    IgnoredMessage,
    Output,
    ProtocolConfig,
    ProtocolEvent,
    SendOptions as ProtocolSendOptions,
    TransmitPurpose
} from "./protocol";
import { NACK, encodeResponse } from "./protocol/frame";
import { assertTimeout } from "./timeout";
import { TransportWriteError } from "./transport";
import type { Transport } from "./transport";

export { systemClock } from "./clock";
export type { ResponseLrc, UnacknowledgedReason } from "./protocol";
export { assertAckRetries } from "./protocol/retries";
export { MAX_TIMEOUT_MS, assertTimeout } from "./timeout";

export type LinkConfig = ProtocolConfig & {
    ackTimeoutMs: number;
    frameTimeoutMs: number;
};

export type SendOptions = ProtocolSendOptions & {
    ackTimeoutMs?: number;
};

export type LinkLogger = {
    debug: (message: string) => void;
    trace: (message: string) => void;
};

export type SessionEvent =
    | ProtocolEvent
    | { type: "writeFailed"; error: Error }
    | { type: "disconnected"; error: Error | null; isWriteError: boolean };

export type SessionListener = (event: SessionEvent) => void;

export type SessionDependencies = {
    clock?: Clock;
    logger?: LinkLogger;
};

type CancelTimer = () => void;

const silentLogger: LinkLogger = {
    debug: () => undefined,
    trace: () => undefined
};

const toHex = (bytes: Uint8Array): string =>
    Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join(" ");

const toError = (error: unknown): Error =>
    error instanceof Error ? error : new Error(String(error));

const describeEvent = (event: ProtocolEvent): string => {
    switch (event.type) {
        case "ack":
            return "ACK received";
        case "unacknowledged":
            return `command not acknowledged: ${event.reason}`;
        case "frame":
            return `frame received: ${loggableCodeOf(event.payload)}, ${event.payload.length} bytes`;
        case "olderFrame":
            return `frame older than the command received: ${loggableCodeOf(event.payload)}, ${event.payload.length} bytes`;
        case "intermediate":
            return `intermediate message received: ${event.payload.length} bytes`;
    }
};

const describeIgnored = (message: IgnoredMessage): string =>
    message.type === "frame"
        ? `frame older than the command ignored: ${message.functionCode}, ${message.length} bytes`
        : `${message.type.toUpperCase()} older than the command ignored`;

export class Session {
    private readonly transport: Transport;

    private readonly config: LinkConfig;

    private readonly protocol: Protocol;

    private readonly clock: Clock;

    private readonly logger: LinkLogger;

    private readonly listeners = new Set<SessionListener>();

    private opened = false;

    private ackTimeoutMs: number;

    private currentCommand: symbol | null = null;

    private cancelAckTimer: CancelTimer | null = null;

    private cancelFrameTimer: CancelTimer | null = null;

    constructor(
        transport: Transport,
        config: LinkConfig,
        { clock = systemClock, logger = silentLogger }: SessionDependencies = {}
    ) {
        assertTimeout("ACK", config.ackTimeoutMs);
        assertTimeout("frame", config.frameTimeoutMs);
        this.transport = transport;
        this.config = config;
        this.ackTimeoutMs = config.ackTimeoutMs;
        this.protocol = new Protocol(config);
        this.clock = clock;
        this.logger = logger;
    }

    isOpen(): boolean {
        return this.opened;
    }

    subscribe(listener: SessionListener): () => void {
        this.listeners.add(listener);

        return () => {
            this.listeners.delete(listener);
        };
    }

    async open(): Promise<void> {
        await this.transport.open({
            onData: (bytes) => {
                this.receive(bytes);
            },
            onClose: (error) => {
                this.disconnect(error);
            }
        });

        this.opened = true;
        this.logger.debug("port opened");
    }

    send(payload: Uint8Array, options: SendOptions): void {
        if (!this.opened) {
            throw new Error("The session is not open.");
        }

        if (this.protocol.isAwaitingAck()) {
            throw new Error("Another command is waiting for its ACK.");
        }

        const ackTimeoutMs = options.ackTimeoutMs ?? this.config.ackTimeoutMs;
        assertTimeout("ACK", ackTimeoutMs);
        const outputs = this.protocol.send(payload, options);
        this.ackTimeoutMs = ackTimeoutMs;
        this.currentCommand = Symbol("command");
        this.apply(outputs);
    }

    receivingTimeLeftMs(): number {
        return this.protocol.isReceivingFrame()
            ? this.config.frameTimeoutMs
            : 0;
    }

    rawResponse(payload: Uint8Array): Uint8Array {
        return encodeResponse(this.config.responseLrc, payload);
    }

    finish(): void {
        this.currentCommand = null;
        this.protocol.finish();
        this.clearAckTimer();
    }

    close(): Promise<void> {
        return this.transport.close();
    }

    private receive(bytes: Uint8Array): void {
        if (!this.opened) {
            return;
        }

        this.logger.trace(`read ${toHex(bytes)}`);
        this.clearFrameTimer();
        this.apply(this.protocol.receive(bytes));
    }

    private apply(outputs: Iterable<Output>): void {
        for (const output of outputs) {
            this.run(output);

            if (!this.opened) {
                return;
            }
        }

        if (!this.protocol.isAwaitingAck()) {
            this.clearAckTimer();
        }
    }

    private run(output: Output): void {
        switch (output.type) {
            case "transmit":
                this.write(output.bytes, output.purpose);
                break;
            case "ignored":
                this.logger.debug(describeIgnored(output.message));
                break;
            case "armAckTimer":
                this.armAckTimer();
                break;
            case "armFrameTimer":
                this.armFrameTimer();
                break;
            case "event":
                this.logger.debug(describeEvent(output.event));
                this.publish(output.event);
                break;
        }
    }

    private write(bytes: Uint8Array, purpose: TransmitPurpose): void {
        this.logger.trace(`written ${toHex(bytes)}`);

        if (purpose === "answer" && bytes[0] === NACK) {
            this.logger.debug("invalid frame, NACK sent");
        }

        const command = purpose === "command" ? this.currentCommand : null;

        this.transport.write(bytes).catch((reason: unknown) => {
            const error = toError(reason);
            this.logger.debug(`${purpose} write failed: ${error.message}`);

            if (command !== null && command === this.currentCommand) {
                this.finish();
                this.publish({ type: "writeFailed", error });
            }
        });
    }

    private armAckTimer(): void {
        this.clearAckTimer();

        this.cancelAckTimer = this.clock.schedule(() => {
            this.logger.debug("no ACK in time");
            const outputs = this.protocol.ackTimedOut();

            if (outputs.some(({ type }) => type === "transmit")) {
                this.logger.debug("command retransmitted");
            }

            this.apply(outputs);
        }, this.ackTimeoutMs);
    }

    private armFrameTimer(): void {
        this.clearFrameTimer();

        this.cancelFrameTimer = this.clock.schedule(() => {
            this.logger.debug("incomplete frame discarded");
            this.protocol.frameTimedOut();
        }, this.config.frameTimeoutMs);
    }

    private clearAckTimer(): void {
        this.cancelAckTimer?.();
        this.cancelAckTimer = null;
    }

    private clearFrameTimer(): void {
        this.cancelFrameTimer?.();
        this.cancelFrameTimer = null;
    }

    private disconnect(error: Error | null): void {
        if (!this.opened) {
            return;
        }

        this.opened = false;
        this.finish();
        this.clearFrameTimer();
        this.protocol.frameTimedOut();
        this.logger.debug(
            error ? `port closed: ${error.message}` : "port closed"
        );
        this.publish({
            type: "disconnected",
            error,
            isWriteError: error instanceof TransportWriteError
        });
    }

    private publish(event: SessionEvent): void {
        const currentListeners = Array.from(this.listeners);

        for (const listener of currentListeners) {
            this.notify(listener, event);
        }
    }

    private notify(listener: SessionListener, event: SessionEvent): void {
        try {
            listener(event);
        } catch (error) {
            this.clock.schedule(() => {
                throw toError(error);
            }, 0);
        }
    }
}
