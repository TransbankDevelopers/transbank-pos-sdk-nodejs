import { describe, expect, it } from "@jest/globals";
import fc from "fast-check";
import {
    encodeCommand,
    encodeResponse,
    responseLrcOf,
    xorOf
} from "../../../../src/link/protocol/frame";
import {
    buildCommandFrame,
    buildIntegradoResponseFrame,
    buildResponseFrame
} from "../../../support/frames";

const LOAD_KEYS = Buffer.from("0810|00");

const matchesReference = fc.property(
    fc.uint8Array({ maxLength: 512 }),
    (payload) => {
        const reference = buildCommandFrame(
            Buffer.from(payload).toString("latin1")
        );

        expect([...encodeCommand(payload)]).toStrictEqual([...reference]);
    }
);

describe("command frame", () => {
    it("matches the known poll bytes", () => {
        const frame = [...encodeCommand(Buffer.from("0100"))];

        expect(frame).toStrictEqual([0x02, 0x30, 0x31, 0x30, 0x30, 0x03, 0x02]);
    });

    it("matches the known initialization bytes", () => {
        const frame = [...encodeCommand(Buffer.from("0070"))];

        expect(frame).toStrictEqual([0x02, 0x30, 0x30, 0x37, 0x30, 0x03, 0x04]);
    });

    it("matches the reference frame for any payload", () => {
        expect(() => {
            fc.assert(matchesReference);
        }).not.toThrow();
    });
});

describe("large command frame", () => {
    it("encodes a payload of one megabyte", () => {
        const payload = new Uint8Array(1024 * 1024).fill(0x41);
        const frame = encodeCommand(payload);

        expect(frame).toHaveLength(payload.length + 3);
        expect([...frame.subarray(-3)]).toStrictEqual([0x41, 0x03, 0x03]);
    });
});

describe("response frame", () => {
    it("matches the reference frame of each model", () => {
        const withStx = encodeResponse("includesStx", LOAD_KEYS);
        const withoutStx = encodeResponse("excludesStx", LOAD_KEYS);

        expect([...withStx]).toStrictEqual([...buildResponseFrame("0810|00")]);
        expect([...withoutStx]).toStrictEqual([
            ...buildIntegradoResponseFrame("0810|00")
        ]);
    });
});

describe("LRC", () => {
    it("is zero without bytes", () => {
        expect(xorOf([])).toBe(0);
    });

    it("differs between models only by STX", () => {
        const withStx = responseLrcOf("includesStx", LOAD_KEYS);
        const withoutStx = responseLrcOf("excludesStx", LOAD_KEYS);

        expect(withoutStx).toBe(xorOf(LOAD_KEYS) ^ 0x03);
        expect(withStx).toBe(withoutStx ^ 0x02);
    });
});
