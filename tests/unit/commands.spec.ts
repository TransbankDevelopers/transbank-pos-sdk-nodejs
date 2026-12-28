import { describe, expect, it } from "@jest/globals";
import { messageOf } from "../../src/commands";

describe("repeatable commands", () => {
    it.each(["0080", "0100", "0250|", "0260|1|", "0700||", "0800"])(
        "repeats %s",
        (payload) => {
            expect(messageOf(payload).isRepeatable).toBe(true);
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
        expect(messageOf(payload).isRepeatable).toBe(false);
    });

    it("never repeats a detail that the POS prints", () => {
        expect(messageOf("0260|0|").isRepeatable).toBe(false);
    });

    it.each(["0260", "0260|", "0260|2|", "0260|01|"])(
        "only repeats a detail sent to the application, not %s",
        (payload) => {
            expect(messageOf(payload).isRepeatable).toBe(false);
        }
    );
});

describe("command responses", () => {
    it.each([
        ["0200|1000", "0210"],
        ["0250|", "0260"],
        ["9999", null]
    ])("knows the response of %s", (payload, responseCode) => {
        expect(messageOf(payload).responseCode).toBe(responseCode);
    });
});
