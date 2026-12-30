import { describe, expect, it } from "@jest/globals";
import { setupAutoservicio } from "../support/autoservicio.js";
import {
    multiCodeSaleCreditVoucher,
    multiCodeSaleRealPosCreditResponse,
    multiCodeSaleRealPosResponse
} from "../support/fixtures.js";

const PROVIDER = "597029414303";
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
const SALE = {
    amount: 1000,
    ticket: "123456",
    commerceProviderCode: PROVIDER
};
const COMMAND = "0270|1000|123456|0|0|597029414303";
const HEADER =
    "0271|00|597029414303|IM750164|123456|785992|10000|6590|65|CR|||VI|18032026|171232";

const { run, expectNotRepeated, expectInvalid } = setupAutoservicio();

describe("PosAutoservicio multicode sale command", () => {
    it.each([
        [{}, COMMAND],
        [{ sendVoucher: true }, "0270|1000|123456|1|0|597029414303"],
        [{ sendStatus: true }, "0270|1000|123456|0|1|597029414303"],
        [{ commerceProviderCode: undefined }, "0270|1000|123456|0|0|"]
    ])("sends the request %p", async (changes, command) => {
        const request = { ...SALE, ...changes };

        const response = await run(
            (pos) => pos.multiCodeSale(request),
            command,
            HEADER
        );

        expect(response.functionCode).toBe("0271");
    });

    it.each([
        ["amount", { ...SALE, amount: 0 }],
        ["ticket", { ...SALE, ticket: "A".repeat(21) }],
        ["commerceProviderCode", { ...SALE, commerceProviderCode: "59|" }]
    ])("rejects an invalid %s before writing", async (field, request) => {
        const result = expectInvalid(
            (pos) => pos.multiCodeSale(request),
            field
        );

        await expect(result).resolves.toBeUndefined();
    });

    it("is never repeated without ACK", async () => {
        const result = expectNotRepeated(
            (pos) => pos.multiCodeSale(SALE),
            COMMAND
        );

        await expect(result).resolves.toBeUndefined();
    });
});

describe("PosAutoservicio multicode sale response", () => {
    it.each([
        [multiCodeSaleCreditVoucher, { raw: multiCodeSaleCreditVoucher }],
        ["", null]
    ])("reads the documented format %#", async (voucher, expected) => {
        const raw = `${HEADER}|597012345678|${voucher}|03|03|3334|CUOTAS SIN INTERES`;

        const response = await run(
            (pos) => pos.multiCodeSale(SALE),
            COMMAND,
            raw
        );

        expect(response).toMatchObject({
            commerceCode: PROVIDER,
            commerceProviderCode: "597012345678",
            ...INSTALLMENTS,
            voucher: expected,
            raw
        });
    });

    it.each([
        ["", multiCodeSaleCreditVoucher, { raw: multiCodeSaleCreditVoucher }],
        [
            "   ",
            multiCodeSaleCreditVoucher,
            { raw: multiCodeSaleCreditVoucher }
        ],
        ["", "", null]
    ])(
        "reads the documented format with an empty provider %#",
        async (provider, voucher, expected) => {
            const raw = `${HEADER}|${provider}|${voucher}|03|03|3334|CUOTAS SIN INTERES`;

            const response = await run(
                (pos) => pos.multiCodeSale(SALE),
                COMMAND,
                raw
            );

            expect(response).toMatchObject({
                commerceProviderCode: null,
                voucher: expected,
                ...INSTALLMENTS
            });
        }
    );

    it("reads an installments type other than their count", async () => {
        const response = await run(
            (pos) => pos.multiCodeSale(SALE),
            COMMAND,
            `${HEADER}|1234||01|03|5000|CUOTAS SIN INTERES`
        );

        expect(response).toMatchObject({
            installmentsType: 1,
            installmentsCount: 3,
            installmentAmount: 5000
        });
    });

    it("reads a provider surrounded by spaces", async () => {
        const response = await run(
            (pos) => pos.multiCodeSale(SALE),
            COMMAND,
            `${HEADER}| 1234 |`
        );

        expect(response.commerceProviderCode).toBe("1234");
    });

    it("reads the format without the provider", async () => {
        const response = await run(
            (pos) => pos.multiCodeSale(SALE),
            COMMAND,
            `${HEADER}||03|03|3334|CUOTAS SIN INTERES`
        );

        expect(response).toMatchObject({
            commerceProviderCode: null,
            voucher: null,
            ...INSTALLMENTS
        });
    });

    it.each([
        ["debit", multiCodeSaleRealPosResponse, 22, NO_INSTALLMENTS],
        ["credit", multiCodeSaleRealPosCreditResponse, 26, INSTALLMENTS]
    ])("reads the real %s response", async (_name, raw, lines, expected) => {
        const response = await run(
            (pos) => pos.multiCodeSale(SALE),
            COMMAND,
            raw
        );

        expect(response.commerceProviderCode).toBeNull();
        expect(response.voucher?.lines).toHaveLength(lines);
        expect(response).toMatchObject(expected);
    });
});
