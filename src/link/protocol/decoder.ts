import { ACK, ETX, NACK, STX, responseLrcOf } from "./frame";
import type { ResponseLrc } from "./frame";

const MAX_PAYLOAD_LENGTH = 64 * 1024;

export type Decoded =
    | { type: "ack" }
    | { type: "nack" }
    | { type: "frame"; payload: Uint8Array; lrcIsValid: boolean };

type State = "idle" | "payload" | "lrc";

export class Decoder {
    private readonly responseLrc: ResponseLrc;

    private state: State = "idle";

    private payload: number[] = [];

    constructor(responseLrc: ResponseLrc) {
        this.responseLrc = responseLrc;
    }

    push(byte: number): Decoded | null {
        switch (this.state) {
            case "idle":
                return this.pushOutsideFrame(byte);
            case "payload":
                this.pushPayload(byte);

                return null;
            case "lrc":
                return this.completeFrame(byte);
        }
    }

    private pushOutsideFrame(byte: number): Decoded | null {
        if (byte === STX) {
            this.payload = [];
            this.state = "payload";

            return null;
        }

        if (byte === ACK) {
            return { type: "ack" };
        }

        return byte === NACK ? { type: "nack" } : null;
    }

    private pushPayload(byte: number): void {
        if (byte === ETX) {
            this.state = "lrc";

            return;
        }

        if (this.payload.length < MAX_PAYLOAD_LENGTH) {
            this.payload.push(byte);

            return;
        }

        this.payload = [];
        this.state = "idle";
    }

    private completeFrame(lrc: number): Decoded {
        const payload = Uint8Array.from(this.payload);
        this.payload = [];
        this.state = "idle";

        return {
            type: "frame",
            payload,
            lrcIsValid: lrc === responseLrcOf(this.responseLrc, payload)
        };
    }
}
