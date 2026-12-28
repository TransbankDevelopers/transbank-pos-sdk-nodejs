import type { Fields } from "./fields";

export type Installments = {
    kind: number;
    count: number;
    amount: number;
    description: string | null;
};

export const installmentsOf = (
    fields: Fields,
    start: number
): Installments | null => {
    const kind = fields.number(start);
    const count = fields.number(start + 1);
    const amount = fields.number(start + 2);

    if (kind === null || count === null || amount === null) {
        return null;
    }

    return { kind, count, amount, description: fields.text(start + 3) };
};
