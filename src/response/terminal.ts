import { Fields } from "./fields";
import { requireHeader } from "./header";
import type { ResponseHeader } from "./header";

export type TerminalResponse = ResponseHeader & {
    commerceCode: string | null;
    terminalId: string | null;
    raw: string;
};

export const parseTerminal = (raw: string): TerminalResponse => {
    const fields = new Fields(raw);

    return {
        ...requireHeader(fields, raw),
        commerceCode: fields.text(2),
        terminalId: fields.text(3),
        raw
    };
};
