import type { ResponseCommand } from "../command";
import { Fields } from "../response/fields";
import { requireHeader } from "../response/header";
import type { ResponseHeader } from "../response/header";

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
