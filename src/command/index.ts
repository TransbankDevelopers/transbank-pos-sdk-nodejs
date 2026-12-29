import { parseTerminal } from "../response";
import type { TerminalResponse } from "../response";

export type Command = {
    payload: string;
    isRepeatable: boolean;
};

export type ResponseCommand<T> = Command & {
    responseCode: string;
    parse: (raw: string) => T;
};

export type LoadKeysResponse = TerminalResponse;

export const pollCommand: Command = { payload: "0100", isRepeatable: true };

export const loadKeysCommand: ResponseCommand<LoadKeysResponse> = {
    payload: "0800",
    responseCode: "0810",
    isRepeatable: true,
    parse: parseTerminal
};
