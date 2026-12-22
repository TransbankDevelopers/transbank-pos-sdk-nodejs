import { normalizeEmptyField, parseNumber } from "./fieldParser";

export const parseCardFields = (chunks: readonly string[]) => ({
    ticket: normalizeEmptyField(chunks[4]),
    authorizationCode: normalizeEmptyField(chunks[5]),
    amount: parseNumber(chunks[6]),
    last4Digits: parseNumber(chunks[7]),
    operationNumber: parseNumber(chunks[8]),
    cardType: normalizeEmptyField(chunks[9]),
    accountingDate: normalizeEmptyField(chunks[10]),
    accountNumber: normalizeEmptyField(chunks[11]),
    cardBrand: normalizeEmptyField(chunks[12]),
    realDate: normalizeEmptyField(chunks[13]),
    realTime: normalizeEmptyField(chunks[14])
});

export const parseVoucher = (chunks: readonly string[], index: number) => ({
    printingField: chunks[index]?.match(/.{1,40}/g) ?? null,
    rawVoucher: normalizeEmptyField(chunks[index], false)
});

export const parseFunctionCode = (chunks: readonly string[]) =>
    normalizeEmptyField((chunks[0] ?? "").replaceAll(/\D+/g, ""));
