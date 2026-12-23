import { describe, expect, it } from "@jest/globals";
import { collectInto, toResponseCode } from "../../support/assertions";
import { setupCharacterization, track } from "../../support/characterization";
import {
    integradoMultiCodeLastSaleRealPosResponse,
    integradoMultiCodeSaleCreditVoucher,
    integradoMultiCodeSaleDebitVoucher,
    integradoMultiCodeSaleRealPosDebitResponse
} from "../../support/fixtures";
import type Transbank from "../../../src/index";
import type { PosSimulator } from "../../support/posSimulator";
import { callUntyped, toRecord } from "../../support/untyped";

const DEBIT_WITHOUT_VOUCHER =
    "0271|00|597029414300|IT750050|ABC123|388892|7000|00||3331|000144|DB|000000|  ********331      |DB|07042026|085628||||0|597029414303|";
const CREDIT_WITHOUT_VOUCHER =
    "0271|00|597029414300|IT750050|ABC123|162529|9000|03|3000|6590|000142|CR|003000|3000000000000000000|VI|07042026|084918||||0|597029414303|";
const CANCELLED = "0271|07|||ABC123||90000|||||||||||||||597029414303|";
const LAST_SALE =
    "0281|00|597029414300|IT750050|abc123|757752|12000|00|0|9480|000135|CR|000000|0000000000000000000|MC|22102025|114016||||0|597012345678|";
const DEBIT_WITH_VOUCHER = `0271|00|597029414300|IT750050|ABC123|708410|8000|00||3331|000143|DB|000000|  ********331      |DB|07042026|085034|||${integradoMultiCodeSaleDebitVoucher}|0|597029414303`;
const CREDIT_WITH_VOUCHER = `0271|00|597029414300|IT750050|ABC123|794160|12000|03|4000|6590|000141|CR|003000|3000000000000000000|VI|06042026|234109|||${integradoMultiCodeSaleCreditVoucher}|0|597029414303`;
const REAL_POS_CREDIT_WITHOUT_VOUCHER =
    "0271|00|597029414300|IT750147|NODE08|235133|10000|03|3334|6590|000154|CR|003000|3000000000000000000|VI|04122026|125051||||0||";
const REAL_POS_CARD_NOT_OPERATED =
    "0271|07|597029414300|IT750147|NODE05||1000|||||||||||||||597029414303|";
const COMMERCE_CODE = 597029414303;
const NOT_RETRANSMITTED_TIMEOUT_MS = 10000;
const ACK_TIMEOUT_MS = 1000;

const { connectIntegrado, disconnect } = setupCharacterization();

const multicodeSale = async (
    args: Parameters<Transbank.POSIntegrado["multicodeSale"]>,
    command: string,
    response: string
) => {
    const { pos, sim } = await connectIntegrado();

    const sale = track(pos.multicodeSale(...args));
    await sim.expectCommand(command);
    await sim.sendAck();
    await sim.sendResponse(response);
    await sim.expectAck();

    expect(sale.state.settled).toBe(true);
    await disconnect(pos);
    await sim.assertNoMoreWrites();

    return sale;
};

const expectRejectedBeforeWriting = async (
    pos: Transbank.POSIntegrado,
    sim: PosSimulator,
    ...args: Parameters<Transbank.POSIntegrado["multicodeSale"]>
): Promise<void> => {
    const sale = track(
        Promise.resolve().then(() => pos.multicodeSale(...args))
    );
    await sim.elapse(0);

    expect(sale.state.settled).toBe(true);
    await expect(sale).rejects.toThrow();
    await sim.assertNoMoreWrites();
};

