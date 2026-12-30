import type { Command } from "../command/index.js";
import type { ConnectionModel } from "../connection.js";
import { Pos } from "../pos.js";
import type { PosOptions } from "../pos.js";
import type {
    MultiCodeSaleRequest,
    SaleRequest,
    VoucherOptions
} from "../request/sale.js";
import { closeBatchCommand } from "./closeBatch.js";
import type { CloseBatchResponse } from "./closeBatch.js";
import {
    detailsCommand,
    isPrintedOnPos,
    multiCodeDetailsCommand,
    printDetailsCommand,
    printMultiCodeDetailsCommand
} from "./details.js";
import type {
    DetailsOptions,
    MultiCodeSaleDetail,
    SaleDetail
} from "./details.js";
import {
    multiCodeLastSaleCommand,
    multiCodeSaleCommand
} from "./multiCodeSale.js";
import type { MultiCodeSaleResponse } from "./multiCodeSale.js";
import type { RefundResponse } from "../response/refund.js";
import { refundCommand } from "./refund.js";
import { lastSaleCommand, saleCommand } from "./sale.js";
import type { SaleResponse } from "./sale.js";
import { totalsCommand } from "./totals.js";
import type { TotalsResponse } from "./totals.js";

export type {
    CloseBatchResponse,
    DetailsOptions,
    MultiCodeSaleDetail,
    MultiCodeSaleResponse,
    SaleDetail,
    SaleResponse,
    TotalsResponse
};

const MODEL: ConnectionModel = {
    baudRate: 115_200,
    responseLrc: "excludesStx"
};

const setNormalModeCommand: Command = { payload: "0300", isRepeatable: false };

export class PosIntegrado extends Pos {
    constructor(options: PosOptions = {}) {
        super(MODEL, options);
    }

    async sale(request: SaleRequest): Promise<SaleResponse> {
        return this.requestResponse(saleCommand(request));
    }

    async lastSale(): Promise<SaleResponse> {
        return this.requestResponse(lastSaleCommand);
    }

    async multiCodeSale(
        request: MultiCodeSaleRequest
    ): Promise<MultiCodeSaleResponse> {
        return this.requestResponse(multiCodeSaleCommand(request));
    }

    async multiCodeLastSale(
        options: VoucherOptions = {}
    ): Promise<MultiCodeSaleResponse> {
        return this.requestResponse(multiCodeLastSaleCommand(options));
    }

    async refund(operationNumber: number): Promise<RefundResponse> {
        return this.requestResponse(refundCommand(operationNumber));
    }

    async totals(): Promise<TotalsResponse> {
        return this.requestResponse(totalsCommand);
    }

    async details(options: DetailsOptions = {}): Promise<SaleDetail[]> {
        if (isPrintedOnPos(options)) {
            await this.requestAck(printDetailsCommand);

            return [];
        }

        return this.requestDetails(detailsCommand);
    }

    async multiCodeDetails(
        options: DetailsOptions = {}
    ): Promise<MultiCodeSaleDetail[]> {
        if (isPrintedOnPos(options)) {
            await this.requestAck(printMultiCodeDetailsCommand);

            return [];
        }

        return this.requestDetails(multiCodeDetailsCommand);
    }

    async closeBatch(): Promise<CloseBatchResponse> {
        return this.requestResponse(closeBatchCommand);
    }

    async setNormalMode(): Promise<void> {
        await this.requestAck(setNormalModeCommand);
    }
}
