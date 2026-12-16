const {
    setupCharacterization,
    track
} = require("../../support/characterization");
const { buildResponseFrame } = require("../../support/frames");
const {
    lastSaleCreditVoucher,
    lastSaleDebitVoucher
} = require("../../support/fixtures");

const DEBIT_WITHOUT_VOUCHER =
    "0260|00|597029414300|IM750164|123456|574062|1000|3331|56|DB|10032026|331|P |12032026|171142";
const CREDIT_WITHOUT_VOUCHER =
    "0260|00|597029414300|IM750164|123456|575354|10000|6590|34|CR|||VI|17032026|115006||03|03|3334|CUOTAS SIN INTERES";

describe("Autoservicio characterization - last sale", () => {
    const { connectAutoservicio, disconnect } = setupCharacterization();

    const lastSale = async (sendVoucher, command, payload) => {
        const { pos, sim } = await connectAutoservicio();
        const response = track(pos.getLastSale(sendVoucher));
        await sim.expectCommand(command);
        await sim.sendAck();
        await sim.sendResponse(payload);
        await sim.expectAck();
        await disconnect(pos);
        await sim.assertNoMoreWrites();
        return response;
    };

    it("parses the approved debit response without voucher", async () => {
        const response = await lastSale(false, "0250|0", DEBIT_WITHOUT_VOUCHER);

        expect(response).toStrictEqual({
            functionCode: "0260",
            responseCode: 0,
            responseMessage: "Aprobado",
            commerceCode: 597029414300,
            terminalId: "IM750164",
            success: true,
            ticket: "123456",
            authorizationCode: "574062",
            amount: 1000,
            last4Digits: 3331,
            operationNumber: 56,
            cardType: "DB",
            accountingDate: "10032026",
            accountNumber: "331",
            cardBrand: "P",
            realDate: "12032026",
            realTime: "171142",
            printingField: null,
            rawVoucher: null,
            installmentsType: null,
            installmentsNumber: null,
            installmentsAmount: null,
            installmentsTypeDescription: null,
            rawResponse: DEBIT_WITHOUT_VOUCHER
        });
    });

    it("parses the accounting date when the date is valid", async () => {
        const response = await lastSale(false, "0250|0", DEBIT_WITHOUT_VOUCHER);

        expect(response.accountingDate).toBe("10032026");
    });

    it("keeps an invalid accounting date", async () => {
        const response = await lastSale(
            false,
            "0250|0",
            "0260|00|597029414300|IM750164|123456|574062|1000|3331|56|DB|abc|331|P |12032026|171142"
        );

        expect(response.accountingDate).toBe("abc");
    });

    it("returns no accounting date when the date is missing", async () => {
        const response = await lastSale(
            false,
            "0250|0",
            CREDIT_WITHOUT_VOUCHER
        );

        expect(response.accountingDate).toBeNull();
    });

    it("parses the approved debit response with voucher", async () => {
        const payload = `0260|00|597029414303|IM750164|123456|912108|1000|3331|68|DB|00-00-00|331|P |19032026|102438|${lastSaleDebitVoucher}`;
        const response = await lastSale(true, "0250|1", payload);

        expect(response.commerceCode).toBe(597029414303);
        expect(response.authorizationCode).toBe("912108");
        expect(response.operationNumber).toBe(68);
        expect(response.realDate).toBe("19032026");
        expect(response.realTime).toBe("102438");
        expect(response.accountingDate).toBe("00-00-00");
        expect(response.rawVoucher).toBe(lastSaleDebitVoucher);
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
        expect(response.installmentsType).toBeNull();
        expect(response.installmentsNumber).toBeNull();
        expect(response.installmentsAmount).toBeNull();
        expect(response.installmentsTypeDescription).toBeNull();
    });

    it.failing(
        "parses the approved credit response with a fragmented voucher",
        async () => {
            const payload = `0260|00|597029414300|IM750164|123456|575354|10000|6590|34|CR|||VI|17032026|115006|${lastSaleCreditVoucher}|03|03|3334|CUOTAS SIN INTERES`;
            const frame = buildResponseFrame(payload);
            const half = Math.floor(frame.length / 2);
            const { pos, sim } = await connectAutoservicio();

            const lastSale = track(pos.getLastSale(true));
            await sim.expectCommand("0250|1");
            await sim.sendAck();
            await sim.sendBytes(frame.subarray(0, half));
            await sim.assertNoWriteWithin(200);
            await sim.sendBytes(frame.subarray(half));
            await sim.expectAck();

            const response = await lastSale;
            expect(response.authorizationCode).toBe("575354");
            expect(response.accountingDate).toBeNull();
            expect(response.realDate).toBe("17032026");
            expect(response.realTime).toBe("115006");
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
        const response = await lastSale(
            false,
            "0250|0",
            CREDIT_WITHOUT_VOUCHER
        );

        expect(response.cardType).toBe("CR");
        expect(response.accountNumber).toBeNull();
        expect(response.printingField).toBeNull();
        expect(response.rawVoucher).toBeNull();
        expect(response.installmentsAmount).toBe(3334);
    });

    it("returns an unsuccessful response when there is no last sale", async () => {
        const payload = "0260|11|597029414300|IM750164";
        const response = await lastSale(false, "0250|0", payload);

        expect(response).toStrictEqual({
            functionCode: "0260",
            responseCode: 11,
            responseMessage: "No existe venta",
            commerceCode: 597029414300,
            terminalId: "IM750164",
            success: false,
            ticket: null,
            authorizationCode: null,
            amount: null,
            last4Digits: null,
            operationNumber: null,
            cardType: null,
            accountingDate: null,
            accountNumber: null,
            cardBrand: null,
            realDate: null,
            realTime: null,
            printingField: null,
            rawVoucher: null,
            installmentsType: null,
            installmentsNumber: null,
            installmentsAmount: null,
            installmentsTypeDescription: null,
            rawResponse: payload
        });
    });
});
