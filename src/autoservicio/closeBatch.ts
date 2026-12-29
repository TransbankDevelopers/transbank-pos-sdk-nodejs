import type { ResponseCommand } from "../command";
import { flagOf } from "../command";
import { readSendVoucher } from "../request/sale";
import type { VoucherOptions } from "../request/sale";
import { parseTerminal } from "../response";
import type { TerminalResponse } from "../response";
import { Fields } from "../response/fields";
import { voucherOf } from "../response/voucher";
import type { Voucher } from "../response/voucher";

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
