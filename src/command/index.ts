import { parseTerminal } from "../response/index.js";
import type { TerminalResponse } from "../response/index.js";

export type Command = {
    payload: string;
    isRepeatable: boolean;
};

export type ResponseCommand<T> = Command & {
    responseCode: string;
    parse: (raw: string) => T;
};

export type DetailsCommand<T> = ResponseCommand<T> & {
    hasSale: (raw: string) => boolean;
};

export type LoadKeysResponse = TerminalResponse;

export const flagOf = (isEnabled = false): "0" | "1" => (isEnabled ? "1" : "0");

export const pollCommand: Command = { payload: "0100", isRepeatable: true };

export const loadKeysCommand: ResponseCommand<LoadKeysResponse> = {
    payload: "0800",
    responseCode: "0810",
    isRepeatable: true,
    parse: parseTerminal
};
