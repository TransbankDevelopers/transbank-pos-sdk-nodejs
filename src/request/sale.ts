import { assertAmount, assertOption, assertRequest } from "./index.js";

const SALE_FIELDS = ["amount", "ticket", "sendVoucher", "sendStatus"];

export type VoucherOptions = {
    sendVoucher?: boolean | undefined;
};

export type SaleRequest = VoucherOptions & {
    amount: number;
    ticket: string;
    sendStatus?: boolean | undefined;
};

export type MultiCodeSaleRequest = SaleRequest & {
    commerceProviderCode?: string | undefined;
};

export const readSaleRequest = (
    request: SaleRequest,
    extraFields: readonly string[] = []
): SaleRequest => {
    assertRequest(request, [...SALE_FIELDS, ...extraFields]);
    const { amount, ticket, sendVoucher, sendStatus } = request;
    assertOption("sendVoucher", sendVoucher);
    assertOption("sendStatus", sendStatus);
    assertAmount(amount);

    return { amount, ticket, sendVoucher, sendStatus };
};

export const readSendVoucher = (options: VoucherOptions): boolean => {
    assertRequest(options, ["sendVoucher"]);
    const { sendVoucher = false } = options;
    assertOption("sendVoucher", sendVoucher);

    return sendVoucher;
};