describe("Integrado characterization - multi code sale - approved debit responses", () => {
    it("parses the approved debit response with voucher", async () => {
        const response = await multicodeSale(
            [8000, "ABC123", COMMERCE_CODE, false, true],
            "0270|8000|ABC123||1|0|597029414303|",
            DEBIT_WITH_VOUCHER
        );

        expect(response).toStrictEqual({
            functionCode: "0271",
            responseCode: 0,
            commerceCode: 597029414300,
            terminalId: "IT750050",
            responseMessage: "Aprobado",
            success: true,
            ticket: "ABC123",
            authorizationCode: "708410",
            amount: 8000,
            installmentsNumber: 0,
            installmentsAmount: null,
            last4Digits: 3331,
            operationNumber: 143,
            cardType: "DB",
            accountingDate: "000000",
            accountNumber: "********331",
            cardBrand: "DB",
            realDate: "07042026",
            realTime: "085034",
            employeeId: null,
            tip: null,
            printingField: integradoMultiCodeSaleDebitVoucher.match(/.{1,40}/g),
            rawVoucher: integradoMultiCodeSaleDebitVoucher,
            change: 0,
            commerceProviderCode: 597029414303,
            rawResponse: DEBIT_WITH_VOUCHER
        });
        expect(response.printingField).toHaveLength(42);
        expect(response.printingField?.[1]).toBe(
            "         VENTA - COPIA COMERCIO         "
        );
        expect(response.printingField?.[14]).toBe(
            "OPERACION: 000143   AUTORIZACION: 708410"
        );
        expect(response.printingField?.[22]).toBe(
            "         VENTA - COPIA CLIENTE          "
        );
    });

    it("parses the approved debit response without voucher", async () => {
        const response = await multicodeSale(
            [7000, "ABC123", COMMERCE_CODE, false, false],
            "0270|7000|ABC123||0|0|597029414303|",
            DEBIT_WITHOUT_VOUCHER
        );

        expect(response.success).toBe(true);
        expect(response.authorizationCode).toBe("388892");
        expect(response.operationNumber).toBe(144);
        expect(response.printingField).toBeNull();
        expect(response.rawVoucher).toBeNull();
        expect(response.change).toBe(0);
        expect(response.commerceProviderCode).toBe(597029414303);
    });
});

describe("Integrado characterization - multi code sale - cancelled and credit responses", () => {
    it("parses the cancelled response", async () => {
        const response = await multicodeSale(
            [90000, "ABC123", COMMERCE_CODE, false, true],
            "0270|90000|ABC123||1|0|597029414303|",
            CANCELLED
        );

        expect(response.responseCode).toBe(7);
        expect(response.success).toBe(false);
        expect(response.responseMessage).toBe(
            "Transacción Cancelada desde el POS"
        );
        expect(response.commerceCode).toBeNull();
        expect(response.terminalId).toBeNull();
        expect(response.ticket).toBe("ABC123");
        expect(response.amount).toBe(90000);
        expect(response.installmentsNumber).toBeNull();
        expect(response.realDate).toBeNull();
        expect(response.realTime).toBeNull();
        expect(response.printingField).toBeNull();
        expect(response.rawVoucher).toBeNull();
        expect(response.change).toBeNull();
        expect(response.commerceProviderCode).toBe(597029414303);
    });

    it("parses the approved credit response with voucher", async () => {
        const response = await multicodeSale(
            [12000, "ABC123", COMMERCE_CODE, false, true],
            "0270|12000|ABC123||1|0|597029414303|",
            CREDIT_WITH_VOUCHER
        );

        expect(response.installmentsNumber).toBe(3);
        expect(response.installmentsAmount).toBe(4000);
        expect(response.accountNumber).toBe("3000000000000000000");
        expect(response.cardBrand).toBe("VI");
        expect(response.realDate).toBe("06042026");
        expect(response.realTime).toBe("234109");
        expect(response.printingField).toHaveLength(46);
        expect(response.printingField?.[1]).toBe(
            "     VENTA CON PIN - COPIA COMERCIO     "
        );
        expect(response.printingField?.[24]).toBe(
            "     VENTA CON PIN - COPIA CLIENTE      "
        );
        expect(response.printingField?.[39]).toBe(
            "OPERACION: 000141   AUTORIZACION: 794160"
        );
        expect(response.commerceProviderCode).toBe(597029414303);
    });

    it("parses the approved credit response without voucher", async () => {
        const response = await multicodeSale(
            [9000, "ABC123", COMMERCE_CODE, false, false],
            "0270|9000|ABC123||0|0|597029414303|",
            CREDIT_WITHOUT_VOUCHER
        );

        expect(response.installmentsNumber).toBe(3);
        expect(response.installmentsAmount).toBe(3000);
        expect(response.printingField).toBeNull();
        expect(response.rawVoucher).toBeNull();
        expect(response.change).toBe(0);
    });

    it("sends an empty commerce code when it is zero", async () => {
        const response = await multicodeSale(
            [12000, "abc123", 0, true, false],
            "0270|12000|abc123||0|1||",
            "0271|07|||abc123||12000|||||||||||||||597012345678|"
        );

        expect(response.responseCode).toBe(7);
        expect(response.commerceProviderCode).toBe(597012345678);
    });
});

