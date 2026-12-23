import POSBase, { type IntermediateCallback } from "./PosBase";
import { normalizeEmptyField, parseNumber } from "./helpers/fieldParser";
import {
    parseCardFields,
    parseFunctionCode,
    parseVoucher
} from "./helpers/responseFields";

const FUNCTION_CODE_SALE_REQUEST = "0200";
const FUNCTION_CODE_MULTICODE_SALE_REQUEST = "0270";
const SUCCESSFUL_INITIALIZATION_CODE = 90;

type Amount = number | string;
type CommerceCode = number | string | null;

export default class POSAutoservicio extends POSBase {
    getBooleanFlag(value: unknown): "1" | "0" {
        return value ? "1" : "0";
    }

    buildSaleCommand(
        functionCode: string,
        amount: Amount,
        ticket: string,
        sendVoucher: boolean,
        sendStatus: boolean,
        commerceCode: CommerceCode = null
    ): string {
        const statusStr = this.getBooleanFlag(sendStatus);
        const voucherStr = this.getBooleanFlag(sendVoucher);

        if (functionCode === FUNCTION_CODE_MULTICODE_SALE_REQUEST) {
            const code = commerceCode || "0";

            return `${functionCode}|${amount}|${ticket}|${voucherStr}|${statusStr}|${code}`;
        }

        return `${functionCode}|${amount}|${ticket}|${voucherStr}|${statusStr}`;
    }

    sale(
        amount: Amount,
        ticket: string,
        sendStatus = false,
        sendVoucher = false,
        callback: IntermediateCallback | null = null
    ) {
        const command = this.buildSaleCommand(
            FUNCTION_CODE_SALE_REQUEST,
            amount,
            ticket,
            sendVoucher,
            sendStatus
        );

        return this.send(command, true, callback).then((data) => {
            return this.saleResponse(data);
        });
    }

    multicodeSale(
        amount: Amount,
        ticket: string,
        commerceCode: CommerceCode,
        sendVoucher = false,
        sendStatus = false,
        callback: IntermediateCallback | null = null
    ) {
        const command = this.buildSaleCommand(
            FUNCTION_CODE_MULTICODE_SALE_REQUEST,
            amount,
            ticket,
            sendVoucher,
            sendStatus,
            commerceCode
        );

        return this.send(command, true, callback).then((data) => {
            return this.multicodeSaleResponse(data);
        });
    }

    getLastSale(sendVoucher = false) {
        const voucher = sendVoucher ? "1" : "0";

        return this.send(`0250|${voucher}`).then((data) => {
            try {
                return this.saleResponse(data);
            } catch (e) {
                throw new Error(
                    (e as { getMessage: () => string }).getMessage()
                );
            }
        });
    }

    refund() {
        return this.send(`1200`).then((data) => {
            const chunks = data.split("|");
            const responseCode = parseNumber(chunks[1]);

            return {
                functionCode: parseFunctionCode(chunks),
                responseCode: responseCode,
                commerceCode: parseNumber(chunks[2]),
                terminalId: normalizeEmptyField(chunks[3]),
                authorizationCode: normalizeEmptyField(
                    (chunks[4] as string).trim()
                ),
                operationId: normalizeEmptyField(chunks[5]),
                responseMessage: this.getResponseMessage(responseCode),
                success: responseCode === 0,
                rawResponse: normalizeEmptyField(data, false)
            };
        });
    }

    closeDay(sendVoucher = false) {
        const voucher = sendVoucher ? "1" : "0";

        return this.send(`0500|${voucher}`).then((data) => {
            const chunks = data.split("|");
            const responseCode = parseNumber(chunks[1]);

            return {
                functionCode: normalizeEmptyField(chunks[0]),
                responseCode: responseCode,
                commerceCode: parseNumber(chunks[2]),
                terminalId: normalizeEmptyField(chunks[3]),
                printingField: chunks[4]?.match(/.{1,40}/g),
                rawVoucher: normalizeEmptyField(chunks[4], false),
                responseMessage: this.getResponseMessage(responseCode),
                success: responseCode === 0,
                rawResponse: normalizeEmptyField(data, false)
            };
        });
    }

    initialization() {
        return this.send("0070", false);
    }

    initializationResponse() {
        return this.send("0080").then((data) => {
            const chunks = data.split("|");
            const responseCode = parseNumber(chunks[1]);

            return {
                functionCode: normalizeEmptyField(chunks[0]),
                responseCode: responseCode,
                transactionDate: normalizeEmptyField(chunks[2]),
                transactionTime: normalizeEmptyField(chunks[3]),
                responseMessage: this.getResponseMessage(responseCode),
                success: responseCode === SUCCESSFUL_INITIALIZATION_CODE,
                rawResponse: normalizeEmptyField(data, false)
            };
        });
    }

    saleResponse(payload: string) {
        const chunks = payload.split("|");
        const responseCode = parseNumber(chunks[1]);

        return {
            functionCode: parseFunctionCode(chunks),
            responseCode: responseCode,
            responseMessage: this.getResponseMessage(responseCode),
            commerceCode: parseNumber(chunks[2]),
            terminalId: normalizeEmptyField(chunks[3]),
            success: responseCode === 0,
            ...parseCardFields(chunks),
            ...this.voucherFields(chunks, 15),
            rawResponse: normalizeEmptyField(payload, false)
        };
    }

    multicodeSaleResponse(payload: string) {
        const chunks = payload.split("|");
        const responseCode = parseNumber(chunks[1]);

        return {
            functionCode: parseFunctionCode(chunks),
            responseCode: responseCode,
            responseMessage: this.getResponseMessage(responseCode),
            success: responseCode === 0,
            commerceCode: parseNumber(chunks[2]),
            terminalId: normalizeEmptyField(chunks[3]),
            ...parseCardFields(chunks),
            commerceProviderCode: parseNumber(chunks[15]),
            ...this.voucherFields(chunks, 16),
            rawResponse: normalizeEmptyField(payload, false)
        };
    }

    private voucherFields(chunks: readonly string[], index: number) {
        return {
            ...parseVoucher(chunks, index),
            installmentsType: parseNumber(chunks[index + 1]),
            installmentsNumber: parseNumber(chunks[index + 2]),
            installmentsAmount: parseNumber(chunks[index + 3]),
            installmentsTypeDescription: normalizeEmptyField(chunks[index + 4])
        };
    }
}
