import { MalformedResponseError } from "../errors";
import type { Fields } from "./fields";
import { responseCodeOf } from "./responseCode";
import type { ResponseCode } from "./responseCode";

const FUNCTION_CODE_FIELD = 0;
const RESPONSE_CODE_FIELD = 1;

export type ResponseHeader = {
    functionCode: string;
    responseCode: ResponseCode;
};

export const readHeader = (fields: Fields): ResponseHeader | null => {
    const functionCode = fields.text(FUNCTION_CODE_FIELD);
    const responseCode = fields.number(RESPONSE_CODE_FIELD);

    return functionCode === null || responseCode === null
        ? null
        : { functionCode, responseCode: responseCodeOf(responseCode) };
};

export const requireHeader = (fields: Fields, raw: string): ResponseHeader => {
    const header = readHeader(fields);

    if (header === null) {
        throw new MalformedResponseError(raw);
    }

    return header;
};
