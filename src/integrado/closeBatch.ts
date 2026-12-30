import type { ResponseCommand } from "../command/index.js";
import { parseTerminal } from "../response/index.js";
import type { TerminalResponse } from "../response/index.js";

export type CloseBatchResponse = TerminalResponse;

export const closeBatchCommand: ResponseCommand<CloseBatchResponse> = {
    payload: "0500||",
    responseCode: "0510",
    isRepeatable: false,
    parse: parseTerminal
};
