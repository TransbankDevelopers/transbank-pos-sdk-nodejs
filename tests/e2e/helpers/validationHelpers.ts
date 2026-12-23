import { expect } from "@jest/globals";
import { expectResponseFields } from "./mockPos";

type Field<T> = T | null;

export const validateBaseSaleFields = (
    response: object,
    functionCode: Field<string>,
    responseCode: Field<number>,
    responseMessage: Field<string>,
    commerceCode: Field<number>,
    terminalId: Field<string>,
    success: boolean
): void => {
    expectResponseFields(response, {
        functionCode: functionCode,
        responseCode: responseCode,
        responseMessage: responseMessage,
        commerceCode: commerceCode,
        terminalId: terminalId,
        success: success
    });
};

export const validateSaleFields = (
    response: object,
    ticket: Field<string>,
    authorizationCode: Field<string>,
    amount: Field<number>,
    operationNumber: Field<number>,
    realDate: Field<string>,
    realTime: Field<string>
): void => {
    expectResponseFields(response, {
        ticket: ticket,
        authorizationCode: authorizationCode,
        amount: amount,
        operationNumber: operationNumber,
        realDate: realDate,
        realTime: realTime
    });
};

export const validateSharesFields = (
    response: object,
    installmentsType: Field<number>,
    installmentsNumber: Field<number>,
    installmentsAmount: Field<number>,
    installmentsTypeDescription: Field<string>
): void => {
    expectResponseFields(response, {
        installmentsType: installmentsType,
        installmentsNumber: installmentsNumber,
        installmentsAmount: installmentsAmount,
        installmentsTypeDescription: installmentsTypeDescription
    });
};

export const validateAccountFields = (
    response: object,
    cardType: Field<string>,
    cardBrand: Field<string>,
    last4Digits: Field<number>,
    accountingDate: Field<string>,
    accountNumber: Field<string>
): void => {
    expectResponseFields(response, {
        cardType: cardType,
        cardBrand: cardBrand,
        last4Digits: last4Digits,
        accountingDate: accountingDate,
        accountNumber: accountNumber
    });
};

export const validateVoucherContent = (
    voucher: string[] | null,
    expectedLines: string[]
): void => {
    expect(voucher?.every((line) => line.length === 40)).toBe(true);
    const voucherText = voucher?.join("\n");

    expectedLines.forEach((expectedLine) => {
        expect(voucherText).toContain(expectedLine);
    });
};
