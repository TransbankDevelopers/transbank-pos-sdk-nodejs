import { describe, expect, it } from "@jest/globals";
import { hasVoucherWidth } from "../support/assertions.js";
import { setupAutoservicio } from "../support/autoservicio.js";
import { track } from "../support/track.js";
import {
    lastSaleCreditVoucher,
    saleCreditVoucher,
    saleRealPosCreditResponse,
    saleRealPosDebitResponse
} from "../support/fixtures.js";
import { callUntyped } from "../support/untyped.js";

const APPROVED = { value: 0, message: "Aprobado", isSuccess: true };
const INSTALLMENTS = {
    installmentsType: 3,
    installmentsCount: 3,
    installmentAmount: 3334,
    installmentsTypeDescription: "CUOTAS SIN INTERES"
};

const NO_INSTALLMENTS = {
    installmentsType: null,
    installmentsCount: null,
    installmentAmount: null,
    installmentsTypeDescription: null
};
const SALE = { amount: 1000, ticket: "123456" };
const COMMAND = "0200|1000|123456|0|0";
const DEBIT =
    "0210|00|597029414300|IM750164|123456|700527|1000|0331|56|DB|00-00-00|331|P |18032026|123307";
const CREDIT =
    "0210|00|597029414300|IM750164|123456|776549|10000|6590|58|CR|||VI|18032026|123506||03|03|3334|CUOTAS SIN INTERES";
const LONGEST_TICKET = "A".repeat(20);

const { connect, run, expectNotRepeated, expectRepeated, expectInvalid } =
    setupAutoservicio();

describe("PosAutoservicio sale command", () => {
    it.each([
        [{}, COMMAND],
        [{ sendVoucher: true }, "0200|1000|123456|1|0"],
        [{ sendStatus: true }, "0200|1000|123456|0|1"],
        [{ ticket: LONGEST_TICKET }, `0200|1000|${LONGEST_TICKET}|0|0`],
        [{ ticket: "ÑANDÚ 1" }, "0200|1000|ÑANDÚ 1|0|0"],
        [{ ticket: "" }, "0200|1000||0|0"]
    ])("sends the request %p", async (changes, command) => {
        const request = { ...SALE, ...changes };

        const response = await run((pos) => pos.sale(request), command, DEBIT);

        expect(response.responseCode).toStrictEqual(APPROVED);
    });

    it.each([
        ["amount", { ...SALE, amount: 49 }],
        ["ticket", { ...SALE, ticket: `${LONGEST_TICKET}A` }],
        ["ticket", { ...SALE, ticket: "A\u0003" }],
        ["sendVoucher", { ...SALE, sendVoucher: null }],
        ["commerceProviderCode", { ...SALE, commerceProviderCode: "1" }]
    ])("rejects an invalid %s before writing", async (field, request) => {
        const result = expectInvalid(
            (pos) => Promise.resolve(callUntyped(pos, "sale", request)),
            field
        );

        await expect(result).resolves.toBeUndefined();
    });

    it("sends the values that it validated", async () => {
        let reads = 0;

        const request = {
            ticket: "123456",
            get amount() {
                reads += 1;

                return 1000 * reads;
            }
        };

        const response = await run((pos) => pos.sale(request), COMMAND, DEBIT);

        expect(response.raw).toBe(DEBIT);
        expect(reads).toBe(1);
    });

    it("is never repeated without ACK", async () => {
        const result = expectNotRepeated((pos) => pos.sale(SALE), COMMAND);

        await expect(result).resolves.toBeUndefined();
    });
});

