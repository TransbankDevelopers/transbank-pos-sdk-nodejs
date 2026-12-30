import type { ResponseCommand } from "../command/index.js";
import { assertOperationNumber } from "../request/index.js";
import { parseRefund } from "../response/refund.js";
import type { RefundResponse } from "../response/refund.js";

export const refundCommand = (
    operationNumber: number
): ResponseCommand<RefundResponse> => {
    assertOperationNumber(operationNumber);

    return {
        payload: `1200|${operationNumber}|`,
        responseCode: "1210",
        isRepeatable: false,
        parse: parseRefund
    };
};
