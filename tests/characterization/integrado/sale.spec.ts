import { describe, expect, it } from "@jest/globals";
import {
    collectInto,
    hasVoucherWidth,
    toResponseCode
} from "../../support/assertions";
import { setupCharacterization, track } from "../../support/characterization";
import {
    buildFrameWithInvalidLrc,
    buildIntegradoResponseFrame
} from "../../support/frames";
import {
    integradoI26SaleRealPosDebitResponse,
    integradoSaleRealPosCreditResponse,
    integradoSaleRealPosDebitResponse
} from "../../support/fixtures";
import type Transbank from "../../../src/index";
import type { PosSimulator } from "../../support/posSimulator";
import type { Tracked } from "../../support/characterization";

const VOUCHER_LINE_ONE = "1234567890123456789012345678901234567890";
const VOUCHER_LINE_TWO = "ABCDEFGHIJABCDEFGHIJABCDEFGHIJABCDEFGHIJ";
const DEBIT_RESPONSE =
    "0210|00|597029414300|IT750050|ABC123|925171|1200|00|0|3331|000072|DB|000000|0000000000000000331|P|16032026|120653||||";
const CANCELLED_RESPONSE = "0210|07|||ABC||10001||||||||||||||";
const LAST_SALE_RESPONSE =
    "0260|00|597029414300|IT750050|abc123|757752|12000|00|0|9480|000135|CR|000000|0000000000000000000|MC|22102025|114016||||";

const REAL_POS_DEBIT_WITHOUT_VOUCHER =
    "0210|00|597029414300|IT750147|NODE02|203517|1000|00||3331|000148|DB|000091|                   |DB|04122026|123624||||";
const REAL_POS_CREDIT_WITHOUT_VOUCHER =
    "0210|00|597029414300|IT750147|NODE04|481879|10000|06|1670|6590|000150|CR|006000|3000000000000000000|VI|04122026|123803||||";
const REAL_POS_LAST_SALE =
    "0260|00|597029414300|IT750147|NODE04|481879|10000|06|1670|6590|000150|CR|006000|3000000000000000000|VI|04122026|123803||||";
const REAL_POS_TICKET_TOO_LONG = "0210|70||||||||||||||||||";
const REAL_POS_CARD_NOT_OPERATED = "0210|11|||NODE01||1000||||||||||||||";
const I26_REAL_POS_CARD_NOT_OPERATED =
    "0210|07|597029414300|IT750147|RUS26D||1000||||||||||||||";

const legacySaleCommand = (
    amount: number,
    ticket: string,
    voucher: number,
    status: number
): string => `0200|${amount}|${ticket}||${voucher}|${status}`;

const creditWithVoucher = (voucher: string): string =>
    `0210|00|597029414300|IT750050|abc123|757752|12000|03|3334|9480|000135|CR|22102025|0000000000000000000|MC|22102025|114016|7|500|${voucher}`;

const { connectIntegrado, disconnect } = setupCharacterization();

const runSale = async (
    args: Parameters<Transbank.POSIntegrado["sale"]>,
    command: string,
    response: string
) => {
    const { pos, sim } = await connectIntegrado();
    const sale = track(pos.sale(...args));
    await sim.expectCommand(command);
    await sim.sendAck();
    await sim.sendResponse(response);
    await sim.expectAck();
    const result = await sale;
    await disconnect(pos);
    await sim.assertNoMoreWrites();

    return result;
};

const realPosArgs = (
    amount: number,
    ticket: string,
    voucher: boolean
): [number, string, boolean, boolean] => [amount, ticket, true, voucher];

const attemptSale = async (
    sim: PosSimulator,
    pos: Transbank.POSIntegrado,
    amount: number,
    ticket: string
) => {
    const attempt = track(
        Promise.resolve().then(() => pos.sale(amount, ticket))
    );
    await sim.elapse(0);

    return { attempt };
};

const expectRejectedWithoutWrites = async (
    sim: PosSimulator,
    attempt: Tracked<unknown>
): Promise<void> => {
    expect(attempt.state.settled).toBe(true);
    expect(attempt.state.error).toBeInstanceOf(Error);
    await sim.assertNoMoreWrites();
};

const isIntermediateFrame = (
    message: Transbank.IntermediateResponse
): boolean => message.rawResponse?.startsWith("0900|") === true;

