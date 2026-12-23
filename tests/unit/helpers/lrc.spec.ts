import { describe, expect, it } from "@jest/globals";
import { buildCommandFrame } from "../../../src/helpers/lrc";

describe("buildCommandFrame", () => {
    it("wraps the payload between STX and ETX followed by the LRC", () => {
        const frame = [...buildCommandFrame("0100")];

        expect(frame).toStrictEqual([0x02, 0x30, 0x31, 0x30, 0x30, 0x03, 0x02]);
    });

    it("computes the LRC as the XOR of the payload and ETX", () => {
        const frame = buildCommandFrame("0200|1000|123456|0|0");
        const payload = frame.subarray(1, -2).toString("latin1");

        expect(frame[0]).toBe(0x02);
        expect(frame.at(-2)).toBe(0x03);
        expect(frame.at(-1)).toBe(0x07);
        expect(payload).toBe("0200|1000|123456|0|0");
    });

    it("keeps a trailing field separator as part of the payload", () => {
        const frame = [...buildCommandFrame("1200|142|")];

        expect(frame).toStrictEqual([
            0x02, 0x31, 0x32, 0x30, 0x30, 0x7c, 0x31, 0x34, 0x32, 0x7c, 0x03,
            0x37
        ]);
    });

    it("encodes each character as a single latin1 byte", () => {
        const frame = buildCommandFrame("0270|1000|ÑANDÚ 1|1|0|597029414303");

        expect(frame).toHaveLength(37);
        expect(frame[11]).toBe(0xd1);
        expect(frame[15]).toBe(0xda);
        expect(frame.at(-1)).toBe(0x2a);
    });

    it("frames an empty payload as STX, ETX and an LRC equal to ETX", () => {
        const frame = [...buildCommandFrame("")];

        expect(frame).toStrictEqual([0x02, 0x03, 0x03]);
    });

    it("returns a Buffer ready to be written to the port", () => {
        const frame = buildCommandFrame("0100");

        expect(Buffer.isBuffer(frame)).toBe(true);
    });
});
