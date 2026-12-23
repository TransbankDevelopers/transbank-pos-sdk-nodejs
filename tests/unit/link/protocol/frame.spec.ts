import { describe, expect, it } from "@jest/globals";
import fc from "fast-check";
import {
    encodeCommand,
    responseLrcOf,
    xorOf
} from "../../../../src/link/protocol/frame";
import { buildCommandFrame } from "../../../support/frames";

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
