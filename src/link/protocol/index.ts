import { Decoder } from "./decoder";
import type { Decoded } from "./decoder";
import { ACK, NACK, STX, encodeCommand } from "./frame";
import type { ResponseLrc } from "./frame";
import { assertAckRetries } from "./retries";

export type { ResponseLrc } from "./frame";

const INTERMEDIATE_CODE = "0900";
const FUNCTION_CODE_LENGTH = 4;
const FIELD_SEPARATOR = 0x7c;

export type ProtocolConfig = {
    ackRetries: number;
    responseLrc: ResponseLrc;
};

export type SendOptions = {
    retransmitOnAckTimeout: boolean;
    ackRetries?: number;
};

export type UnacknowledgedReason = "nack" | "ackTimeout";

export type ProtocolEvent =
    | { type: "ack" }
    | { type: "unacknowledged"; reason: UnacknowledgedReason }
    | { type: "frame"; payload: Uint8Array; raw: Uint8Array }
    | { type: "olderFrame"; payload: Uint8Array; raw: Uint8Array }
    | { type: "intermediate"; payload: Uint8Array; raw: Uint8Array };

export type TransmitPurpose = "command" | "answer";

export type IgnoredMessage =
    | { type: "ack" }
    | { type: "nack" }
    | { type: "frame"; functionCode: string; length: number };

export type Output =
    | { type: "transmit"; purpose: TransmitPurpose; bytes: Uint8Array }
    | { type: "ignored"; message: IgnoredMessage }
    | { type: "armAckTimer" }
    | { type: "armFrameTimer" }
    | { type: "event"; event: ProtocolEvent };

type PendingCommand = {
    frame: Uint8Array;
    retriesLeft: number;
    retransmitOnAckTimeout: boolean;
};

type DecodedFrame = Extract<Decoded, { type: "frame" }>;

const transmitCommand = (frame: Uint8Array): Output => ({
    type: "transmit",
    purpose: "command",
    bytes: frame.slice()
});

const answer = (control: number): Output => ({
    type: "transmit",
    purpose: "answer",
    bytes: Uint8Array.of(control)
});

const publish = (event: ProtocolEvent): Output => ({ type: "event", event });

const functionCodeOf = (payload: Uint8Array): string => {
    const separator = payload.indexOf(FIELD_SEPARATOR);
    const code = separator === -1 ? payload : payload.subarray(0, separator);

    return Array.from(code, (byte) => String.fromCodePoint(byte))
        .join("")
        .trim();
};

export const loggableCodeOf = (payload: Uint8Array): string =>
    functionCodeOf(payload.subarray(0, FUNCTION_CODE_LENGTH));

export class Protocol {
    private readonly decoder: Decoder;

    private readonly ackRetries: number;

    private pending: PendingCommand | null = null;

    private hasFrameFromBeforeCommand = false;

    constructor({ ackRetries, responseLrc }: ProtocolConfig) {
        assertAckRetries(ackRetries);
        this.decoder = new Decoder(responseLrc);
        this.ackRetries = ackRetries;
    }

    isAwaitingAck(): boolean {
        return this.pending !== null;
    }

    isReceivingFrame(): boolean {
        return this.decoder.isReceivingFrame();
    }

    send(
        payload: Uint8Array,
        { retransmitOnAckTimeout, ackRetries = this.ackRetries }: SendOptions
    ): Output[] {
        assertAckRetries(ackRetries);
        const frame = encodeCommand(payload);
        this.pending = {
            frame,
            retriesLeft: ackRetries,
            retransmitOnAckTimeout
        };
        this.hasFrameFromBeforeCommand = this.decoder.isReceivingFrame();

        return [transmitCommand(frame), { type: "armAckTimer" }];
    }

    finish(): void {
        this.pending = null;
    }

    ackTimedOut(): Output[] {
        if (this.pending === null) {
            return [];
        }

        if (this.decoder.isReceivingFrame()) {
            if (!this.hasFrameFromBeforeCommand) {
                return [{ type: "armAckTimer" }];
            }

            this.frameTimedOut();
        }

        const { retransmitOnAckTimeout, retriesLeft } = this.pending;

        if (retransmitOnAckTimeout && retriesLeft > 0) {
            return this.retransmit(this.pending);
        }

        if (!retransmitOnAckTimeout) {
            this.pending = null;
        }

        return [publish({ type: "unacknowledged", reason: "ackTimeout" })];
    }

    frameTimedOut(): void {
        this.decoder.reset();
        this.hasFrameFromBeforeCommand = false;
    }

    *receive(bytes: Uint8Array): Generator<Output, void, undefined> {
        const commandAtStart = this.pending;
        let isRejected = false;

        const precedesCommand = (): boolean =>
            this.pending !== null && this.pending !== commandAtStart;

        for (const byte of bytes) {
            const startedBeforeCommand = this.hasFrameFromBeforeCommand;
            const decoded = this.decoder.push(byte);

            if (byte === STX || !this.decoder.isReceivingFrame()) {
                this.hasFrameFromBeforeCommand =
                    this.decoder.isReceivingFrame() && precedesCommand();
            }

            if (decoded === null) {
                continue;
            }

            if (startedBeforeCommand || precedesCommand()) {
                yield* this.answerOlder(decoded);
            } else if (decoded.type === "nack") {
                isRejected = true;
            } else {
                yield* this.handle(decoded);
            }
        }

        if (isRejected && !precedesCommand()) {
            yield* this.answerRejection();
        }

        if (this.decoder.isReceivingFrame()) {
            yield { type: "armFrameTimer" };
        }
    }

    private handle(decoded: Exclude<Decoded, { type: "nack" }>): Output[] {
        switch (decoded.type) {
            case "ack":
                this.pending = null;

                return [publish({ type: "ack" })];
            case "frame":
                return this.handleFrame(decoded);
        }
    }

    private answerOlder(decoded: Decoded): Output[] {
        if (decoded.type !== "frame") {
            return [{ type: "ignored", message: decoded }];
        }

        const functionCode = functionCodeOf(decoded.payload);
        const ignored: Output = {
            type: "ignored",
            message: {
                type: "frame",
                functionCode: loggableCodeOf(decoded.payload),
                length: decoded.payload.length
            }
        };

        if (functionCode === INTERMEDIATE_CODE) {
            return [ignored];
        }

        return [
            answer(ACK),
            decoded.lrcIsValid
                ? publish({
                      type: "olderFrame",
                      payload: decoded.payload,
                      raw: decoded.raw
                  })
                : ignored
        ];
    }

    private handleFrame({ payload, raw, lrcIsValid }: DecodedFrame): Output[] {
        if (functionCodeOf(payload) === INTERMEDIATE_CODE) {
            this.pending = null;

            return [publish({ type: "intermediate", payload, raw })];
        }

        if (!lrcIsValid) {
            return [answer(NACK)];
        }

        return [answer(ACK), publish({ type: "frame", payload, raw })];
    }

    private answerRejection(): Output[] {
        if (this.pending === null) {
            return [];
        }

        if (this.pending.retriesLeft > 0) {
            return this.retransmit(this.pending);
        }

        this.pending = null;

        return [publish({ type: "unacknowledged", reason: "nack" })];
    }

    private retransmit(command: PendingCommand): Output[] {
        command.retriesLeft -= 1;

        return [transmitCommand(command.frame), { type: "armAckTimer" }];
    }
}