describe("Integrado characterization - sale - command", () => {
    it.failing("sends the sale command with a trailing pipe", async () => {
        const { pos, sim } = await connectIntegrado();

        void track(pos.sale(1200, "ABC123", true, true));

        await sim.expectCommand("0200|1200|ABC123||1|1|");
    });

    it("sends the expected command and parses the cancelled response", async () => {
        const response = await runSale(
            [10001, "ABC"],
            legacySaleCommand(10001, "ABC", 0, 0),
            CANCELLED_RESPONSE
        );

        expect(response.functionCode).toBe("0210");
        expect(response.responseCode).toBe(7);
        expect(response.success).toBe(false);
        expect(response.ticket).toBe("ABC");
        expect(response.amount).toBe(10001);
        expect(response.commerceCode).toBeNull();
        expect(response.authorizationCode).toBeNull();
        expect(response.printingField).toBeNull();
        expect(response.rawVoucher).toBeNull();
    });

    it("sends the voucher and status flags", async () => {
        const response = await runSale(
            [1200, "ABC123", true, true],
            legacySaleCommand(1200, "ABC123", 1, 1),
            DEBIT_RESPONSE
        );

        expect(response.success).toBe(true);
    });
});

describe("Integrado characterization - sale - approved responses", () => {
    it("parses the approved debit response", async () => {
        const response = await runSale(
            [1200, "ABC123"],
            legacySaleCommand(1200, "ABC123", 0, 0),
            DEBIT_RESPONSE
        );

        expect(response).toStrictEqual({
            functionCode: "0210",
            responseCode: 0,
            commerceCode: 597029414300,
            terminalId: "IT750050",
            responseMessage: "Aprobado",
            success: true,
            ticket: "ABC123",
            authorizationCode: "925171",
            amount: 1200,
            installmentsNumber: 0,
            installmentsAmount: 0,
            last4Digits: 3331,
            operationNumber: 72,
            cardType: "DB",
            accountingDate: "000000",
            accountNumber: "0000000000000000331",
            cardBrand: "P",
            realDate: "16032026",
            realTime: "120653",
            employeeId: null,
            tip: null,
            printingField: null,
            rawVoucher: null,
            rawResponse: DEBIT_RESPONSE
        });
    });

    it("parses installments and the voucher", async () => {
        const voucher = `${VOUCHER_LINE_ONE}${VOUCHER_LINE_TWO}`;

        const response = await runSale(
            [12000, "abc123"],
            legacySaleCommand(12000, "abc123", 0, 0),
            creditWithVoucher(voucher)
        );

        expect(response.installmentsNumber).toBe(3);
        expect(response.installmentsAmount).toBe(3334);
        expect(response.last4Digits).toBe(9480);
        expect(response.operationNumber).toBe(135);
        expect(response.accountingDate).toBe("22102025");
        expect(response.cardBrand).toBe("MC");
        expect(response.employeeId).toBe(7);
        expect(response.tip).toBe(500);
        expect(response.rawVoucher).toBe(voucher);
        expect(response.printingField).toStrictEqual([
            VOUCHER_LINE_ONE,
            VOUCHER_LINE_TWO
        ]);
    });

    it("keeps the voucher text when its length is not a multiple of 40", async () => {
        const response = await runSale(
            [12000, "abc123"],
            legacySaleCommand(12000, "abc123", 0, 0),
            creditWithVoucher("INVALID")
        );

        expect(response.rawVoucher).toBe("INVALID");
        expect(response.printingField).toStrictEqual(["INVALID"]);
    });
});

