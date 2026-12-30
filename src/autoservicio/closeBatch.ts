import type { ResponseCommand } from "../command/index.js";
import { flagOf } from "../command/index.js";
import { readSendVoucher } from "../request/sale.js";
import type { VoucherOptions } from "../request/sale.js";
import { parseTerminal } from "../response/index.js";
import type { TerminalResponse } from "../response/index.js";
import { Fields } from "../response/fields.js";
import { voucherOf } from "../response/voucher.js";
import type { Voucher } from "../response/voucher.js";

const VOUCHER_FIELD = 4;

export type CloseBatchResponse = TerminalResponse & {
    voucher: Voucher | null;
};

const parseCloseBatch = (raw: string): CloseBatchResponse => ({
    ...parseTerminal(raw),
    voucher: voucherOf(new Fields(raw).original(VOUCHER_FIELD))
});

export const closeBatchCommand = (
    options: VoucherOptions
): ResponseCommand<CloseBatchResponse> => ({
    payload: `0500|${flagOf(readSendVoucher(options))}`,
    responseCode: "0510",
    isRepeatable: false,
    parse: parseCloseBatch
});
