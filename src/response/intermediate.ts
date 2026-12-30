import { Fields } from "./fields.js";
import { readHeader } from "./header.js";
import type { ResponseHeader } from "./header.js";

export type IntermediateMessage = ResponseHeader & {
    raw: string;
};

export const parseIntermediate = (raw: string): IntermediateMessage | null => {
    const header = readHeader(new Fields(raw));

    return header === null ? null : { ...header, raw };
};
