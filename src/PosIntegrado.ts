import POSBase, { type IntermediateCallback } from "./PosBase";
import { normalizeEmptyField, parseNumber } from "./helpers/fieldParser";

const FUNCTION_CODE_MULTICODE_SALE_REQUEST = "0270";
const FUNCTION_CODE_SALE_REQUEST = "0200";
const CONSECUTIVE_EMPTY_AUTHCODE_LIMIT = 2;
const SUCCESSFUL_RESPONSE_CODE = 0;

type Amount = number | string;
type CommerceCode = number | string | null;

export default class POSIntegrado extends POSBase {
    getBooleanFlag(value: unknown): "1" | "0" {
        return value ? "1" : "0";
    }

    closeDay() {
        return this.send("0500||").then((data) => {
            const chunks = data.split("|");
            const responseCode = parseNumber(chunks[1]);
            return {
                functionCode: normalizeEmptyField(
                    (chunks[0] ?? "").replaceAll(/\D+/g, "")
                ),
                responseCode: responseCode,
                commerceCode: parseNumber(chunks[2]),
                terminalId: normalizeEmptyField(chunks[3]),
                responseMessage: this.getResponseMessage(responseCode),
                success: responseCode === 0,
                rawResponse: normalizeEmptyField(data, false)
            };
        });
    }

    getLastSale() {
        return this.send("0250|").then((data) => {
            try {
                return this.lastSaleResponse(data);
            } catch (e) {
                throw new Error(
                    (e as { getMessage: () => string }).getMessage()
                );
            }
        });
    }

    getTotals() {
        return this.send("0700||").then((data) => {
            const chunks = data.split("|");
            const responseCode = parseNumber(chunks[1]);
            return {
                functionCode: normalizeEmptyField(
                    (chunks[0] ?? "").replaceAll(/\D+/g, "")
                ),
                responseCode: responseCode,
                txCount: parseNumber(chunks[2]),
                txTotal: parseNumber(chunks[3]),
                responseMessage: this.getResponseMessage(responseCode),
                success: responseCode === 0,
                rawResponse: normalizeEmptyField(data, false)
            };
        });
    }

    salesDetail(
        printOnPos: boolean | string = false
    ): Promise<SaleDetail[] | true> {
        return new Promise((resolve, reject) => {
            if (
                typeof printOnPos !== "boolean" &&
                typeof printOnPos !== "string"
            ) {
                reject(new Error("printOnPos must be of type boolean."));
                return;
            }

            const shouldPrint =
                typeof printOnPos === "string"
                    ? printOnPos === "true" || printOnPos === "1"
                    : printOnPos;
            const print = shouldPrint ? "0" : "1";

            if (shouldPrint) {
                this.send(`0260|${print}|`, false)
                    .then(() => resolve(true))
                    .catch(reject);
                return;
            }

            const sales: SaleDetail[] = [];
            let consecutiveEmptyAuthCodes = 0;
            const command = `0260|${print}|`;

            const processDetailResponse = (
                responsePayload: string
            ): boolean => {
                const detail = this.saleDetailResponse(responsePayload);

                if (
                    detail.authorizationCode === "" ||
                    detail.authorizationCode === null
                ) {
                    consecutiveEmptyAuthCodes++;
                } else {
                    consecutiveEmptyAuthCodes = 0;
                    sales.push(detail);
                }

                return (
                    consecutiveEmptyAuthCodes >=
                    CONSECUTIVE_EMPTY_AUTHCODE_LIMIT
                );
            };

            this.send(command, true, processDetailResponse)
                .then(() => {
                    resolve(sales);
                })
                .catch((error: unknown) => {
                    reject(error);
                });
        });
    }

