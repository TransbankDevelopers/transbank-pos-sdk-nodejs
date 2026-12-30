import { Fields } from "./fields.js";
import { requireHeader } from "./header.js";
import type { ResponseHeader } from "./header.js";

export type RefundResponse = ResponseHeader & {
    commerceCode: string | null;
    terminalId: string | null;
    authorizationCode: string | null;
    operationNumber: number | null;
    raw: string;
};

export const parseRefund = (raw: string): RefundResponse => {
    const fields = new Fields(raw);

    return {
        ...requireHeader(fields, raw),
        commerceCode: fields.text(2),
        terminalId: fields.text(3),
        authorizationCode: fields.text(4),
        operationNumber: fields.number(5),
        raw
    };
};
