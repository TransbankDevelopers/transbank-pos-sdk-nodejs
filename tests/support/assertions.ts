import { expect } from "@jest/globals";
import type Transbank from "../../src/index";
const VOUCHER_LINE_WIDTH = 40;

type VoucherResponse = { printingField: string[] | null };

type InstallmentsResponse = VoucherResponse & {
    installmentsType: number | null;
    installmentsNumber: number | null;
    installmentsAmount: number | null;
    installmentsTypeDescription: string | null;
};

export const collectInto =
    <T>(items: T[]) =>
    (item: T): void => {
        items.push(item);
    };

export const salesOf = (
    details: Transbank.SaleDetail[] | true
): Transbank.SaleDetail[] => {
    if (details === true) {
        throw new Error("The POS printed the details instead of sending them");
    }

    return details;
};

export const toResponseCode = (message: {
    responseCode: number | null;
}): number | null => message.responseCode;

export const hasVoucherWidth = (line: string): boolean =>
    line.length === VOUCHER_LINE_WIDTH;

const CREDIT_INSTALLMENTS_VOUCHER_LINES = [
    "PAGO EN CUOTAS",
    "TARJETA DE CREDITO",
    "NUMERO DE CUOTAS",
    "TIPO DE CUOTAS",
    "CUOTAS SIN INTERES"
];

const DEBIT_VOUCHER_LINES = [
    "COMPROBANTE DE VENTA",
    "TARJETA DE DEBITO",
    "TOTAL:",
    "CODIGO DE AUTORIZACION:",
    "GRACIAS POR SU COMPRA"
];

const expectVoucherText = (
    response: VoucherResponse,
    lines: string[]
): void => {
    const text = response.printingField?.join("");

    for (const expected of lines) {
        expect(text).toContain(expected);
    }
};

export const expectDebitVoucher = (response: VoucherResponse): void => {
    expectVoucherText(response, DEBIT_VOUCHER_LINES);
};

export const expectCreditInstallmentsVoucher = (
    response: InstallmentsResponse
): void => {
    expectVoucherText(response, CREDIT_INSTALLMENTS_VOUCHER_LINES);
    expect(response.installmentsType).toBe(3);
    expect(response.installmentsNumber).toBe(3);
    expect(response.installmentsAmount).toBe(3334);
    expect(response.installmentsTypeDescription).toBe("CUOTAS SIN INTERES");
};

export const approvedLoadKeys = (rawResponse: string, terminalId: string) => ({
    functionCode: "0810",
    responseCode: 0,
    commerceCode: 597029414300,
    terminalId,
    responseMessage: "Aprobado",
    success: true,
    rawResponse
});
