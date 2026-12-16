const {
    setupCharacterization,
    track
} = require("../../support/characterization");
const {
    buildFrameWithInvalidLrc,
    buildResponseFrame
} = require("../../support/frames");
const {
    saleCreditVoucher,
    saleDebitVoucher,
    saleRealPosCreditResponse,
    saleRealPosDebitResponse
} = require("../../support/fixtures");

const DEBIT_WITHOUT_VOUCHER =
    "0210|00|597029414300|IM750164|123456|700527|1000|3331|56|DB|00-00-00|331|P |18032026|123307";
const CREDIT_WITHOUT_VOUCHER =
    "0210|00|597029414300|IM750164|123456|776549|10000|6590|58|CR|||VI|18032026|123506||03|03|3334|CUOTAS SIN INTERES";

const debitWithVoucher = () =>
    `0210|00|597029414300|IM750164|123456|547545|1000|3331|55|DB|00-00-00|331|P |18032026|123230|${saleDebitVoucher}`;

const creditWithVoucher = () =>
    `0210|00|597029414300|IM750164|123456|316557|10000|6590|57|CR|||VI|18032026|123429|${saleCreditVoucher}|03|03|3334|CUOTAS SIN INTERES`;

const debitWithRawVoucher = (voucher) =>
    `0210|00|597029414300|IM750164|123456|547545|1000|3331|55|DB|00-00-00|331|P |18032026|123230|${voucher}`;

