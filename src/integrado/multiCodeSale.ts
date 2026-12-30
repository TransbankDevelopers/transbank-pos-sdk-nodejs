import type { ResponseCommand } from "../command/index.js";
import { flagOf } from "../command/index.js";
import {
    assertCommerceProviderCode,
    assertTicketLength
} from "../request/index.js";
import { readSaleRequest, readSendVoucher } from "../request/sale.js";
import type { MultiCodeSaleRequest, VoucherOptions } from "../request/sale.js";
import { Fields } from "../response/fields.js";
import { parseSale } from "./sale.js";
import type { SaleResponse } from "./sale.js";

const TICKET_LENGTH = 6;

export type MultiCodeSaleResponse = SaleResponse & {
    change: number | null;
    commerceProviderCode: string | null;
};

const parseMultiCodeSale = (raw: string): MultiCodeSaleResponse => {
    const fields = new Fields(raw);

    return {
        ...parseSale(raw),
        change: fields.number(20),
        commerceProviderCode: fields.text(21)
    };
};

export const multiCodeSaleCommand = (
    request: MultiCodeSaleRequest
): ResponseCommand<MultiCodeSaleResponse> => {
    const { amount, ticket, sendVoucher, sendStatus } = readSaleRequest(
        request,
        ["commerceProviderCode"]
    );
    const { commerceProviderCode } = request;
    assertTicketLength(ticket, TICKET_LENGTH);
    assertCommerceProviderCode(commerceProviderCode);

    return {
        payload: `0270|${amount}|${ticket}||${flagOf(sendVoucher)}|${flagOf(sendStatus)}|${commerceProviderCode ?? ""}|`,
        responseCode: "0271",
        isRepeatable: false,
        parse: parseMultiCodeSale
    };
};

export const multiCodeLastSaleCommand = (
    options: VoucherOptions
): ResponseCommand<MultiCodeSaleResponse> => {
    return {
        payload: `0280|${flagOf(readSendVoucher(options))}`,
        responseCode: "0281",
        isRepeatable: true,
        parse: parseMultiCodeSale
    };
};
