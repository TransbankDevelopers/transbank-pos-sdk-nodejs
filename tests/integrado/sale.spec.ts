import { describe, expect, it } from "@jest/globals";
import { hasVoucherWidth } from "../support/assertions.js";
import { track } from "../support/track.js";
import {
    integradoI26SaleRealPosDebitResponse,
    integradoSaleRealPosCreditResponse,
    integradoSaleRealPosDebitResponse
} from "../support/fixtures.js";
import { setupIntegrado } from "../support/integrado.js";

const FIRST_LINE = "1234567890123456789012345678901234567890";
const SECOND_LINE = "ABCDEFGHIJABCDEFGHIJABCDEFGHIJABCDEFGHIJ";
const DEBIT =
    "0210|00|597029414300|IT750050|ABC123|925171|1200|00|0|0331|000072|DB|000000|0000000000000000331|P|16032026|120653||||";
const REAL_CREDIT =
    "0210|00|597029414300|IT750147|NODE04|481879|10000|06|1670|6590|000150|CR|006000|3000000000000000000|VI|04122026|123803||||";
const CARD_NOT_OPERATED =
    "0210|07|597029414300|IT750147|RUS26D||1000||||||||||||||";
const LAST_SALE =
    "0260|00|597029414300|IT750147|NODE04|481879|10000|06|1670|6590|000150|CR|006000|3000000000000000000|VI|04122026|123803||||";
const APPROVED = { value: 0, message: "Aprobado", isSuccess: true };
const SALE = { amount: 1200, ticket: "ABC123" };
const SALE_COMMAND = "0200|1200|ABC123||0|0";

const { connect, run, expectNotRepeated, expectRepeated, expectInvalid } =
    setupIntegrado();

const creditWithVoucher = (voucher: string): string =>
    `0210|00|597029414300|IT750050|abc123|757752|12000|03|3334|9480|000135|CR|22102025|0000000000000000000|MC|22102025|114016|7|500|${voucher}`;

describe("PosIntegrado sale command", () => {
    it.each([
        [false, false, "0200|1200|ABC123||0|0"],
        [true, false, "0200|1200|ABC123||1|0"],
        [false, true, "0200|1200|ABC123||0|1"],
        [true, true, "0200|1200|ABC123||1|1"]
    ])(
        "sends the voucher (%p) and status (%p) flags",
        async (sendVoucher, sendStatus, command) => {
            const request = { ...SALE, sendVoucher, sendStatus };

            const response = await run(
                (pos) => pos.sale(request),
                command,
                DEBIT
            );

            expect(response.responseCode.isSuccess).toBe(true);
        }
    );

    it("is never repeated without ACK", async () => {
        const result = expectNotRepeated((pos) => pos.sale(SALE), SALE_COMMAND);

        await expect(result).resolves.toBeUndefined();
    });

    it.each([
        ["amount", { ...SALE, amount: 49 }],
        ["amount", { ...SALE, amount: 1_000_000_000 }],
        ["ticket", { ...SALE, ticket: "ABC1234" }],
        ["ticket", { ...SALE, ticket: "AB|C" }],
        ["ticket", { ...SALE, ticket: "A\u0103B" }]
    ])("rejects an invalid %s before writing", async (field, request) => {
        const result = expectInvalid((pos) => pos.sale(request), field);

        await expect(result).resolves.toBeUndefined();
    });
});

describe("PosIntegrado sale response", () => {
    it("reads every field", async () => {
        const response = await run(
            (pos) => pos.sale(SALE),
            SALE_COMMAND,
            DEBIT
        );

        expect(response).toStrictEqual({
            functionCode: "0210",
            responseCode: APPROVED,
            commerceCode: "597029414300",
            terminalId: "IT750050",
            ticket: "ABC123",
            authorizationCode: "925171",
            amount: 1200,
            installmentsCount: 0,
            installmentAmount: 0,
            last4Digits: "0331",
            operationNumber: 72,
            cardType: "DB",
            accountingDate: { raw: "000000", iso: null },
            accountNumber: "0000000000000000331",
            cardBrand: "P",
            realDate: { raw: "16032026120653", iso: "2026-03-16T12:06:53" },
            employeeId: null,
            tip: null,
            voucher: null,
            raw: DEBIT
        });
    });

    it("reads installments, tip and voucher", async () => {
        const voucher = FIRST_LINE + SECOND_LINE;

        const response = await run(
            (pos) => pos.sale(SALE),
            SALE_COMMAND,
            creditWithVoucher(voucher)
        );

        expect(response).toMatchObject({
            installmentsCount: 3,
            installmentAmount: 3334,
            accountingDate: { iso: "2025-10-22" },
            employeeId: 7,
            tip: 500,
            voucher: { raw: voucher, lines: [FIRST_LINE, SECOND_LINE] }
        });
    });

    it.each([
        ["debit", integradoSaleRealPosDebitResponse, 46, 147],
        ["credit", integradoSaleRealPosCreditResponse, 50, 149],
        ["debit to sign", integradoI26SaleRealPosDebitResponse, 52, 158]
    ])(
        "reads the real %s voucher",
        async (_name, raw, lineCount, operationNumber) => {
            const response = await run(
                (pos) => pos.sale(SALE),
                SALE_COMMAND,
                raw
            );

            expect(response.operationNumber).toBe(operationNumber);
            expect(response.voucher?.lines).toHaveLength(lineCount);
            expect(response.voucher?.lines?.every(hasVoucherWidth)).toBe(true);
        }
    );

    it.each([
        [70, "0210|70||||||||||||||||||"],
        [11, "0210|11|||NODE01||1000||||||||||||||"],
        [7, CARD_NOT_OPERATED]
    ])("returns the rejection %p", async (value, raw) => {
        const response = await run((pos) => pos.sale(SALE), SALE_COMMAND, raw);

        expect(response.responseCode).toMatchObject({
            value,
            isSuccess: false
        });
        expect(response.authorizationCode).toBeNull();
        expect(response.raw).toBe(raw);
    });
});

describe("PosIntegrado sale messages", () => {
    it("publishes the messages in order before the response", async () => {
        const { pos, sim } = await connect();
        const codes: number[] = [];

        pos.on("intermediate", ({ responseCode }) => {
            codes.push(responseCode.value);
        });

        const sale = track(pos.sale({ ...SALE, sendStatus: true }));
        await sim.expectCommand("0200|1200|ABC123||0|1");
        await sim.sendAck();

        for (const code of [78, 80, 79, 81, 82]) {
            await sim.sendResponse(`0900|${code}|`);
        }

        await sim.sendResponse(REAL_CREDIT);
        await sim.expectAck();

        await expect(sale).resolves.toHaveProperty("ticket", "NODE04");
        expect(codes).toStrictEqual([78, 80, 79, 81, 82]);
    });
});

describe("PosIntegrado last sale", () => {
    it("reads the last sale", async () => {
        const response = await run((pos) => pos.lastSale(), "0250|", LAST_SALE);

        expect(response).toMatchObject({
            functionCode: "0260",
            ticket: "NODE04",
            installmentsCount: 6,
            voucher: null
        });
    });

    it("tells that there is no sale", async () => {
        const response = await run(
            (pos) => pos.lastSale(),
            "0250|",
            "0260|11|||||||||||||||||||"
        );

        expect(response.responseCode).toMatchObject({
            value: 11,
            message: "No existe venta"
        });
    });

    it("is repeated without ACK", async () => {
        const result = expectRepeated((pos) => pos.lastSale(), "0250|");

        await expect(result).resolves.toBeUndefined();
    });
});
