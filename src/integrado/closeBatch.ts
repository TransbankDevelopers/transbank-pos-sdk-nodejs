import type { ResponseCommand } from "../command";
import { parseTerminal } from "../response";
import type { TerminalResponse } from "../response";

export type CloseBatchResponse = TerminalResponse;

export const closeBatchCommand: ResponseCommand<CloseBatchResponse> = {
    payload: "0500||",
    responseCode: "0510",
    isRepeatable: false,
    parse: parseTerminal
};
