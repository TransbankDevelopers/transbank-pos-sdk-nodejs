import type { ResponseCommand } from "../command/index.js";
import { Fields } from "../response/fields.js";
import { requireHeader } from "../response/header.js";
import type { ResponseHeader } from "../response/header.js";

export type TotalsResponse = ResponseHeader & {
    transactionCount: number | null;
    totalAmount: number | null;
    raw: string;
};

const parseTotals = (raw: string): TotalsResponse => {
    const fields = new Fields(raw);

    return {
        ...requireHeader(fields, raw),
        transactionCount: fields.number(2),
        totalAmount: fields.number(3),
        raw
    };
};

export const totalsCommand: ResponseCommand<TotalsResponse> = {
    payload: "0700||",
    responseCode: "0710",
    isRepeatable: true,
    parse: parseTotals
};