describe("Integrado characterization - multi code sale - validation", () => {
    it.failing(
        "rejects tickets without 6 characters before writing",
        async () => {
            const { pos, sim } = await connectIntegrado();

            for (const ticket of ["ABC12", "ABC1234", ""]) {
                await expectRejectedBeforeWriting(
                    pos,
                    sim,
                    1000,
                    ticket,
                    COMMERCE_CODE
                );
            }
        }
    );

    it.failing(
        "rejects an invalid amount and invalid ticket characters before writing",
        async () => {
            const { pos, sim } = await connectIntegrado();

            await expectRejectedBeforeWriting(
                pos,
                sim,
                49,
                "ABC123",
                COMMERCE_CODE
            );
            await expectRejectedBeforeWriting(
                pos,
                sim,
                1000,
                "AB|123",
                COMMERCE_CODE
            );
        }
    );
});

describe("Integrado characterization - multi code sale - protocol", () => {
    it.failing("is not retransmitted without ACK", async () => {
        const { pos, sim } = await connectIntegrado();
        pos.posTimeout = NOT_RETRANSMITTED_TIMEOUT_MS;

        const sale = track(
            pos.multicodeSale(8000, "ABC123", COMMERCE_CODE, false, false)
        );
        await sim.expectCommand("0270|8000|ABC123||0|0|597029414303|");
        await sim.assertNoWriteWithin(NOT_RETRANSMITTED_TIMEOUT_MS - 1000);
        expect(sale.state.settled).toBe(false);
        await sim.elapse(1000);

        await expect(sale).rejects.toThrow();
    });

    it("publishes intermediates", async () => {
        const { sim, pos } = await connectIntegrado();
        const intermediates: Transbank.IntermediateResponse[] = [];

        const sale = track(
            pos.multicodeSale(
                7000,
                "ABC123",
                COMMERCE_CODE,
                true,
                false,
                collectInto(intermediates)
            )
        );
        await sim.expectCommand("0270|7000|ABC123||0|1|597029414303|");
        await sim.sendAck();

        for (const payload of ["0900|78|", "0900|81|", "0900|82|"]) {
            await sim.sendResponse(payload);
        }

        await sim.sendResponse(DEBIT_WITHOUT_VOUCHER);
        await sim.expectAck();

        expect((await sale).success).toBe(true);
        expect(intermediates.map(toResponseCode)).toStrictEqual([78, 81, 82]);
    });
});

