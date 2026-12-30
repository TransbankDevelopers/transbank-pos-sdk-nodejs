import { describe, expect, it } from "@jest/globals";
import {
    integradoMultiCodeLastSaleRealPosResponse,
    integradoMultiCodeSaleCreditVoucher,
    integradoMultiCodeSaleDebitVoucher,
    integradoMultiCodeSaleRealPosDebitResponse
} from "../support/fixtures.js";
import { setupIntegrado } from "../support/integrado.js";

const COMMERCE_CODE = "597029414303";
const SALE = {
    amount: 8000,
    ticket: "ABC123",
    commerceProviderCode: COMMERCE_CODE
};
const COMMAND = "0270|8000|ABC123||0|0|597029414303|";
const DEBIT = `0271|00|597029414300|IT750050|ABC123|708410|8000|00||3331|000143|DB|000000|  ********331      |DB|07042026|085034|||${integradoMultiCodeSaleDebitVoucher}|0|597029414303`;
const CREDIT = `0271|00|597029414300|IT750050|ABC123|794160|12000|03|4000|6590|000141|CR|003000|3000000000000000000|VI|06042026|234109|||${integradoMultiCodeSaleCreditVoucher}|0|597029414303`;
const CARD_NOT_OPERATED =
    "0271|07|597029414300|IT750147|NODE05||1000|||||||||||||||597029414303|";
const LAST_SALE =
    "0281|00|597029414300|IT750050|abc123|757752|12000|00|0|9480|000135|CR|000000|0000000000000000000|MC|22102025|114016||||500|597012345678|";

const { run, expectNotRepeated, expectRepeated, expectInvalid } =
    setupIntegrado();

describe("PosIntegrado multicode sale command", () => {
    it.each([
        [{ sendVoucher: true }, "0270|8000|ABC123||1|0|597029414303|"],
        [{ sendStatus: true }, "0270|8000|ABC123||0|1|597029414303|"]
    ])("sends the options %p", async (options, command) => {
        const request = { ...SALE, ...options };

        const response = await run(
            (pos) => pos.multiCodeSale(request),
            command,
            DEBIT
        );

        expect(response.functionCode).toBe("0271");
    });

    it("leaves the commerce empty when it is not given", async () => {
        const request = { amount: 8000, ticket: "ABC123" };

        const response = await run(
            (pos) => pos.multiCodeSale(request),
            "0270|8000|ABC123||0|0||",
            CARD_NOT_OPERATED
        );

        expect(response.responseCode.value).toBe(7);
    });

    it("is never repeated without ACK", async () => {
        const result = expectNotRepeated(
            (pos) => pos.multiCodeSale(SALE),
            COMMAND
        );

        await expect(result).resolves.toBeUndefined();
    });

    it.each([
        ["amount", { ...SALE, amount: 1000.5 }],
        ["ticket", { ...SALE, ticket: "ABC12" }],
        ["ticket", { ...SALE, ticket: "ABC1234" }],
        ["ticket", { ...SALE, ticket: "AB|123" }],
        ["ticket", { ...SALE, ticket: "AB\u0003123" }],
        ["commerceProviderCode", { ...SALE, commerceProviderCode: "" }],
        ["commerceProviderCode", { ...SALE, commerceProviderCode: "59702|" }],
        [
            "commerceProviderCode",
            { ...SALE, commerceProviderCode: "5970294143031" }
        ]
    ])("rejects an invalid %s before writing", async (field, request) => {
        const result = expectInvalid(
            (pos) => pos.multiCodeSale(request),
            field
        );

        await expect(result).resolves.toBeUndefined();
    });
});

describe("PosIntegrado multicode sale response", () => {
    it.each([
        ["debit", DEBIT, 42],
        ["credit", CREDIT, 46]
    ])("reads the %s voucher and the provider", async (_name, raw, lines) => {
        const response = await run(
            (pos) => pos.multiCodeSale(SALE),
            COMMAND,
            raw
        );

        expect(response).toMatchObject({
            change: 0,
            commerceProviderCode: COMMERCE_CODE,
            raw
        });
        expect(response.voucher?.lines).toHaveLength(lines);
    });

    it("accepts a real response without the provider", async () => {
        const response = await run(
            (pos) => pos.multiCodeSale(SALE),
            COMMAND,
            integradoMultiCodeSaleRealPosDebitResponse
        );

        expect(response).toMatchObject({
            operationNumber: 151,
            change: 0,
            commerceProviderCode: null
        });
        expect(response.voucher?.lines).toHaveLength(46);
    });

    it("returns a rejection with its provider", async () => {
        const response = await run(
            (pos) => pos.multiCodeSale(SALE),
            COMMAND,
            CARD_NOT_OPERATED
        );

        expect(response).toMatchObject({
            responseCode: { value: 7, isSuccess: false },
            change: null,
            commerceProviderCode: COMMERCE_CODE
        });
    });
});

describe("PosIntegrado multicode last sale", () => {
    it("asks for the sale without voucher by default", async () => {
        const response = await run(
            (pos) => pos.multiCodeLastSale(),
            "0280|0",
            LAST_SALE
        );

        expect(response).toMatchObject({
            functionCode: "0281",
            voucher: null,
            change: 500,
            commerceProviderCode: "597012345678"
        });
    });

    it("reads the real voucher of a duplicate", async () => {
        const response = await run(
            (pos) => pos.multiCodeLastSale({ sendVoucher: true }),
            "0280|1",
            integradoMultiCodeLastSaleRealPosResponse
        );

        expect(response.ticket).toBe("NODE08");
        expect(response.voucher?.lines).toHaveLength(58);
        expect(response.voucher?.lines?.[10]).toBe(
            "          ***  DUPLICADO  ***           "
        );
    });

    it("is repeated without ACK", async () => {
        const result = expectRepeated(
            (pos) => pos.multiCodeLastSale(),
            "0280|0"
        );

        await expect(result).resolves.toBeUndefined();
    });
});
