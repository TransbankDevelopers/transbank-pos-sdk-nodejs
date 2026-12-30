import type { ResponseCommand } from "../command/index.js";
import { flagOf } from "../command/index.js";
import { assertTicketMaxLength } from "../request/index.js";
import { readSaleRequest, readSendVoucher } from "../request/sale.js";
import type { SaleRequest, VoucherOptions } from "../request/sale.js";
import { Fields } from "../response/fields.js";
import { requireHeader } from "../response/header.js";
import type { ResponseHeader } from "../response/header.js";
import type { PosDate } from "../response/posDate.js";
import { voucherOf } from "../response/voucher.js";
import type { Voucher } from "../response/voucher.js";

const VOUCHER_FIELD = 15;

export const MAX_TICKET_LENGTH = 20;

export type SaleResponse = ResponseHeader & {
    commerceCode: string | null;
    terminalId: string | null;
    ticket: string | null;
    authorizationCode: string | null;
    amount: number | null;
    last4Digits: string | null;
    operationNumber: number | null;
    cardType: string | null;
    accountingDate: PosDate | null;
    accountNumber: string | null;
    cardBrand: string | null;
    realDate: PosDate | null;
    voucher: Voucher | null;
    installmentsType: number | null;
    installmentsCount: number | null;
    installmentAmount: number | null;
    installmentsTypeDescription: string | null;
    raw: string;
};

export const parseSale = (
    raw: string,
    voucherField = VOUCHER_FIELD
): SaleResponse => {
    const fields = new Fields(raw);

    return {
        ...requireHeader(fields, raw),
        commerceCode: fields.text(2),
        terminalId: fields.text(3),
        ticket: fields.text(4),
        authorizationCode: fields.text(5),
        amount: fields.number(6),
        last4Digits: fields.text(7),
        operationNumber: fields.number(8),
        cardType: fields.text(9),
        accountingDate: fields.date(10),
        accountNumber: fields.text(11),
        cardBrand: fields.text(12),
        realDate: fields.dateTime(13, 14),
        voucher: voucherOf(fields.original(voucherField)),
        installmentsType: fields.number(voucherField + 1),
        installmentsCount: fields.number(voucherField + 2),
        installmentAmount: fields.number(voucherField + 3),
        installmentsTypeDescription: fields.text(voucherField + 4),
        raw
    };
};

export const saleCommand = (
    request: SaleRequest
): ResponseCommand<SaleResponse> => {
    const { amount, ticket, sendVoucher, sendStatus } =
        readSaleRequest(request);
    assertTicketMaxLength(ticket, MAX_TICKET_LENGTH);

    return {
        payload: `0200|${amount}|${ticket}|${flagOf(sendVoucher)}|${flagOf(sendStatus)}`,
        responseCode: "0210",
        isRepeatable: false,
        parse: (raw) => parseSale(raw)
    };
};

export const lastSaleCommand = (
    options: VoucherOptions
): ResponseCommand<SaleResponse> => ({
    payload: `0250|${flagOf(readSendVoucher(options))}`,
    responseCode: "0260",
    isRepeatable: true,
    parse: (raw) => parseSale(raw)
});
