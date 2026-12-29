import type { ResponseCommand } from "../command";
import { flagOf } from "../command";
import { assertCommerceProviderCode, assertTicketMaxLength } from "../request";
import { readSaleRequest } from "../request/sale";
import type { MultiCodeSaleRequest } from "../request/sale";
import { Fields } from "../response/fields";
import { MAX_TICKET_LENGTH, parseSale } from "./sale";
import type { SaleResponse } from "./sale";

const PROVIDER_FIELD = 15;
const DIGITS = /^\d+$/;

export type MultiCodeSaleResponse = SaleResponse & {
    commerceProviderCode: string | null;
};

const hasProviderField = (fields: Fields): boolean => {
    const provider = fields.text(PROVIDER_FIELD);

    return provider === null
        ? fields.number(PROVIDER_FIELD + 1) === null
        : DIGITS.test(provider);
};

const parseMultiCodeSale = (raw: string): MultiCodeSaleResponse => {
    const fields = new Fields(raw);

    return hasProviderField(fields)
        ? {
              ...parseSale(raw, PROVIDER_FIELD + 1),
              commerceProviderCode: fields.text(PROVIDER_FIELD)
          }
        : { ...parseSale(raw), commerceProviderCode: null };
};

export const multiCodeSaleCommand = (
    request: MultiCodeSaleRequest
): ResponseCommand<MultiCodeSaleResponse> => {
    const { amount, ticket, sendVoucher, sendStatus } = readSaleRequest(
        request,
        ["commerceProviderCode"]
    );
    const { commerceProviderCode } = request;
    assertTicketMaxLength(ticket, MAX_TICKET_LENGTH);
    assertCommerceProviderCode(commerceProviderCode);

    return {
        payload: `0270|${amount}|${ticket}|${flagOf(sendVoucher)}|${flagOf(sendStatus)}|${commerceProviderCode ?? ""}`,
        responseCode: "0271",
        isRepeatable: false,
        parse: parseMultiCodeSale
    };
};