describe("Integrado characterization - sale - validation", () => {
    it.failing("rejects amounts below 50 before writing", async () => {
        const { pos, sim } = await connectIntegrado();

        const { attempt } = await attemptSale(sim, pos, 30, "TICKET123");

        await expectRejectedWithoutWrites(sim, attempt);
    });

    it.failing("rejects amounts above 999,999,999 before writing", async () => {
        const { pos, sim } = await connectIntegrado();

        const { attempt } = await attemptSale(sim, pos, 1000000000, "ABC");

        await expectRejectedWithoutWrites(sim, attempt);
    });

    it.failing(
        "rejects ticket characters that break the frame before writing",
        async () => {
            const { pos, sim } = await connectIntegrado();

            const { attempt } = await attemptSale(sim, pos, 1000, "AB|C");

            await expectRejectedWithoutWrites(sim, attempt);
        }
    );

    it.failing(
        "rejects tickets longer than 6 characters before writing",
        async () => {
            const { pos, sim } = await connectIntegrado();

            const { attempt: tooLong } = await attemptSale(
                sim,
                pos,
                1000,
                "A".repeat(7)
            );
            await expectRejectedWithoutWrites(sim, tooLong);

            const { attempt: accepted } = await attemptSale(
                sim,
                pos,
                1000,
                "A".repeat(6)
            );
            expect(accepted.state.settled).toBe(false);
            await sim.expectCommand(legacySaleCommand(1000, "AAAAAA", 0, 0));
        }
    );
});

describe("Integrado characterization - sale - intermediate messages", () => {
    it.failing(
        "raises intermediates in order before the final response",
        async () => {
            const { pos, sim } = await connectIntegrado();
            const received: Transbank.IntermediateResponse[] = [];

            const sale = track(
                pos.sale(1200, "ABC123", true, true, collectInto(received))
            );
            await sim.expectCommand(legacySaleCommand(1200, "ABC123", 1, 1));
            await sim.sendAck();

            for (const payload of [
                "0900|84",
                "0900|83",
                "0900|81",
                "0900|82"
            ]) {
                await sim.sendResponse(payload);
            }

            await sim.sendResponse(DEBIT_RESPONSE);
            await sim.expectAck();

            expect((await sale).success).toBe(true);
            expect(received.map(toResponseCode)).toStrictEqual([
                84, 83, 81, 82
            ]);
            expect(received[0]?.responseMessage).toBe("Opere tarjeta");
            expect(received.every(isIntermediateFrame)).toBe(true);
            await disconnect(pos);
            await sim.assertNoMoreWrites();
        }
    );

    it.failing("skips unreadable intermediates and completes", async () => {
        const { pos, sim } = await connectIntegrado();
        const received: Transbank.IntermediateResponse[] = [];

        const sale = track(
            pos.sale(1200, "ABC123", true, false, collectInto(received))
        );
        await sim.expectCommand(legacySaleCommand(1200, "ABC123", 0, 1));
        await sim.sendAck();

        for (const payload of ["0900|84", "0900|", "0900|abc", "0900|82"]) {
            await sim.sendResponse(payload);
        }

        await sim.sendResponse(DEBIT_RESPONSE);
        await sim.expectAck();

        expect((await sale).success).toBe(true);
        expect(received.map(toResponseCode)).toStrictEqual([84, 82]);
    });
});

describe("Integrado characterization - sale - protocol", () => {
    it.failing(
        "sends NACK and keeps waiting when the response LRC is invalid",
        async () => {
            const { pos, sim } = await connectIntegrado();

            const sale = track(pos.sale(1200, "ABC123"));
            await sim.expectCommand(legacySaleCommand(1200, "ABC123", 0, 0));
            await sim.sendAck();
            await sim.sendBytes(buildFrameWithInvalidLrc(DEBIT_RESPONSE));
            await sim.expectNack();
            await sim.sendResponse(DEBIT_RESPONSE);
            await sim.expectAck();

            expect((await sale).success).toBe(true);
        }
    );

    it.failing(
        "does not ACK until a fragmented response is complete",
        async () => {
            const { pos, sim } = await connectIntegrado();
            const frame = buildIntegradoResponseFrame(DEBIT_RESPONSE);

            const sale = track(pos.sale(1200, "ABC123"));
            await sim.expectCommand(legacySaleCommand(1200, "ABC123", 0, 0));
            await sim.sendAck();
            await sim.sendFragmented(frame, 1000);

            expect((await sale).success).toBe(true);
        }
    );

    it.failing("is not retransmitted without ACK", async () => {
        const { pos, sim } = await connectIntegrado();
        pos.posTimeout = 10000;

        const sale = track(pos.sale(1200, "ABC123"));
        await sim.expectCommand(legacySaleCommand(1200, "ABC123", 0, 0));
        await sim.assertNoWriteWithin(9000);
        expect(sale.state.settled).toBe(false);
        await sim.elapse(1000);

        await expect(sale).rejects.toThrow();
    });
});

