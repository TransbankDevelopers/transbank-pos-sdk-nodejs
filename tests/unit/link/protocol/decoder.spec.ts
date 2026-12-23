import { describe, expect, it } from "@jest/globals";
import fc from "fast-check";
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

const frameOf = (payload: string, lrcIsValid = true): Decoded => ({
    type: "frame",
    payload: Uint8Array.from(Buffer.from(payload, "latin1")),
    lrcIsValid
});

const payloads = fc
    .uint8Array({ maxLength: 512 })
    .map((bytes) =>
        Buffer.from(bytes.filter((byte) => byte !== ETX)).toString("latin1")
    );

const decodesSplitAnywhere = (
    build: (payload: string) => Buffer,
    responseLrc: ResponseLrc
) =>
    fc.property(payloads, fc.nat(), (payload, seed) => {
        const frame = build(payload);
        const split = seed % (frame.length + 1);
        const decoded = decode(
            [frame.subarray(0, split), frame.subarray(split)],
            responseLrc
        );

        expect(decoded).toStrictEqual([frameOf(payload)]);
    });

const autoservicioFrames = decodesSplitAnywhere(
    buildResponseFrame,
    "includesStx"
);
const integradoFrames = decodesSplitAnywhere(
    buildIntegradoResponseFrame,
    "excludesStx"
);

const recoversAfterNoise = fc.property(
    fc.uint8Array({ maxLength: 2048 }),
    (noise) => {
        const afterNoise = decode([
            noise,
            Uint8Array.of(ETX, 0x00),
            buildResponseFrame("0810|00")
        ]);

        expect(afterNoise.at(-1)).toStrictEqual(frameOf("0810|00"));
    }
);

describe("decoder control bytes", () => {
    it("reports ACK outside a frame", () => {
        const decoded = decode([Uint8Array.of(ACK)]);

        expect(decoded).toStrictEqual([{ type: "ack" }]);
    });

    it("reports NACK outside a frame", () => {
        const decoded = decode([Uint8Array.of(NACK)]);

        expect(decoded).toStrictEqual([{ type: "nack" }]);
    });

    it("keeps ACK and STX inside a frame as payload", () => {
        const payload = String.fromCodePoint(0x31, ACK, STX, 0x32);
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

        expect(decoded).toStrictEqual([frameOf("0810|00", false)]);
    });

    it("rejects an LRC with STX when the model excludes it", () => {
        const decoded = decode([buildResponseFrame("0810|00")], "excludesStx");

        expect(decoded).toStrictEqual([frameOf("0810|00", false)]);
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

    it("decodes any Autoservicio frame split anywhere", () => {
        expect(() => {
            fc.assert(autoservicioFrames);
        }).not.toThrow();
    });

    it("decodes any Integrado frame split anywhere", () => {
        expect(() => {
            fc.assert(integradoFrames);
        }).not.toThrow();
    });

    it("recovers after any noise", () => {
        expect(() => {
            fc.assert(recoversAfterNoise);
        }).not.toThrow();
    });
});
