import { describe, expect, it } from "@jest/globals";
import { inspect } from "node:util";
import { MalformedResponseError, PosError } from "../../../src/errors.js";
import {
    parseIntermediate,
    parseTerminal
} from "../../../src/response/index.js";

const APPROVED = { value: 0, message: "Aprobado", isSuccess: true };

describe("load keys response", () => {
    it("reads every field", () => {
        const raw = "0810|00|597029414300|IM750164";

        expect(parseTerminal(raw)).toStrictEqual({
            functionCode: "0810",
            responseCode: APPROVED,
            commerceCode: "597029414300",
            terminalId: "IM750164",
            raw
        });
    });

    it("accepts a rejection without details", () => {
        expect(parseTerminal("0810|26")).toMatchObject({
            responseCode: { value: 26, isSuccess: false },
            commerceCode: null,
            terminalId: null
        });
    });

    it.each(["0810", "0810|", "0810|XX|597029414300", ""])(
        "rejects %p as malformed",
        (raw) => {
            expect(() => parseTerminal(raw)).toThrow(MalformedResponseError);
        }
    );

    it("keeps the payload out of the printed error", () => {
        const error = new MalformedResponseError("0810|XX|597029414300");

        expect(error).toBeInstanceOf(PosError);
        expect(error.name).toBe("MalformedResponseError");
        expect(error.raw).toBe("0810|XX|597029414300");
        expect(inspect(error)).not.toContain("597029414300");
        expect(JSON.stringify(error)).not.toContain("597029414300");
    });
});

describe("intermediate message", () => {
    it("reads the code and its message", () => {
        expect(parseIntermediate("0900|80")).toStrictEqual({
            functionCode: "0900",
            responseCode: {
                value: 80,
                message: "Esperando selección de cuotas",
                isSuccess: false
            },
            raw: "0900|80"
        });
    });

    it.each(["0900", "0900|", "0900|XX", ""])(
        "ignores the unreadable message %p",
        (raw) => {
            expect(parseIntermediate(raw)).toBeNull();
        }
    );
});
