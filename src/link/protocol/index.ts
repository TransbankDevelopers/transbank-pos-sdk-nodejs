import { Decoder } from "./decoder";
import type { Decoded } from "./decoder";
import { ACK, NACK, STX, encodeCommand } from "./frame";
import type { ResponseLrc } from "./frame";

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
    | { type: "frame"; payload: Uint8Array }
    | { type: "olderFrame"; payload: Uint8Array }
    | { type: "intermediate"; payload: Uint8Array };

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

const isCorrupt = (decoded: Decoded): boolean =>
    decoded.type === "frame" && !decoded.lrcIsValid;

const assertAckRetries = (ackRetries: number): void => {
    if (!Number.isInteger(ackRetries) || ackRetries < 0) {
        throw new RangeError("ackRetries must be a non-negative integer.");
    }
};

export class Protocol {
    private readonly decoder: Decoder;

    private readonly ackRetries: number;

    private pending: PendingCommand | null = null;

    private hasFrameFromBeforeCommand = false;

    private hasResponseInsideFrame = false;

    constructor({ ackRetries, responseLrc }: ProtocolConfig) {
        assertAckRetries(ackRetries);
        this.decoder = new Decoder(responseLrc);
        this.ackRetries = ackRetries;
    }

    isAwaitingAck(): boolean {
        return this.pending !== null;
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
        this.hasResponseInsideFrame = false;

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
            if (
                !this.hasFrameFromBeforeCommand ||
                this.hasResponseInsideFrame
            ) {
                return [{ type: "armAckTimer" }];
            }

            this.frameTimedOut();
        }

        if (!this.pending.retransmitOnAckTimeout) {
            return this.giveUp("ackTimeout");
        }

        return this.retransmit("ackTimeout");
    }

    frameTimedOut(): void {
        this.decoder.reset();
        this.forgetOlderFrame();
    }

    *receive(bytes: Uint8Array): Generator<Output, void, undefined> {
        const commandAtStart = this.pending;

        const precedesCommand = (): boolean =>
            this.pending !== null && this.pending !== commandAtStart;

        for (const byte of bytes) {
            const decoded = this.decoder.push(byte);
            const startedBeforeCommand = this.hasFrameFromBeforeCommand;
            const holdsResponse = this.hasResponseInsideFrame;

            if (!this.decoder.isReceivingFrame()) {
                this.forgetOlderFrame();
            } else if (startedBeforeCommand && byte === STX) {
                this.hasResponseInsideFrame ||= !precedesCommand();
            }

            if (decoded !== null) {
                const isOlder =
                    precedesCommand() ||
                    (startedBeforeCommand &&
                        !(holdsResponse && isCorrupt(decoded)));

                yield* isOlder
                    ? this.answerOlder(decoded)
                    : this.handle(decoded);
            }
        }

        if (this.decoder.isReceivingFrame()) {
            this.hasFrameFromBeforeCommand ||= precedesCommand();
            yield { type: "armFrameTimer" };
        }
    }

    private forgetOlderFrame(): void {
        this.hasFrameFromBeforeCommand = false;
        this.hasResponseInsideFrame = false;
    }

    private handle(decoded: Decoded): Output[] {
        switch (decoded.type) {
            case "ack":
                this.pending = null;

                return [publish({ type: "ack" })];
            case "nack":
                return this.retransmit("nack");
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
                ? publish({ type: "olderFrame", payload: decoded.payload })
                : ignored
        ];
    }

    private handleFrame({ payload, lrcIsValid }: DecodedFrame): Output[] {
        if (functionCodeOf(payload) === INTERMEDIATE_CODE) {
            this.pending = null;

            return [publish({ type: "intermediate", payload })];
        }

        if (!lrcIsValid) {
            return [answer(NACK)];
        }

        return [answer(ACK), publish({ type: "frame", payload })];
    }

    private retransmit(reason: UnacknowledgedReason): Output[] {
        if (this.pending === null) {
            return [];
        }

        if (this.pending.retriesLeft === 0) {
            return this.giveUp(reason);
        }

        this.pending.retriesLeft -= 1;

        return [transmitCommand(this.pending.frame), { type: "armAckTimer" }];
    }

    private giveUp(reason: UnacknowledgedReason): Output[] {
        this.pending = null;

        return [publish({ type: "unacknowledged", reason })];
    }
}
