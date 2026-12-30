import { MalformedResponseError } from "../errors.js";
import type { Fields } from "./fields.js";
import { responseCodeOf } from "./responseCode.js";
import type { ResponseCode } from "./responseCode.js";

const FUNCTION_CODE_FIELD = 0;
const RESPONSE_CODE_FIELD = 1;

export type ResponseHeader = {
    functionCode: string;
    responseCode: ResponseCode;
};

export const readHeader = (
    fields: Fields,
    successValue?: number
): ResponseHeader | null => {
    const functionCode = fields.text(FUNCTION_CODE_FIELD);
    const responseCode = fields.number(RESPONSE_CODE_FIELD);

    return functionCode === null || responseCode === null
        ? null
        : {
              functionCode,
              responseCode: responseCodeOf(responseCode, successValue)
          };
};

export const requireHeader = (
    fields: Fields,
    raw: string,
    successValue?: number
): ResponseHeader => {
    const header = readHeader(fields, successValue);

    if (header === null) {
        throw new MalformedResponseError(raw);
    }

    return header;
};
