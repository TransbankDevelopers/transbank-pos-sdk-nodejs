const LINE_LENGTH = 40;

export type Voucher = {
    raw: string;
    lines: string[] | null;
};

const linesOf = (raw: string): string[] | null => {
    if (raw.length % LINE_LENGTH !== 0) {
        return null;
    }

    return Array.from({ length: raw.length / LINE_LENGTH }, (_line, index) =>
        raw.slice(index * LINE_LENGTH, (index + 1) * LINE_LENGTH)
    );
};

export const voucherOf = (raw: string | null): Voucher | null =>
    raw === null || raw.trim() === "" ? null : { raw, lines: linesOf(raw) };
