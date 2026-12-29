import type { ResponseCommand } from "../command";
import { assertOperationNumber } from "../request";
import { parseRefund } from "../response/refund";
import type { RefundResponse } from "../response/refund";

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