describe("Integrado characterization - sale - last sale", () => {
    it("last sale sends the expected command and parses the response", async () => {
        const { pos, sim } = await connectIntegrado();

        const lastSale = track(pos.getLastSale());
        await sim.expectCommand("0250|");
        await sim.sendAck();
        await sim.sendResponse(LAST_SALE_RESPONSE);
        await sim.expectAck();

        await expect(lastSale).resolves.toStrictEqual({
            functionCode: "0260",
            responseCode: 0,
            commerceCode: 597029414300,
            terminalId: "IT750050",
            responseMessage: "Aprobado",
            success: true,
            ticket: "abc123",
            authorizationCode: "757752",
            amount: 12000,
            installmentsNumber: 0,
            installmentsAmount: 0,
            last4Digits: 9480,
            operationNumber: 135,
            cardType: "CR",
            accountingDate: "000000",
            accountNumber: "0000000000000000000",
            cardBrand: "MC",
            realDate: "22102025",
            realTime: "114016",
            employeeId: null,
            tip: null,
            rawResponse: LAST_SALE_RESPONSE
        });
        await disconnect(pos);
        await sim.assertNoMoreWrites();
    });

    it("last sale returns an unsuccessful response when there is no sale", async () => {
        const { pos, sim } = await connectIntegrado();

        const lastSale = track(pos.getLastSale());
        await sim.expectCommand("0250|");
        await sim.sendAck();
        await sim.sendResponse("0260|11|||||||||||||||||||");
        await sim.expectAck();

        const response = await lastSale;
        expect(response.responseCode).toBe(11);
        expect(response.success).toBe(false);
        expect(response.amount).toBeNull();
    });

    it.failing(
        "last sale is retransmitted when the POS does not ACK",
        async () => {
            const { pos, sim } = await connectIntegrado();

            const lastSale = track(pos.getLastSale());
            await sim.expectCommand("0250|");
            await sim.elapse(1000);
            await sim.expectCommand("0250|");
            await sim.sendAck();
            await sim.sendResponse(LAST_SALE_RESPONSE);
            await sim.expectAck();

            expect((await lastSale).success).toBe(true);
        }
    );
});

describe("Integrado characterization - sale - real POS approved responses", () => {
    it("parses the real POS debit response with voucher", async () => {
        const response = await runSale(
            realPosArgs(1000, "NODE01", true),
            legacySaleCommand(1000, "NODE01", 1, 1),
            integradoSaleRealPosDebitResponse
        );

        expect(response.success).toBe(true);
        expect(response.ticket).toBe("NODE01");
        expect(response.authorizationCode).toBe("777119");
        expect(response.amount).toBe(1000);
        expect(response.installmentsNumber).toBe(0);
        expect(response.installmentsAmount).toBeNull();
        expect(response.last4Digits).toBe(3331);
        expect(response.operationNumber).toBe(147);
        expect(response.cardType).toBe("DB");
        expect(response.accountingDate).toBe("000091");
        expect(response.accountNumber).toBeNull();
        expect(response.cardBrand).toBe("DB");
        expect(response.realDate).toBe("04122026");
        expect(response.realTime).toBe("123535");
        const lines = response.printingField;
        expect(lines).toHaveLength(46);
        expect(lines?.[1]).toBe("         VENTA - COPIA COMERCIO         ");
        expect(lines?.[24]).toBe("         VENTA - COPIA CLIENTE          ");
        expect(lines?.every(hasVoucherWidth)).toBe(true);
    });

    it("parses the real POS credit response with voucher", async () => {
        const response = await runSale(
            realPosArgs(10000, "NODE03", true),
            legacySaleCommand(10000, "NODE03", 1, 1),
            integradoSaleRealPosCreditResponse
        );

        expect(response.success).toBe(true);
        expect(response.installmentsNumber).toBe(3);
        expect(response.installmentsAmount).toBe(3334);
        expect(response.last4Digits).toBe(6590);
        expect(response.accountNumber).toBe("3000000000000000000");
        expect(response.cardBrand).toBe("VI");
        expect(response.printingField).toHaveLength(50);
    });

    it("parses the real POS debit response without voucher", async () => {
        const response = await runSale(
            realPosArgs(1000, "NODE02", false),
            legacySaleCommand(1000, "NODE02", 0, 1),
            REAL_POS_DEBIT_WITHOUT_VOUCHER
        );

        expect(response.success).toBe(true);
        expect(response.operationNumber).toBe(148);
        expect(response.printingField).toBeNull();
        expect(response.rawVoucher).toBeNull();
    });

    it("parses the real POS credit response without voucher", async () => {
        const response = await runSale(
            realPosArgs(10000, "NODE04", false),
            legacySaleCommand(10000, "NODE04", 0, 1),
            REAL_POS_CREDIT_WITHOUT_VOUCHER
        );

        expect(response.installmentsNumber).toBe(6);
        expect(response.installmentsAmount).toBe(1670);
        expect(response.accountingDate).toBe("006000");
        expect(response.printingField).toBeNull();
        expect(response.rawVoucher).toBeNull();
    });
});

