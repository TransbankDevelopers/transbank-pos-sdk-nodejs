import { describe, expect, it } from "@jest/globals";
import { answers, isRepeatable } from "../../src/commands";

describe("repeatable commands", () => {
    it.each(["0080", "0100", "0250|", "0260|1|", "0700||", "0800"])(
        "repeats %s",
        (payload) => {
            expect(isRepeatable(payload)).toBe(true);
        }
    );

    it.each([
        "0070",
        "0200|1000|1|0|0",
        "0270|1000|1|0|0|0",
        "0300",
        "0500||",
        "1200|1|",
        "9999"
    ])("never repeats %s", (payload) => {
        expect(isRepeatable(payload)).toBe(false);
    });

    it("never repeats a detail that the POS prints", () => {
        expect(isRepeatable("0260|0|")).toBe(false);
    });

    it.each(["0260", "0260|", "0260|2|", "0260|01|"])(
        "only repeats a detail sent to the application, not %s",
        (payload) => {
            expect(isRepeatable(payload)).toBe(false);
        }
    );
});

describe("command responses", () => {
    it("matches the response by its function code", () => {
        expect(answers("0200|1000", "0210|00")).toBe(true);
        expect(answers("0200|1000", "0810|00")).toBe(false);
    });

    it("accepts any response of an unknown command", () => {
        expect(answers("9999", "0810|00")).toBe(true);
    });
});