    refund(operationId?: number | string) {
        if (operationId === undefined) {
            throw new Error(
                "Operation ID not provided when calling refund method."
            );
        }

        const truncatedOperationId = operationId.toString().slice(0, 6);
        return this.send(`1200|${truncatedOperationId}|`).then((data) => {
            const chunks = data.split("|");
            const responseCode = parseNumber(chunks[1]);
            return {
                functionCode: normalizeEmptyField(
                    (chunks[0] ?? "").replaceAll(/\D+/g, "")
                ),
                responseCode: responseCode,
                commerceCode: parseNumber(chunks[2]),
                terminalId: normalizeEmptyField(chunks[3]),
                authorizationCode: normalizeEmptyField(
                    (chunks[4] as string).trim()
                ),
                operationId: parseNumber(chunks[5]),
                responseMessage: this.getResponseMessage(responseCode),
                success: responseCode === 0,
                rawResponse: normalizeEmptyField(data, false)
            };
        });
    }

    changeToNormalMode() {
        return this.send("0300", false);
    }

    buildSaleCommand(
        functionCode: string,
        amount: Amount,
        ticket: string,
        sendStatus: boolean,
        sendVoucher: boolean,
        commerceCode: CommerceCode = null
    ): string {
        const statusStr = this.getBooleanFlag(sendStatus);
        const voucherStr = this.getBooleanFlag(sendVoucher);

        let command = `${functionCode}|${amount}|${ticket}||${voucherStr}|${statusStr}`;

        if (functionCode === FUNCTION_CODE_MULTICODE_SALE_REQUEST) {
            const code =
                commerceCode && commerceCode !== "0" ? commerceCode : "";
            command += `|${code}|`;
        }

        return command;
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
            sendStatus,
            sendVoucher
        );
        return this.send(command, true, callback).then((data) => {
            return this.saleResponse(data);
        });
    }

    multicodeSale(
        amount: Amount,
        ticket: string,
        commerceCode: CommerceCode = null,
        sendStatus = false,
        sendVoucher = false,
        callback: IntermediateCallback | null = null
    ) {
        const command = this.buildSaleCommand(
            FUNCTION_CODE_MULTICODE_SALE_REQUEST,
            amount,
            ticket,
            sendStatus,
            sendVoucher,
            commerceCode
        );
        return this.send(command, true, callback).then((data) => {
            return this.multicodeSaleResponse(data);
        });
    }

    saleDetailResponse(payload: string) {
        const chunks = payload.split("|");
        const responseCode = parseNumber(chunks[1]);

        return {
            functionCode: normalizeEmptyField(chunks[0]),
            responseCode: parseNumber(chunks[1]),
            commerceCode: parseNumber(chunks[2]),
            terminalId: normalizeEmptyField(chunks[3]),
            responseMessage: this.getResponseMessage(responseCode),
            success: responseCode === SUCCESSFUL_RESPONSE_CODE,
            ticket: normalizeEmptyField(chunks[4]),
            authorizationCode: normalizeEmptyField(chunks[5]),
            amount: parseNumber(chunks[6]),
            last4Digits: parseNumber(chunks[7]),
            operationNumber: parseNumber(chunks[8]),
            cardType: normalizeEmptyField(chunks[9]),
            accountingDate: normalizeEmptyField(chunks[10]),
            accountNumber: normalizeEmptyField(chunks[11]),
            cardBrand: normalizeEmptyField(chunks[12]),
            realDate: normalizeEmptyField(chunks[13]),
            realTime: normalizeEmptyField(chunks[14]),
            employeeId: parseNumber(chunks[15]),
            tip: parseNumber(chunks[16]),
            installmentsAmount: parseNumber(chunks[17]),
            installmentsNumber: parseNumber(chunks[18]),
            rawResponse: normalizeEmptyField(payload, false)
        };
    }

    saleResponse(payload: string) {
        const chunks = payload.split("|");
        const responseCode = parseNumber(chunks[1]);
        return {
            functionCode: normalizeEmptyField(
                (chunks[0] ?? "").replaceAll(/\D+/g, "")
            ),
            responseCode: responseCode,
            commerceCode: parseNumber(chunks[2]),
            terminalId: normalizeEmptyField(chunks[3]),
            responseMessage: this.getResponseMessage(responseCode),
            success: responseCode === 0,
            ticket: normalizeEmptyField(chunks[4]),
            authorizationCode: normalizeEmptyField(chunks[5]),
            amount: parseNumber(chunks[6]),
            installmentsNumber: parseNumber(chunks[7]),
            installmentsAmount: parseNumber(chunks[8]),
            last4Digits: parseNumber(chunks[9]),
            operationNumber: parseNumber(chunks[10]),
            cardType: normalizeEmptyField(chunks[11]),
            accountingDate: normalizeEmptyField(chunks[12]),
            accountNumber: normalizeEmptyField(chunks[13]),
            cardBrand: normalizeEmptyField(chunks[14]),
            realDate: normalizeEmptyField(chunks[15]),
            realTime: normalizeEmptyField(chunks[16]),
            employeeId: parseNumber(chunks[17]),
            tip: parseNumber(chunks[18]),
            printingField: chunks[19]?.match(/.{1,40}/g) ?? null,
            rawVoucher: normalizeEmptyField(chunks[19], false),
            rawResponse: normalizeEmptyField(payload, false)
        };
    }

    multicodeSaleResponse(payload: string) {
        const chunks = payload.split("|");
        const responseCode = parseNumber(chunks[1]);
        return {
            functionCode: normalizeEmptyField(
                (chunks[0] ?? "").replaceAll(/\D+/g, "")
            ),
            responseCode: responseCode,
            commerceCode: parseNumber(chunks[2]),
            terminalId: normalizeEmptyField(chunks[3]),
            responseMessage: this.getResponseMessage(responseCode),
            success: responseCode === 0,
            ticket: normalizeEmptyField(chunks[4]),
            authorizationCode: normalizeEmptyField(chunks[5]),
            amount: parseNumber(chunks[6]),
            installmentsNumber: parseNumber(chunks[7]),
            installmentsAmount: parseNumber(chunks[8]),
            last4Digits: parseNumber(chunks[9]),
            operationNumber: parseNumber(chunks[10]),
            cardType: normalizeEmptyField(chunks[11]),
            accountingDate: normalizeEmptyField(chunks[12]),
            accountNumber: normalizeEmptyField(chunks[13]),
            cardBrand: normalizeEmptyField(chunks[14]),
            realDate: normalizeEmptyField(chunks[15]),
            realTime: normalizeEmptyField(chunks[16]),
            employeeId: parseNumber(chunks[17]),
            tip: parseNumber(chunks[18]),
            printingField: chunks[19]?.match(/.{1,40}/g) ?? null,
            rawVoucher: normalizeEmptyField(chunks[19], false),
            change: parseNumber(chunks[20]),
            commerceProviderCode: parseNumber(chunks[21]),
            rawResponse: normalizeEmptyField(payload, false)
        };
    }

    lastSaleResponse(payload: string) {
        const chunks = payload.split("|");
        const responseCode = parseNumber(chunks[1]);

        return {
            functionCode: normalizeEmptyField(chunks[0]),
            responseCode: responseCode,
            commerceCode: parseNumber(chunks[2]),
            terminalId: normalizeEmptyField(chunks[3]),
            responseMessage: this.getResponseMessage(responseCode),
            success: responseCode === SUCCESSFUL_RESPONSE_CODE,
            ticket: normalizeEmptyField(chunks[4]),
            authorizationCode: normalizeEmptyField(chunks[5]),
            amount: parseNumber(chunks[6]),
            installmentsNumber: parseNumber(chunks[7]),
            installmentsAmount: parseNumber(chunks[8]),
            last4Digits: parseNumber(chunks[9]),
            operationNumber: parseNumber(chunks[10]),
            cardType: normalizeEmptyField(chunks[11]),
            accountingDate: normalizeEmptyField(chunks[12]),
            accountNumber: normalizeEmptyField(chunks[13]),
            cardBrand: normalizeEmptyField(chunks[14]),
            realDate: normalizeEmptyField(chunks[15]),
            realTime: normalizeEmptyField(chunks[16]),
            employeeId: parseNumber(chunks[17]),
            tip: parseNumber(chunks[18]),
            rawResponse: normalizeEmptyField(payload, false)
        };
    }
}

export type SaleDetail = ReturnType<POSIntegrado["saleDetailResponse"]>;
