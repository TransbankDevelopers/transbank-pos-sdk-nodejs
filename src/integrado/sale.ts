import type { ResponseCommand } from "../command/index.js";
import { flagOf } from "../command/index.js";
import { assertTicketMaxLength } from "../request/index.js";
import { readSaleRequest } from "../request/sale.js";
import type { SaleRequest } from "../request/sale.js";
import { Fields } from "../response/fields.js";
import { requireHeader } from "../response/header.js";
import type { ResponseHeader } from "../response/header.js";
import type { PosDate } from "../response/posDate.js";
import { voucherOf } from "../response/voucher.js";
import type { Voucher } from "../response/voucher.js";

const MAX_TICKET_LENGTH = 6;

export type SaleResponse = ResponseHeader & {
    commerceCode: string | null;
    terminalId: string | null;
    ticket: string | null;
    authorizationCode: string | null;
    amount: number | null;
    installmentsCount: number | null;
    installmentAmount: number | null;
    last4Digits: string | null;
    operationNumber: number | null;
    cardType: string | null;
    accountingDate: PosDate | null;
    accountNumber: string | null;
    cardBrand: string | null;
    realDate: PosDate | null;
    employeeId: number | null;
    tip: number | null;
    voucher: Voucher | null;
    raw: string;
};

export const parseSale = (raw: string): SaleResponse => {
    const fields = new Fields(raw);

    return {
        ...requireHeader(fields, raw),
        commerceCode: fields.text(2),
        terminalId: fields.text(3),
        ticket: fields.text(4),
        authorizationCode: fields.text(5),
        amount: fields.number(6),
        installmentsCount: fields.number(7),
        installmentAmount: fields.number(8),
        last4Digits: fields.text(9),
        operationNumber: fields.number(10),
        cardType: fields.text(11),
        accountingDate: fields.date(12),
        accountNumber: fields.text(13),
        cardBrand: fields.text(14),
        realDate: fields.dateTime(15, 16),
        employeeId: fields.number(17),
        tip: fields.number(18),
        voucher: voucherOf(fields.original(19)),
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
        payload: `0200|${amount}|${ticket}||${flagOf(sendVoucher)}|${flagOf(sendStatus)}`,
        responseCode: "0210",
        isRepeatable: false,
        parse: parseSale
    };
};

export const lastSaleCommand: ResponseCommand<SaleResponse> = {
    payload: "0250|",
    responseCode: "0260",
    isRepeatable: true,
    parse: parseSale
};
