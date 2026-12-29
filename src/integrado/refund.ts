import type { ResponseCommand } from "../command";
import { assertOperationNumber } from "../request";
import { Fields } from "../response/fields";
import { requireHeader } from "../response/header";
import type { ResponseHeader } from "../response/header";

export type RefundResponse = ResponseHeader & {
    commerceCode: string | null;
    terminalId: string | null;
    authorizationCode: string | null;
    operationNumber: number | null;
    raw: string;
};

const parseRefund = (raw: string): RefundResponse => {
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

export const refundCommand = (
    operationNumber: number
): ResponseCommand<RefundResponse> => {
    assertOperationNumber(operationNumber);

    return {
        payload: `1200|${operationNumber}|`,
        responseCode: "1210",
        isRepeatable: false,
        parse: parseRefund
    };
};
