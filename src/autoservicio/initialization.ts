import type { Command, ResponseCommand } from "../command/index.js";
import { Fields } from "../response/fields.js";
import { requireHeader } from "../response/header.js";
import type { ResponseHeader } from "../response/header.js";
import type { PosDate } from "../response/posDate.js";

const INITIALIZATION_APPROVED = 90;

export type InitializationResponse = ResponseHeader & {
    realDate: PosDate | null;
    raw: string;
};

const parseInitialization = (raw: string): InitializationResponse => {
    const fields = new Fields(raw);

    return {
        ...requireHeader(fields, raw, INITIALIZATION_APPROVED),
        realDate: fields.dateTime(2, 3),
        raw
    };
};

export const initializationCommand: Command = {
    payload: "0070",
    isRepeatable: false
};

export const initializationResponseCommand: ResponseCommand<InitializationResponse> =
    {
        payload: "0080",
        responseCode: "1080",
        isRepeatable: true,
        parse: parseInitialization
    };