describe("Autoservicio characterization - sale", () => {
    const { connectAutoservicio, disconnect } = setupCharacterization();

    const completeSale = async (sim, pending, command, response) => {
        await sim.expectCommand(command);
        await sim.sendAck();
        await sim.sendResponse(response);
        await sim.expectAck();
        return pending;
    };

    const sale = async (args, command, response) => {
        const { pos, sim } = await connectAutoservicio();
        const result = await completeSale(
            sim,
            track(pos.sale(...args)),
            command,
            response
        );
        await disconnect(pos);
        await sim.assertNoMoreWrites();
        return result;
    };

    const expectRejectedBeforeWriting = async (sim, pending) => {
        await sim.assertNoMoreWrites();
        expect(pending.state.settled).toBe(true);
        await expect(pending).rejects.toThrow();
    };

    it("parses the approved debit response with voucher", async () => {
        const response = await sale(
            [1000, "123456", false, true],
            "0200|1000|123456|1|0",
            debitWithVoucher()
        );

        expect(response).toStrictEqual({
            functionCode: "0210",
            responseCode: 0,
            responseMessage: "Aprobado",
            commerceCode: 597029414300,
            terminalId: "IM750164",
            success: true,
            ticket: "123456",
            authorizationCode: "547545",
            amount: 1000,
            last4Digits: 3331,
            operationNumber: 55,
            cardType: "DB",
            accountingDate: "00-00-00",
            accountNumber: "331",
            cardBrand: "P",
            realDate: "18032026",
            realTime: "123230",
            printingField: saleDebitVoucher.match(/.{40}/g),
            rawVoucher: saleDebitVoucher,
            installmentsType: null,
            installmentsNumber: null,
            installmentsAmount: null,
            installmentsTypeDescription: null,
            rawResponse: debitWithVoucher()
        });
        expect(response.printingField.every((line) => line.length === 40)).toBe(
            true
        );
        const text = response.printingField.join("");
        for (const expected of [
            "COMPROBANTE DE VENTA",
            "TARJETA DE DEBITO",
            "TOTAL:",
            "CODIGO DE AUTORIZACION:",
            "GRACIAS POR SU COMPRA"
        ]) {
            expect(text).toContain(expected);
        }
    });

    it("parses the approved debit response without voucher", async () => {
        const response = await sale(
            [1000, "123456"],
            "0200|1000|123456|0|0",
            DEBIT_WITHOUT_VOUCHER
        );

        expect(response.functionCode).toBe("0210");
        expect(response.success).toBe(true);
        expect(response.authorizationCode).toBe("700527");
        expect(response.operationNumber).toBe(56);
        expect(response.realDate).toBe("18032026");
        expect(response.realTime).toBe("123307");
        expect(response.accountingDate).toBe("00-00-00");
        expect(response.printingField).toBeNull();
        expect(response.rawVoucher).toBeNull();
        expect(response.installmentsType).toBeNull();
        expect(response.installmentsNumber).toBeNull();
        expect(response.installmentsAmount).toBeNull();
        expect(response.installmentsTypeDescription).toBeNull();
    });

    it.failing(
        "parses the approved credit response with fragmented voucher",
        async () => {
            const { pos, sim } = await connectAutoservicio();
            const frame = buildResponseFrame(creditWithVoucher());
            const half = Math.floor(frame.length / 2);

            const pending = track(pos.sale(10000, "123456", false, true));
            await sim.expectCommand("0200|10000|123456|1|0");
            await sim.sendAck();
            await sim.sendBytes(frame.subarray(0, half));
            await sim.assertNoWriteWithin(200);
            await sim.sendBytes(frame.subarray(half));
            await sim.expectAck();

            const response = await pending;
            expect(response.authorizationCode).toBe("316557");
            expect(response.amount).toBe(10000);
            expect(response.last4Digits).toBe(6590);
            expect(response.cardType).toBe("CR");
            expect(response.accountNumber).toBeNull();
            expect(response.cardBrand).toBe("VI");
            expect(response.accountingDate).toBeNull();
            expect(response.realDate).toBe("18032026");
            expect(response.realTime).toBe("123429");
            const text = response.printingField.join("");
            for (const expected of [
                "PAGO EN CUOTAS",
                "TARJETA DE CREDITO",
                "NUMERO DE CUOTAS",
                "TIPO DE CUOTAS",
                "CUOTAS SIN INTERES"
            ]) {
                expect(text).toContain(expected);
            }
            expect(response.installmentsType).toBe(3);
            expect(response.installmentsNumber).toBe(3);
            expect(response.installmentsAmount).toBe(3334);
            expect(response.installmentsTypeDescription).toBe(
                "CUOTAS SIN INTERES"
            );
            await disconnect(pos);
            await sim.assertNoMoreWrites();
        }
    );

    it("parses the approved credit response without voucher", async () => {
        const response = await sale(
            [10000, "123456"],
            "0200|10000|123456|0|0",
            CREDIT_WITHOUT_VOUCHER
        );

        expect(response.functionCode).toBe("0210");
        expect(response.success).toBe(true);
        expect(response.authorizationCode).toBe("776549");
        expect(response.accountingDate).toBeNull();
        expect(response.printingField).toBeNull();
        expect(response.rawVoucher).toBeNull();
        expect(response.installmentsAmount).toBe(3334);
    });

    it("returns no voucher when the voucher is missing", async () => {
        const response = await sale(
            [1000, "123456"],
            "0200|1000|123456|0|0",
            DEBIT_WITHOUT_VOUCHER
        );

        expect(response.functionCode).toBe("0210");
        expect(response.success).toBe(true);
        expect(response.printingField).toBeNull();
        expect(response.rawVoucher).toBeNull();
    });

    it("preserves the raw voucher when the voucher length is invalid", async () => {
        const response = await sale(
            [1000, "123456", false, true],
            "0200|1000|123456|1|0",
            debitWithRawVoucher("VOUCHER_INVALIDO")
        );

        expect(response.rawVoucher).toBe("VOUCHER_INVALIDO");
        expect(response.printingField).toStrictEqual(["VOUCHER_INVALIDO"]);
    });

    it("splits the voucher in lines of 40 when the length is a multiple of 40", async () => {
        const first = "A".repeat(40);
        const second = "B".repeat(40);
        const raw = `${first}${second}`;

        const response = await sale(
            [1000, "123456", false, true],
            "0200|1000|123456|1|0",
            debitWithRawVoucher(raw)
        );

        expect(response.rawVoucher).toBe(raw);
        expect(response.printingField).toStrictEqual([first, second]);
    });

    it("returns an unsuccessful response when cancelled on the POS", async () => {
        const response = await sale(
            [1000, "123456"],
            "0200|1000|123456|0|0",
            "0210|07"
        );

        expect(response.success).toBe(false);
        expect(response.responseCode).toBe(7);
        expect(response.responseMessage).toBe(
            "Transacción Cancelada desde el POS"
        );
        expect(response.authorizationCode).toBeNull();
    });

    it("sends the status flag", async () => {
        const response = await sale(
            [1000, "ABC123", true],
            "0200|1000|ABC123|0|1",
            DEBIT_WITHOUT_VOUCHER
        );

        expect(response.success).toBe(true);
    });

    it.failing(
        "publishes intermediate messages in order without ACK",
        async () => {
            const { pos, sim } = await connectAutoservicio();
            const intermediates = [];

            const pending = track(
                pos.sale(1000, "123456", true, false, (message) =>
                    intermediates.push(message)
                )
            );
            await sim.expectCommand("0200|1000|123456|0|1");
            await sim.sendAck();
            await sim.sendResponse("0900|78");
            await sim.sendBytes(buildFrameWithInvalidLrc("0900|80"));
            await sim.assertNoMoreWrites();
            await sim.sendResponse(DEBIT_WITHOUT_VOUCHER);
            await sim.expectAck();

            expect((await pending).success).toBe(true);
            expect(intermediates).toStrictEqual([
                {
                    responseCode: 78,
                    responseMessage: "Esperando Leer Tarjeta",
                    rawResponse: "0900|78"
                },
                {
                    responseCode: 80,
                    responseMessage: "Selección de Cuotas",
                    rawResponse: "0900|80"
                }
            ]);
            await disconnect(pos);
            await sim.assertNoMoreWrites();
            expect(intermediates).toHaveLength(2);
        }
    );

    it("parses the real POS credit response with installments", async () => {
        const response = await sale(
            [10000, "NODE01", true, true],
            "0200|10000|NODE01|1|1",
            saleRealPosCreditResponse
        );

        expect(response.success).toBe(true);
        expect(response.commerceCode).toBe(597029414300);
        expect(response.ticket).toBe("NODE01");
        expect(response.authorizationCode).toBe("472712");
        expect(response.amount).toBe(10000);
        expect(response.last4Digits).toBe(6590);
        expect(response.operationNumber).toBe(91);
        expect(response.cardType).toBe("CR");
        expect(response.accountingDate).toBeNull();
        expect(response.accountNumber).toBeNull();
        expect(response.cardBrand).toBe("VI");
        expect(response.realDate).toBe("04122026");
        expect(response.realTime).toBe("110010");
        expect(response.printingField).toHaveLength(26);
        expect(response.printingField[0].trim()).toBe("COMPROBANTE DE VENTA");
        expect(response.printingField.join("")).toContain(
            "CODIGO DE AUTORIZACION:           472712"
        );
        expect(response.installmentsType).toBe(3);
        expect(response.installmentsNumber).toBe(3);
        expect(response.installmentsAmount).toBe(3334);
        expect(response.installmentsTypeDescription).toBe("CUOTAS SIN INTERES");
    });

    it("parses the real POS debit response without installments", async () => {
        const response = await sale(
            [1000, "NODE01", true, true],
            "0200|1000|NODE01|1|1",
            saleRealPosDebitResponse
        );

        expect(response.success).toBe(true);
        expect(response.authorizationCode).toBe("211026");
        expect(response.amount).toBe(1000);
        expect(response.last4Digits).toBe(3331);
        expect(response.operationNumber).toBe(92);
        expect(response.cardType).toBe("DB");
        expect(response.accountingDate).toBeNull();
        expect(response.accountNumber).toBeNull();
        expect(response.cardBrand).toBe("P");
        expect(response.realDate).toBe("04122026");
        expect(response.realTime).toBe("110034");
        expect(response.printingField).toHaveLength(22);
        expect(response.printingField.join("")).toContain("TARJETA DE DEBITO");
        expect(response.installmentsType).toBeNull();
        expect(response.installmentsNumber).toBeNull();
        expect(response.installmentsAmount).toBeNull();
        expect(response.installmentsTypeDescription).toBeNull();
    });

    it.failing("rejects amounts out of range before writing", async () => {
        const { pos, sim } = await connectAutoservicio();

        for (const amount of [0, 49, 1000000000]) {
            await expectRejectedBeforeWriting(
                sim,
                track(pos.sale(amount, "123456"))
            );
        }
    });

    it("accepts the amount limits", async () => {
        const { pos, sim } = await connectAutoservicio();

        for (const amount of [50, 999999999]) {
            const response = await completeSale(
                sim,
                track(pos.sale(amount, "123456")),
                `0200|${amount}|123456|0|0`,
                DEBIT_WITHOUT_VOUCHER
            );
            expect(response.success).toBe(true);
        }
    });

    it.failing(
        "rejects tickets longer than 20 characters before writing",
        async () => {
            const { pos, sim } = await connectAutoservicio();
            const ticket = "A".repeat(20);

            const accepted = await completeSale(
                sim,
                track(pos.sale(1000, ticket)),
                `0200|1000|${ticket}|0|0`,
                DEBIT_WITHOUT_VOUCHER
            );
            expect(accepted.success).toBe(true);

            await expectRejectedBeforeWriting(
                sim,
                track(pos.sale(1000, "A".repeat(21)))
            );
        }
    );

    it.failing(
        "rejects characters that break the frame before writing",
        async () => {
            const { pos, sim } = await connectAutoservicio();

            for (const ticket of ["12|34", "12\u00034", "12€"]) {
                await expectRejectedBeforeWriting(
                    sim,
                    track(pos.sale(1000, ticket))
                );
            }
        }
    );

    it("accepts latin1 tickets", async () => {
        const response = await sale(
            [1000, "ÑANDÚ 1"],
            "0200|1000|ÑANDÚ 1|0|0",
            DEBIT_WITHOUT_VOUCHER
        );

        expect(response.success).toBe(true);
    });
});
