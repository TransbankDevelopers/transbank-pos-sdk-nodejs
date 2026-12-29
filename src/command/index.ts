import { parseLoadKeys } from "../response";
import type { LoadKeysResponse } from "../response";

export type Command = {
    payload: string;
    isRepeatable: boolean;
};

export type ResponseCommand<T> = Command & {
    responseCode: string;
    parse: (raw: string) => T;
};

export const pollCommand: Command = { payload: "0100", isRepeatable: true };

export const loadKeysCommand: ResponseCommand<LoadKeysResponse> = {
    payload: "0800",
    responseCode: "0810",
    isRepeatable: true,
    parse: parseLoadKeys
};
