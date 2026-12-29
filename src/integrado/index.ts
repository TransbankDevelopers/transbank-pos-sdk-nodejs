import type { Command } from "../command";
import type { ConnectionModel } from "../connection";
import { Pos } from "../pos";
import type { PosOptions } from "../pos";
import { closeBatchCommand } from "./closeBatch";
import type { CloseBatchResponse } from "./closeBatch";
import {
    detailsCommand,
    isPrintedOnPos,
    multiCodeDetailsCommand,
    printDetailsCommand,
    printMultiCodeDetailsCommand
} from "./details";
import type {
    DetailsOptions,
    MultiCodeSaleDetail,
    SaleDetail
} from "./details";
import {
    multiCodeLastSaleCommand,
    multiCodeSaleCommand
} from "./multiCodeSale";
import type {
    MultiCodeLastSaleOptions,
    MultiCodeSaleRequest,
    MultiCodeSaleResponse
} from "./multiCodeSale";
import { refundCommand } from "./refund";
import type { RefundResponse } from "./refund";
import { lastSaleCommand, saleCommand } from "./sale";
import type { SaleRequest, SaleResponse } from "./sale";
import { totalsCommand } from "./totals";
import type { TotalsResponse } from "./totals";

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
        options: MultiCodeLastSaleOptions = {}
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
