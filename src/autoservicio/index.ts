import type { ResponseCommand } from "../command";
import type { ConnectionModel } from "../connection";
import { Pos } from "../pos";
import type { PosOptions } from "../pos";
import type {
    MultiCodeSaleRequest,
    SaleRequest,
    VoucherOptions
} from "../request/sale";
import { parseRefund } from "../response/refund";
import type { RefundResponse } from "../response/refund";
import { closeBatchCommand } from "./closeBatch";
import type { CloseBatchResponse } from "./closeBatch";
import {
    initializationCommand,
    initializationResponseCommand
} from "./initialization";
import type { InitializationResponse } from "./initialization";
import { multiCodeSaleCommand } from "./multiCodeSale";
import type { MultiCodeSaleResponse } from "./multiCodeSale";
import { lastSaleCommand, saleCommand } from "./sale";
import type { SaleResponse } from "./sale";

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
