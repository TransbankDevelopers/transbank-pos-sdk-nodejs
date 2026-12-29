import type { ResponseCommand } from "../command";
import { flagOf } from "../command";
import { assertCommerceProviderCode, assertTicketLength } from "../request";
import { readSaleRequest, readSendVoucher } from "../request/sale";
import type { MultiCodeSaleRequest, VoucherOptions } from "../request/sale";
import { Fields } from "../response/fields";
import { parseSale } from "./sale";
import type { SaleResponse } from "./sale";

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
