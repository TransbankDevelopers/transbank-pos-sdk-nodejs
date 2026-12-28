import { describe, expect, it } from "@jest/globals";
import { Decoder } from "../../../../src/link/protocol/decoder";
import type { Decoded } from "../../../../src/link/protocol/decoder";
import type { ResponseLrc } from "../../../../src/link/protocol/frame";
import {
    ACK,
    ETX,
    NACK,
    STX,
    buildFrameWithInvalidLrc,
    buildIntegradoResponseFrame,
    buildResponseFrame
} from "../../../support/frames";

const MAX_PAYLOAD_LENGTH = 64 * 1024;

const decode = (
    chunks: Uint8Array[],
    responseLrc: ResponseLrc = "includesStx"
): Decoded[] => {
    const decoder = new Decoder(responseLrc);

    return chunks
        .flatMap((chunk) => [...chunk])
        .map((byte) => decoder.push(byte))
        .filter((decoded) => decoded !== null);
};

const frameOf = (
    payload: string,
    lrcIsValid = true,
    build = lrcIsValid ? buildResponseFrame : buildFrameWithInvalidLrc
): Decoded => ({
    type: "frame",
    payload: Uint8Array.from(Buffer.from(payload, "latin1")),
    raw: Uint8Array.from(build(payload)),
    lrcIsValid
});

describe("decoder control bytes", () => {
    it("reports ACK outside a frame", () => {
        const decoded = decode([Uint8Array.of(ACK)]);

        expect(decoded).toStrictEqual([{ type: "ack" }]);
    });

    it("reports NACK outside a frame", () => {
        const decoded = decode([Uint8Array.of(NACK)]);

        expect(decoded).toStrictEqual([{ type: "nack" }]);
    });

    it("keeps ACK and NACK inside a frame as payload", () => {
        const payload = String.fromCodePoint(0x31, ACK, NACK, 0x32);
        const decoded = decode([buildResponseFrame(payload)]);

        expect(decoded).toStrictEqual([frameOf(payload)]);
    });

    it("ignores noise before STX", () => {
        const decoded = decode([
            Buffer.from("xyz"),
            buildResponseFrame("0810")
        ]);

        expect(decoded).toStrictEqual([frameOf("0810")]);
    });
});

describe("decoder LRC", () => {
    it("flags an invalid LRC", () => {
        const decoded = decode([buildFrameWithInvalidLrc("0810|00")]);

        expect(decoded).toStrictEqual([frameOf("0810|00", false)]);
    });

    it("rejects an LRC without STX when the model includes it", () => {
        const decoded = decode([buildIntegradoResponseFrame("0810|00")]);

        expect(decoded).toStrictEqual([
            frameOf("0810|00", false, buildIntegradoResponseFrame)
        ]);
    });

    it("rejects an LRC with STX when the model excludes it", () => {
        const decoded = decode([buildResponseFrame("0810|00")], "excludesStx");

        expect(decoded).toStrictEqual([
            frameOf("0810|00", false, buildResponseFrame)
        ]);
    });
});

describe("decoder framing", () => {
    it("decodes consecutive frames of a single read", () => {
        const decoded = decode([
            Buffer.concat([
                Uint8Array.of(ACK),
                buildResponseFrame("0900|78"),
                buildResponseFrame("0210|00")
            ])
        ]);

        expect(decoded).toStrictEqual([
            { type: "ack" },
            frameOf("0900|78"),
            frameOf("0210|00")
        ]);
    });

    it("accepts a payload of the maximum length", () => {
        const payload = "A".repeat(MAX_PAYLOAD_LENGTH);
        const decoded = decode([buildResponseFrame(payload)]);

        expect(decoded).toStrictEqual([frameOf(payload)]);
    });

    it("discards a longer frame and decodes the next one", () => {
        const decoded = decode([
            buildResponseFrame("A".repeat(MAX_PAYLOAD_LENGTH + 1)),
            buildResponseFrame("0810")
        ]);

        expect(decoded).toStrictEqual([frameOf("0810")]);
    });
});

describe("decoder partial frames", () => {
    it("reports whether a frame is in progress", () => {
        const decoder = new Decoder("includesStx");

        const states = [...buildResponseFrame("0")].map((byte) => {
            decoder.push(byte);

            return decoder.isReceivingFrame();
        });

        expect(states).toStrictEqual([true, true, true, false]);
    });

    it("decodes the next frame after a reset", () => {
        const decoder = new Decoder("includesStx");

        [...buildResponseFrame("0810|00").subarray(0, 5)].forEach((byte) => {
            decoder.push(byte);
        });

        decoder.reset();

        const decoded = [...buildResponseFrame("0210")].map((byte) =>
            decoder.push(byte)
        );

        expect(decoded.at(-1)).toStrictEqual(frameOf("0210"));
    });

    it.each([ACK, NACK, STX])(
        "does not read the LRC 0x%s of a discarded frame as a control byte",
        (lrc) => {
            const oversized = Buffer.from(
                buildResponseFrame("A".repeat(MAX_PAYLOAD_LENGTH + 1))
            );
            oversized[oversized.length - 1] = lrc;

            const decoded = decode([oversized, buildResponseFrame("0810")]);

            expect(decoded).toStrictEqual([frameOf("0810")]);
        }
    );

    it("starts a new frame with an STX inside a discarded frame", () => {
        const decoded = decode([
            Uint8Array.of(STX),
            Buffer.alloc(MAX_PAYLOAD_LENGTH + 1, "A"),
            buildResponseFrame("0810")
        ]);

        expect(decoded).toStrictEqual([frameOf("0810")]);
    });

    it("ignores control bytes inside a discarded frame", () => {
        const decoded = decode([
            Uint8Array.of(STX),
            Buffer.alloc(MAX_PAYLOAD_LENGTH + 1, "A"),
            Uint8Array.of(ACK, NACK, ETX, 0x00),
            buildResponseFrame("0810")
        ]);

        expect(decoded).toStrictEqual([frameOf("0810")]);
    });
});
