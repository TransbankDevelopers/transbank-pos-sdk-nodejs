import type { ResponseCommand } from "../command";
import { flagOf } from "../command";
import {
    assertAmount,
    assertCommerceProviderCode,
    assertOption,
    assertRequest,
    assertTicketLength
} from "../request";
import { Fields } from "../response/fields";
import { SALE_FIELDS, parseSale } from "./sale";
import type { SaleRequest, SaleResponse } from "./sale";

const TICKET_LENGTH = 6;

export type MultiCodeSaleRequest = SaleRequest & {
    commerceProviderCode?: string | undefined;
};

export type MultiCodeLastSaleOptions = {
    sendVoucher?: boolean | undefined;
};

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
    assertRequest(request, [...SALE_FIELDS, "commerceProviderCode"]);
    const { amount, ticket, commerceProviderCode, sendVoucher, sendStatus } =
        request;
    assertOption("sendVoucher", sendVoucher);
    assertOption("sendStatus", sendStatus);
    assertAmount(amount);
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
    options: MultiCodeLastSaleOptions
): ResponseCommand<MultiCodeSaleResponse> => {
    assertRequest(options, ["sendVoucher"]);
    const { sendVoucher } = options;
    assertOption("sendVoucher", sendVoucher);

    return {
        payload: `0280|${flagOf(sendVoucher)}`,
        responseCode: "0281",
        isRepeatable: true,
        parse: parseMultiCodeSale
    };
};