describe("Integrado characterization - multi code sale - last sale", () => {
    it.failing(
        "multi code last sale sends the expected command and parses the response",
        async () => {
            const { pos, sim } = await connectIntegrado();

            const lastSale = track(
                Promise.resolve(callUntyped(pos, "multicodeLastSale", false))
            );
            await sim.expectCommand("0280|0");
            await sim.sendAck();
            await sim.sendResponse(LAST_SALE);
            await sim.expectAck();

            const response = toRecord(await lastSale);
            expect(response.functionCode).toBe("0281");
            expect(response.success).toBe(true);
            expect(response.commerceCode).toBe(597029414300);
            expect(response.cardBrand).toBe("MC");
            expect(response.rawVoucher).toBeNull();
            expect(response.change).toBe(0);
            expect(response.commerceProviderCode).toBe(597012345678);
            await disconnect(pos);
            await sim.assertNoMoreWrites();
        }
    );

    it.failing(
        "multi code last sale requests and parses the voucher",
        async () => {
            const voucher = `${"A".repeat(40)}${"B".repeat(40)}`;
            const payload = `0281|00|597029414300|IT750050|abc123|757752|12000|03|3334|9480|000135|CR|22102025|0000000000000000000|MC|22102025|114016|7|500|${voucher}|0|597012345678`;
            const { pos, sim } = await connectIntegrado();

            const lastSale = track(
                Promise.resolve(callUntyped(pos, "multicodeLastSale", true))
            );
            await sim.expectCommand("0280|1");
            await sim.sendAck();
            await sim.sendResponse(payload);
            await sim.expectAck();

            const response = toRecord(await lastSale);
            expect(response.rawVoucher).toBe(voucher);
            expect(response.employeeId).toBe(7);
            expect(response.tip).toBe(500);
            expect(response.commerceProviderCode).toBe(597012345678);
        }
    );

    it.failing(
        "multi code last sale is retransmitted when the POS does not ACK",
        async () => {
            const { pos, sim } = await connectIntegrado();

            const lastSale = track(
                Promise.resolve(callUntyped(pos, "multicodeLastSale", false))
            );
            await sim.expectCommand("0280|0");
            await sim.elapse(ACK_TIMEOUT_MS);
            await sim.expectCommand("0280|0");
            await sim.sendAck();
            await sim.sendResponse(LAST_SALE);
            await sim.expectAck();

            expect(toRecord(await lastSale).success).toBe(true);
        }
    );
});

describe("Integrado characterization - multi code sale - real POS responses", () => {
    it("parses the real POS debit response without provider code", async () => {
        const response = await multicodeSale(
            [1000, "NODE05", COMMERCE_CODE, true, true],
            "0270|1000|NODE05||1|1|597029414303|",
            integradoMultiCodeSaleRealPosDebitResponse
        );

        expect(response.success).toBe(true);
        expect(response.terminalId).toBe("IT750147");
        expect(response.authorizationCode).toBe("549768");
        expect(response.operationNumber).toBe(151);
        expect(response.accountNumber).toBeNull();
        expect(response.printingField).toHaveLength(46);
        expect(response.change).toBe(0);
        expect(response.commerceProviderCode).toBeNull();
    });

    it("parses the real POS credit response without voucher", async () => {
        const response = await multicodeSale(
            [10000, "NODE08", COMMERCE_CODE, true, false],
            "0270|10000|NODE08||0|1|597029414303|",
            REAL_POS_CREDIT_WITHOUT_VOUCHER
        );

        expect(response.installmentsNumber).toBe(3);
        expect(response.installmentsAmount).toBe(3334);
        expect(response.printingField).toBeNull();
        expect(response.rawVoucher).toBeNull();
        expect(response.change).toBe(0);
        expect(response.commerceProviderCode).toBeNull();
    });

    it("returns the real POS cancellation when the card is not operated", async () => {
        const response = await multicodeSale(
            [1000, "NODE05", COMMERCE_CODE, true, true],
            "0270|1000|NODE05||1|1|597029414303|",
            REAL_POS_CARD_NOT_OPERATED
        );

        expect(response.responseCode).toBe(7);
        expect(response.success).toBe(false);
        expect(response.authorizationCode).toBeNull();
        expect(response.change).toBeNull();
        expect(response.commerceProviderCode).toBe(597029414303);
    });
});

describe("Integrado characterization - multi code sale - real POS last sale", () => {
    it.failing(
        "multi code last sale parses the real POS response with duplicate voucher",
        async () => {
            const { pos, sim } = await connectIntegrado();

            const lastSale = track(
                Promise.resolve(callUntyped(pos, "multicodeLastSale", true))
            );
            await sim.expectCommand("0280|1");
            await sim.sendAck();
            await sim.sendResponse(integradoMultiCodeLastSaleRealPosResponse);
            await sim.expectAck();

            const response = toRecord(await lastSale);
            expect(response.functionCode).toBe("0281");
            expect(response.ticket).toBe("NODE08");
            expect(response.printingField).toHaveLength(58);
            expect(response).toHaveProperty(
                ["printingField", "10"],
                "          ***  DUPLICADO  ***           "
            );
            expect(response.change).toBe(0);
            expect(response.commerceProviderCode).toBeNull();
        }
    );
});
