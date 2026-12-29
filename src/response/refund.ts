import { Fields } from "./fields";
import { requireHeader } from "./header";
import type { ResponseHeader } from "./header";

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