describe("PosAutoservicio sale response", () => {
    it("reads every field", async () => {
        const response = await run((pos) => pos.sale(SALE), COMMAND, DEBIT);

        expect(response).toStrictEqual({
            functionCode: "0210",
            responseCode: APPROVED,
            commerceCode: "597029414300",
            terminalId: "IM750164",
            ticket: "123456",
            authorizationCode: "700527",
            amount: 1000,
            last4Digits: "0331",
            operationNumber: 56,
            cardType: "DB",
            accountingDate: { raw: "00-00-00", iso: null },
            accountNumber: "331",
            cardBrand: "P",
            realDate: { raw: "18032026123307", iso: "2026-03-18T12:33:07" },
            voucher: null,
            ...NO_INSTALLMENTS,
            raw: DEBIT
        });
    });

    it("reads the installments without a voucher", async () => {
        const response = await run((pos) => pos.sale(SALE), COMMAND, CREDIT);

        expect(response).toMatchObject({
            voucher: null,
            ...INSTALLMENTS
        });
    });

    it("reads an installments type other than their count", async () => {
        const raw = CREDIT.replace("|03|03|3334|", "|01|03|5000|");
        const response = await run((pos) => pos.sale(SALE), COMMAND, raw);

        expect(response).toMatchObject({
            installmentsType: 1,
            installmentsCount: 3,
            installmentAmount: 5000
        });
    });

    it("reads the installments after the voucher", async () => {
        const raw = CREDIT.replace("||03|", `|${saleCreditVoucher}|03|`);

        const response = await run((pos) => pos.sale(SALE), COMMAND, raw);

        expect(response.voucher?.raw).toBe(saleCreditVoucher);
        expect(response.voucher?.lines?.every(hasVoucherWidth)).toBe(true);
        expect(response).toMatchObject(INSTALLMENTS);
    });

    it.each([
        ["debit", saleRealPosDebitResponse, 22, 92, NO_INSTALLMENTS],
        ["credit", saleRealPosCreditResponse, 26, 91, INSTALLMENTS]
    ])(
        "reads the real %s response",
        async (_name, raw, lines, operationNumber, installments) => {
            const response = await run((pos) => pos.sale(SALE), COMMAND, raw);

            expect(response).toMatchObject({
                operationNumber,
                ...installments
            });
            expect(response.voucher?.lines).toHaveLength(lines);
        }
    );

    it("returns the cancellation on the POS", async () => {
        const response = await run(
            (pos) => pos.sale(SALE),
            COMMAND,
            "0210|07|597029414300|IM750164"
        );

        expect(response).toMatchObject({
            responseCode: { value: 7, isSuccess: false },
            authorizationCode: null,
            voucher: null,
            ...NO_INSTALLMENTS
        });
    });
});

describe("PosAutoservicio sale messages", () => {
    it("publishes the messages in order before the response", async () => {
        const { pos, sim } = await connect();
        const codes: number[] = [];

        pos.on("intermediate", ({ responseCode }) => {
            codes.push(responseCode.value);
        });

        const sale = track(pos.sale({ ...SALE, sendStatus: true }));
        await sim.expectCommand("0200|1000|123456|0|1");
        await sim.sendAck();

        for (const code of [78, 80, 82]) {
            await sim.sendResponse(`0900|${code}`);
        }

        await sim.sendResponse(DEBIT);
        await sim.expectAck();

        await expect(sale).resolves.toHaveProperty("raw", DEBIT);
        expect(codes).toStrictEqual([78, 80, 82]);
    });
});

describe("PosAutoservicio last sale", () => {
    const raw = `0260|00|597029414300|IM750164|123456|575354|10000|6590|34|CR|10032026||VI|17032026|115006|${lastSaleCreditVoucher}|03|03|3334|CUOTAS SIN INTERES`;

    it.each([
        [undefined, "0250|0"],
        [{ sendVoucher: false }, "0250|0"],
        [{ sendVoucher: true }, "0250|1"]
    ])("asks for the last sale with %p", async (options, command) => {
        const response = await run(
            (pos) => pos.lastSale(options),
            command,
            raw
        );

        expect(response).toMatchObject({
            functionCode: "0260",
            accountingDate: { iso: "2026-03-10" },
            ...INSTALLMENTS,
            voucher: { raw: lastSaleCreditVoucher }
        });
    });

    it("tells that there is no sale", async () => {
        const response = await run(
            (pos) => pos.lastSale(),
            "0250|0",
            "0260|11"
        );

        expect(response.responseCode.value).toBe(11);
        expect(response.ticket).toBeNull();
    });

    it("is repeated without ACK", async () => {
        const result = expectRepeated((pos) => pos.lastSale(), "0250|0");

        await expect(result).resolves.toBeUndefined();
    });
});
