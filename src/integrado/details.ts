import type { Command, DetailsCommand } from "../command/index.js";
import { assertOption, assertRequest } from "../request/index.js";
import { Fields } from "../response/fields.js";
import { requireHeader } from "../response/header.js";
import type { SaleResponse } from "./sale.js";

const AUTHORIZATION_CODE_FIELD = 5;

export type DetailsOptions = {
    printOnPos?: boolean | undefined;
};

export type SaleDetail = Omit<SaleResponse, "voucher">;

export type MultiCodeSaleDetail = SaleDetail & {
    change: number | null;
    commerceProviderCode: string | null;
};

const parseDetail = (raw: string): SaleDetail => {
    const fields = new Fields(raw);

    return {
        ...requireHeader(fields, raw),
        commerceCode: fields.text(2),
        terminalId: fields.text(3),
        ticket: fields.text(4),
        authorizationCode: fields.text(AUTHORIZATION_CODE_FIELD),
        amount: fields.number(6),
        last4Digits: fields.text(7),
        operationNumber: fields.number(8),
        cardType: fields.text(9),
        accountingDate: fields.date(10),
        accountNumber: fields.text(11),
        cardBrand: fields.text(12),
        realDate: fields.dateTime(13, 14),
        employeeId: fields.number(15),
        tip: fields.number(16),
        installmentAmount: fields.number(17),
        installmentsCount: fields.number(18),
        raw
    };
};

const parseMultiCodeDetail = (raw: string): MultiCodeSaleDetail => {
    const fields = new Fields(raw);

    return {
        ...parseDetail(raw),
        change: fields.number(19),
        commerceProviderCode: fields.text(20)
    };
};

const hasSale = (raw: string): boolean =>
    new Fields(raw).text(AUTHORIZATION_CODE_FIELD) !== null;

export const isPrintedOnPos = (options: DetailsOptions): boolean => {
    assertRequest(options, ["printOnPos"]);
    const { printOnPos = false } = options;
    assertOption("printOnPos", printOnPos);

    return printOnPos;
};

export const printDetailsCommand: Command = {
    payload: "0260|0|",
    isRepeatable: false
};

export const detailsCommand: DetailsCommand<SaleDetail> = {
    payload: "0260|1|",
    responseCode: "0261",
    isRepeatable: true,
    hasSale,
    parse: parseDetail
};

export const printMultiCodeDetailsCommand: Command = {
    payload: "0290|0|",
    isRepeatable: false
};

export const multiCodeDetailsCommand: DetailsCommand<MultiCodeSaleDetail> = {
    payload: "0290|1|",
    responseCode: "0291",
    isRepeatable: true,
    hasSale,
    parse: parseMultiCodeDetail
};
