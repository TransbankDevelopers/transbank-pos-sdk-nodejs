import { Fields } from "./fields";
import { readHeader } from "./header";
import type { ResponseHeader } from "./header";

export type IntermediateMessage = ResponseHeader & {
    raw: string;
};

export const parseIntermediate = (raw: string): IntermediateMessage | null => {
    const header = readHeader(new Fields(raw));

    return header === null ? null : { ...header, raw };
};