describe("Integrado characterization - sale - real POS rejections and last sale", () => {
    it("returns real POS rejections as unsuccessful responses", async () => {
        const rejections: [number, string, string][] = [
            [
                70,
                REAL_POS_TICKET_TOO_LONG,
                "Error de formato Campo de Boleta MAX 6"
            ],
            [11, REAL_POS_CARD_NOT_OPERATED, "No existe venta"]
        ];

        for (const [code, payload, message] of rejections) {
            const response = await runSale(
                realPosArgs(1000, "NODE01", true),
                legacySaleCommand(1000, "NODE01", 1, 1),
                payload
            );

            expect(response.responseCode).toBe(code);
            expect(response.success).toBe(false);
            expect(response.responseMessage).toBe(message);
        }
    });

    it("last sale parses the real POS response", async () => {
        const { pos, sim } = await connectIntegrado();

        const lastSale = track(pos.getLastSale());
        await sim.expectCommand("0250|");
        await sim.sendAck();
        await sim.sendResponse(REAL_POS_LAST_SALE);
        await sim.expectAck();

        const response = await lastSale;
        expect(response.functionCode).toBe("0260");
        expect(response.ticket).toBe("NODE04");
        expect(response.authorizationCode).toBe("481879");
        expect(response.installmentsNumber).toBe(6);
    });
});

describe("Integrado characterization - sale - real POS intermediates and signature", () => {
    it("publishes the real POS credit intermediates in order", async () => {
        const { pos, sim } = await connectIntegrado();
        const received: Transbank.IntermediateResponse[] = [];

        const sale = track(
            pos.sale(10000, "NODE04", true, false, collectInto(received))
        );
        await sim.expectCommand(legacySaleCommand(10000, "NODE04", 0, 1));
        await sim.sendAck();

        for (const payload of [
            "0900|78|",
            "0900|80|",
            "0900|79|",
            "0900|81|",
            "0900|82|"
        ]) {
            await sim.sendResponse(payload);
        }

        await sim.sendResponse(REAL_POS_CREDIT_WITHOUT_VOUCHER);
        await sim.expectAck();

        expect((await sale).success).toBe(true);
        expect(received.map(toResponseCode)).toStrictEqual([
            78, 80, 79, 81, 82
        ]);
    });

    it("parses the real POS debit voucher with the signature block", async () => {
        const response = await runSale(
            realPosArgs(1000, "RUS26A", true),
            legacySaleCommand(1000, "RUS26A", 1, 1),
            integradoI26SaleRealPosDebitResponse
        );

        expect(response.success).toBe(true);
        expect(response.operationNumber).toBe(158);
        const lines = response.printingField;
        expect(lines).toHaveLength(52);
        expect(lines?.[8]).toBe("     597029414300-IT750147-I26.4A1      ");
        expect(lines?.[18]).toBe("FIRMA:__________________________________");
        expect(lines?.[20]).toBe("SR(A) PRUEBAS/DEBITO003                 ");
    });

    it("returns the real POS cancellation with commerce when the card is not operated", async () => {
        const response = await runSale(
            realPosArgs(1000, "RUS26D", true),
            legacySaleCommand(1000, "RUS26D", 1, 1),
            I26_REAL_POS_CARD_NOT_OPERATED
        );

        expect(response.responseCode).toBe(7);
        expect(response.success).toBe(false);
        expect(response.commerceCode).toBe(597029414300);
        expect(response.terminalId).toBe("IT750147");
        expect(response.authorizationCode).toBeNull();
        expect(response.amount).toBe(1000);
    });
});
