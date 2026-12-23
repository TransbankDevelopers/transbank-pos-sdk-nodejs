import { describe, expect, it } from "@jest/globals";
import Transbank from "../../src/index";

const payload = Array.from({ length: 23 }, (_, index) => `${index}`).join("|");

const integradoSaleKeys = [
    "functionCode",
    "responseCode",
    "commerceCode",
    "terminalId",
    "responseMessage",
    "success",
    "ticket",
    "authorizationCode",
    "amount",
    "installmentsNumber",
    "installmentsAmount",
    "last4Digits",
    "operationNumber",
    "cardType",
    "accountingDate",
    "accountNumber",
    "cardBrand",
    "realDate",
    "realTime",
    "employeeId",
    "tip"
];

const cardKeys = [
    "ticket",
    "authorizationCode",
    "amount",
    "last4Digits",
    "operationNumber",
    "cardType",
    "accountingDate",
    "accountNumber",
    "cardBrand",
    "realDate",
    "realTime"
];

const voucherKeys = [
    "printingField",
    "rawVoucher",
    "installmentsType",
    "installmentsNumber",
    "installmentsAmount",
    "installmentsTypeDescription"
];

describe("POSIntegrado response shape", () => {
    const pos = new Transbank.POSIntegrado();

    it("keeps the sale response fields in order", () => {
        const keys = Object.keys(pos.saleResponse(payload));

        expect(keys).toStrictEqual([
            ...integradoSaleKeys,
            "printingField",
            "rawVoucher",
            "rawResponse"
        ]);
    });

    it("keeps the multicode sale response fields in order", () => {
        const keys = Object.keys(pos.multicodeSaleResponse(payload));

        expect(keys).toStrictEqual([
            ...integradoSaleKeys,
            "printingField",
            "rawVoucher",
            "change",
            "commerceProviderCode",
            "rawResponse"
        ]);
    });

    it("keeps the last sale response fields in order", () => {
        const keys = Object.keys(pos.lastSaleResponse(payload));

        expect(keys).toStrictEqual([...integradoSaleKeys, "rawResponse"]);
    });

    it("keeps the sale detail fields in order", () => {
        const keys = Object.keys(pos.saleDetailResponse(payload));

        expect(keys).toStrictEqual([
            "functionCode",
            "responseCode",
            "commerceCode",
            "terminalId",
            "responseMessage",
            "success",
            ...cardKeys,
            "employeeId",
            "tip",
            "installmentsAmount",
            "installmentsNumber",
            "rawResponse"
        ]);
    });

    it("maps sale fields by position", () => {
        const response = pos.saleResponse(payload);

        expect(response).toMatchObject({
            functionCode: "0",
            responseCode: 1,
            commerceCode: 2,
            terminalId: "3",
            success: false,
            installmentsNumber: 7,
            realTime: "16",
            tip: 18,
            rawVoucher: "19"
        });
    });

    it("maps sale detail fields by position", () => {
        const response = pos.saleDetailResponse(payload);

        expect(response).toMatchObject({
            ticket: "4",
            last4Digits: 7,
            realTime: "14",
            employeeId: 15,
            installmentsNumber: 18
        });
    });
});

describe("POSAutoservicio response shape", () => {
    const pos = new Transbank.POSAutoservicio();

    it("keeps the sale response fields in order", () => {
        const keys = Object.keys(pos.saleResponse(payload));

        expect(keys).toStrictEqual([
            "functionCode",
            "responseCode",
            "responseMessage",
            "commerceCode",
            "terminalId",
            "success",
            ...cardKeys,
            ...voucherKeys,
            "rawResponse"
        ]);
    });

    it("keeps the multicode sale response fields in order", () => {
        const keys = Object.keys(pos.multicodeSaleResponse(payload));

        expect(keys).toStrictEqual([
            "functionCode",
            "responseCode",
            "responseMessage",
            "success",
            "commerceCode",
            "terminalId",
            ...cardKeys,
            "commerceProviderCode",
            ...voucherKeys,
            "rawResponse"
        ]);
    });

    it("maps multicode sale fields by position", () => {
        const response = pos.multicodeSaleResponse(payload);

        expect(response).toMatchObject({
            ticket: "4",
            realTime: "14",
            commerceProviderCode: 15,
            rawVoucher: "16",
            installmentsType: 17,
            installmentsTypeDescription: "20"
        });
    });
});
