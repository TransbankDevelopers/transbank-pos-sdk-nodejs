import { describe, expect, it } from "@jest/globals";
import { setupSuiteContext } from "../helpers/suiteContext";
import type { SuiteContext } from "../helpers/suiteContext";
import {
    ACK_BYTE,
    buildMessage,
    captureSend,
    sendReply,
    connectWithPollAck
} from "../helpers/mockPos";

import {
    validateBaseSaleFields,
    validateSaleFields,
    validateSharesFields,
    validateAccountFields,
    validateVoucherContent
} from "../helpers/validationHelpers";

import {
    lastSaleDebitVoucher,
    lastSaleCreditVoucher
} from "../helpers/autoservicioVoucherFixtures";

const createConnectedPos = async (suite: SuiteContext) => {
    const pos = suite.createAutoservicio();
    await connectWithPollAck(pos);

    return pos;
};

const lastSaleDebitWithVoucherResponsePayload =
    "0260|00|597029414303|IM750164|123456|912108|1000|3331|68|DB|00-00-00|331|P |19032026|102438|" +
    lastSaleDebitVoucher;
const lastSaleCreditWithVoucherResponsePayload =
    "0260|00|597029414300|IM750164|123456|575354|10000|6590|34|CR|||VI|17032026|115006|" +
    lastSaleCreditVoucher +
    "|03|03|3334|CUOTAS SIN INTERES";

describe("POS Autoservicio - Debit last sale", () => {
    const suite = setupSuiteContext();

    it("last sale - approved debit without voucher", async () => {
        const pos = await createConnectedPos(suite);

        const lastSalePromise = pos.getLastSale();
        const sentMessage = await captureSend(pos);
        await sendReply(pos, ACK_BYTE);
        await sendReply(
            pos,
            "0260|00|597029414300|IM750164|123456|574062|1000|3331|56|DB|10032026|331|P |12032026|171142"
        );
        const response = await lastSalePromise;

        expect(sentMessage).toStrictEqual(buildMessage("0250|0"));
        expect(response.printingField).toBeNull();
        expect(response.rawVoucher).toBeNull();
        validateBaseSaleFields(
            response,
            "0260",
            0,
            "Aprobado",
            597029414300,
            "IM750164",
            true
        );
        validateSaleFields(
            response,
            "123456",
            "574062",
            1000,
            56,
            "12032026",
            "171142"
        );
        validateAccountFields(response, "DB", "P", 3331, "10032026", "331");
    });

    it("last sale - approved debit with voucher", async () => {
        const pos = await createConnectedPos(suite);

        const lastSalePromise = pos.getLastSale(true);
        const sentMessage = await captureSend(pos);
        await sendReply(pos, ACK_BYTE);
        await sendReply(pos, lastSaleDebitWithVoucherResponsePayload);
        const response = await lastSalePromise;
        const expectedVoucherLines = [
            "COMPROBANTE DE VENTA",
            "TARJETA DE DEBITO",
            "TOTAL:",
            "CODIGO DE AUTORIZACION:",
            "GRACIAS POR SU COMPRA"
        ];

        expect(sentMessage).toStrictEqual(buildMessage("0250|1"));
        validateVoucherContent(response.printingField, expectedVoucherLines);
        validateBaseSaleFields(
            response,
            "0260",
            0,
            "Aprobado",
            597029414303,
            "IM750164",
            true
        );
        validateSaleFields(
            response,
            "123456",
            "912108",
            1000,
            68,
            "19032026",
            "102438"
        );
        validateAccountFields(response, "DB", "P", 3331, "00-00-00", "331");
    });
});

describe("POS Autoservicio - Credit last sale", () => {
    const suite = setupSuiteContext();

    it("last sale - approved credit with voucher", async () => {
        const pos = await createConnectedPos(suite);

        const lastSalePromise = pos.getLastSale(true);
        const sentMessage = await captureSend(pos);
        await sendReply(pos, ACK_BYTE);
        await sendReply(pos, lastSaleCreditWithVoucherResponsePayload);
        const response = await lastSalePromise;
        const expectedVoucherLines = [
            "COMPROBANTE DE VENTA",
            "PAGO EN CUOTAS",
            "TARJETA DE CREDITO",
            "NUMERO DE CUOTAS",
            "TIPO DE CUOTAS",
            "CUOTAS SIN INTERES"
        ];

        expect(sentMessage).toStrictEqual(buildMessage("0250|1"));
        validateVoucherContent(response.printingField, expectedVoucherLines);
        validateBaseSaleFields(
            response,
            "0260",
            0,
            "Aprobado",
            597029414300,
            "IM750164",
            true
        );
        validateSaleFields(
            response,
            "123456",
            "575354",
            10000,
            34,
            "17032026",
            "115006"
        );
        validateAccountFields(response, "CR", "VI", 6590, null, null);
        validateSharesFields(response, 3, 3, 3334, "CUOTAS SIN INTERES");
    });

    it("last sale - approved credit without voucher", async () => {
        const pos = await createConnectedPos(suite);

        const lastSalePromise = pos.getLastSale();
        const sentMessage = await captureSend(pos);
        const posResponse =
            "0260|00|597029414300|IM750164|123456|575354|10000|6590|34|CR|||VI|17032026|115006||03|03|3334|CUOTAS SIN INTERES";
        await sendReply(pos, ACK_BYTE);
        await sendReply(pos, posResponse);
        const response = await lastSalePromise;

        expect(sentMessage).toStrictEqual(buildMessage("0250|0"));
        expect(response.printingField).toBeNull();
        expect(response.rawVoucher).toBeNull();
        expect(response.rawResponse).toStrictEqual(posResponse);
        validateBaseSaleFields(
            response,
            "0260",
            0,
            "Aprobado",
            597029414300,
            "IM750164",
            true
        );
        validateSaleFields(
            response,
            "123456",
            "575354",
            10000,
            34,
            "17032026",
            "115006"
        );
        validateAccountFields(response, "CR", "VI", 6590, null, null);
        validateSharesFields(response, 3, 3, 3334, "CUOTAS SIN INTERES");
    });
});
