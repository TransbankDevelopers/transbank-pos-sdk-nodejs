import type { ResponseCommand } from "../command/index.js";
import type { ConnectionModel } from "../connection.js";
import { Pos } from "../pos.js";
import type { PosOptions } from "../pos.js";
import type {
    MultiCodeSaleRequest,
    SaleRequest,
    VoucherOptions
} from "../request/sale.js";
import { parseRefund } from "../response/refund.js";
import type { RefundResponse } from "../response/refund.js";
import { closeBatchCommand } from "./closeBatch.js";
import type { CloseBatchResponse } from "./closeBatch.js";
import {
    initializationCommand,
    initializationResponseCommand
} from "./initialization.js";
import type { InitializationResponse } from "./initialization.js";
import { multiCodeSaleCommand } from "./multiCodeSale.js";
import type { MultiCodeSaleResponse } from "./multiCodeSale.js";
import { lastSaleCommand, saleCommand } from "./sale.js";
import type { SaleResponse } from "./sale.js";

export type {
    CloseBatchResponse,
    InitializationResponse,
    MultiCodeSaleResponse,
    SaleResponse
};

const MODEL: ConnectionModel = {
    baudRate: 19_200,
    responseLrc: "includesStx"
};

const refundCommand: ResponseCommand<RefundResponse> = {
    payload: "1200",
    responseCode: "1210",
    isRepeatable: false,
    parse: parseRefund
};

export class PosAutoservicio extends Pos {
    constructor(options: PosOptions = {}) {
        super(MODEL, options);
    }

    async sale(request: SaleRequest): Promise<SaleResponse> {
        return this.requestResponse(saleCommand(request));
    }

    async multiCodeSale(
        request: MultiCodeSaleRequest
    ): Promise<MultiCodeSaleResponse> {
        return this.requestResponse(multiCodeSaleCommand(request));
    }

    async lastSale(options: VoucherOptions = {}): Promise<SaleResponse> {
        return this.requestResponse(lastSaleCommand(options));
    }

    async refund(): Promise<RefundResponse> {
        return this.requestResponse(refundCommand);
    }

    async closeBatch(
        options: VoucherOptions = {}
    ): Promise<CloseBatchResponse> {
        return this.requestResponse(closeBatchCommand(options));
    }

    async initialization(): Promise<void> {
        await this.requestAck(initializationCommand);
    }

    async initializationResponse(): Promise<InitializationResponse> {
        return this.requestResponse(initializationResponseCommand);
    }
}
