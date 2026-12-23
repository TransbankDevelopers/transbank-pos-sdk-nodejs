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
    multiCodeSaleDebitVoucher,
    multiCodeSaleCreditVoucher
} from "../helpers/autoservicioVoucherFixtures";

import {
    validateBaseSaleFields,
    validateSaleFields,
    validateSharesFields,
    validateAccountFields,
    validateVoucherContent
} from "../helpers/validationHelpers";

const createConnectedPos = async (suite: SuiteContext) => {
    const pos = suite.createAutoservicio();
    await connectWithPollAck(pos);

    return pos;
};

const multiCodeSaleDebitWithVoucherResponsePayload =
    "0271|00|597029414303|IM750164|123456|475618|1000|3331|62|DB|00-00-00|331|P |18032026|171040|597012345678|" +
    multiCodeSaleDebitVoucher;
const multiCodeSaleCreditWithVoucherResponsePayload =
    "0271|00|597029414303|IM750164|123456|194937|10000|6590|64|CR|||VI|18032026|171153|597012345678|" +
    multiCodeSaleCreditVoucher +
    "|03|03|3334|CUOTAS SIN INTERES";

describe("POS Autoservicio - Debit multicode sale transaction", () => {
    const suite = setupSuiteContext();

    it("performs debit multicode sale and parses approved response with voucher", async () => {
        const pos = await createConnectedPos(suite);

        const salePromise = pos.multicodeSale(
            1000,
            "123456",
            597029414303,
            true
        );
        const sentMessage = await captureSend(pos);
        await sendReply(pos, ACK_BYTE);
        await sendReply(pos, multiCodeSaleDebitWithVoucherResponsePayload);
        const response = await salePromise;
        const expectedVoucherLines = [
            "COMPROBANTE DE VENTA",
            "TARJETA DE DEBITO",
            "TOTAL:",
            "CODIGO DE AUTORIZACION:",
            "GRACIAS POR SU COMPRA"
        ];

        expect(response.rawResponse).toBe(
            multiCodeSaleDebitWithVoucherResponsePayload
        );
        expect(sentMessage).toStrictEqual(
            buildMessage("0270|1000|123456|1|0|597029414303")
        );
        validateVoucherContent(response.printingField, expectedVoucherLines);
        validateBaseSaleFields(
            response,
            "0271",
            0,
            "Aprobado",
            597029414303,
            "IM750164",
            true
        );
        validateSaleFields(
            response,
            "123456",
            "475618",
            1000,
            62,
            "18032026",
            "171040"
        );
        validateAccountFields(response, "DB", "P", 3331, "00-00-00", "331");
        expect(response.commerceProviderCode).toBe(597012345678);
    });

    it("performs debit multicode sale and parses approved response without voucher", async () => {
        const pos = await createConnectedPos(suite);
        const posResponse =
            "0271|00|597029414303|IM750164|123456|673501|1000|3331|63|DB|00-00-00|331|P |18032026|171113|597012345678";
        const salePromise = pos.multicodeSale(1000, "123456", 597029414303);
        const sentMessage = await captureSend(pos);
        await sendReply(pos, ACK_BYTE);
        await sendReply(pos, posResponse);
        const response = await salePromise;
        expect(response.rawResponse).toBe(posResponse);
        expect(response.printingField).toBeNull();
        validateBaseSaleFields(
            response,
            "0271",
            0,
            "Aprobado",
            597029414303,
            "IM750164",
            true
        );
        validateSaleFields(
            response,
            "123456",
            "673501",
            1000,
            63,
            "18032026",
            "171113"
        );
        validateAccountFields(response, "DB", "P", 3331, "00-00-00", "331");
        expect(sentMessage).toStrictEqual(
            buildMessage("0270|1000|123456|0|0|597029414303")
        );
        expect(response.commerceProviderCode).toBe(597012345678);
    });
});

describe("POS Autoservicio - Credit multicode sale transaction", () => {
    const suite = setupSuiteContext();

    it("performs credit multicode sale and parses approved response with voucher", async () => {
        const pos = await createConnectedPos(suite);
        const salePromise = pos.multicodeSale(
            10000,
            "123456",
            597029414303,
            true
        );
        const sentMessage = await captureSend(pos);
        await sendReply(pos, ACK_BYTE);
        await sendReply(pos, multiCodeSaleCreditWithVoucherResponsePayload);
        const response = await salePromise;
        const expectedVoucherLines = [
            "COMPROBANTE DE VENTA",
            "PAGO EN CUOTAS",
            "TARJETA DE CREDITO",
            "NUMERO DE CUOTAS",
            "TIPO DE CUOTAS",
            "CUOTAS SIN INTERES"
        ];
        expect(response.rawResponse).toBe(
            multiCodeSaleCreditWithVoucherResponsePayload
        );
        validateVoucherContent(response.printingField, expectedVoucherLines);
        validateBaseSaleFields(
            response,
            "0271",
            0,
            "Aprobado",
            597029414303,
            "IM750164",
            true
        );
        validateSaleFields(
            response,
            "123456",
            "194937",
            10000,
            64,
            "18032026",
            "171153"
        );
        validateAccountFields(response, "CR", "VI", 6590, null, null);
        validateSharesFields(response, 3, 3, 3334, "CUOTAS SIN INTERES");
        expect(response.commerceProviderCode).toBe(597012345678);
        expect(sentMessage).toStrictEqual(
            buildMessage("0270|10000|123456|1|0|597029414303")
        );
    });

    it("performs credit multicode sale and parses approved response without voucher", async () => {
        const pos = await createConnectedPos(suite);
        const salePromise = pos.multicodeSale(10000, "123456", 597029414303);
        const sentMessage = await captureSend(pos);
        await sendReply(pos, ACK_BYTE);
        await sendReply(
            pos,
            "0271|00|597029414303|IM750164|123456|785992|10000|6590|65|CR|||VI|18032026|171232|597012345678||03|03|3334|CUOTAS SIN INTERES"
        );
        const response = await salePromise;

        expect(sentMessage).toStrictEqual(
            buildMessage("0270|10000|123456|0|0|597029414303")
        );
        expect(response.printingField).toBeNull();
        validateBaseSaleFields(
            response,
            "0271",
            0,
            "Aprobado",
            597029414303,
            "IM750164",
            true
        );
        validateSaleFields(
            response,
            "123456",
            "785992",
            10000,
            65,
            "18032026",
            "171232"
        );
        validateAccountFields(response, "CR", "VI", 6590, null, null);
        validateSharesFields(response, 3, 3, 3334, "CUOTAS SIN INTERES");
        expect(response.commerceProviderCode).toBe(597012345678);
    });
});
