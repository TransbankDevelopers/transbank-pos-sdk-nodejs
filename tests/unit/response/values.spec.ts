import { describe, expect, it } from "@jest/globals";
import { Fields } from "../../../src/response/fields";
import { installmentsOf } from "../../../src/response/installments";
import { responseCodeOf } from "../../../src/response/responseCode";
import { voucherOf } from "../../../src/response/voucher";

describe("response code", () => {
    it("0 is a success", () => {
        expect(responseCodeOf(0)).toStrictEqual({
            value: 0,
            message: "Aprobado",
            isSuccess: true
        });
    });

    it("90 is a success only when the command expects it", () => {
        expect(responseCodeOf(90).isSuccess).toBe(false);
        expect(responseCodeOf(90, 90).isSuccess).toBe(true);
        expect(responseCodeOf(0, 90).isSuccess).toBe(false);
    });

    it.each([1, 11, 26, 54, 91, 99, 255])("%p is not a success", (value) => {
        expect(responseCodeOf(value).isSuccess).toBe(false);
    });

    it("has no message for an unknown code", () => {
        expect(responseCodeOf(23).message).toBeNull();
    });
});

describe("response voucher", () => {
    it.each([null, "", "   "])("is missing for %p", (value) => {
        expect(voucherOf(value)).toBeNull();
    });

    it("splits the text in lines of 40 characters", () => {
        const first = "Ñ".repeat(40);
        const second = `  B${" ".repeat(37)}`;

        expect(voucherOf(first + second)).toStrictEqual({
            raw: first + second,
            lines: [first, second]
        });
    });

    it.each(["CORTO", "A".repeat(41)])(
        "keeps the text without lines for a length of %#",
        (raw) => {
            expect(voucherOf(raw)).toStrictEqual({ raw, lines: null });
        }
    );
});

describe("response installments", () => {
    it("reads four consecutive fields", () => {
        const fields = new Fields("0210|03|03|3334|CUOTAS SIN INTERES");

        expect(installmentsOf(fields, 1)).toStrictEqual({
            kind: 3,
            count: 3,
            amount: 3334,
            description: "CUOTAS SIN INTERES"
        });
    });

    it("accepts a missing description", () => {
        const fields = new Fields("0210|03|03|3334");

        expect(installmentsOf(fields, 1)?.description).toBeNull();
    });

    it.each(["0210|03||3334", "0210||3|3334", "0210|3|3|", "0210"])(
        "is missing in %p",
        (payload) => {
            const fields = new Fields(payload);

            expect(installmentsOf(fields, 1)).toBeNull();
        }
    );
});
