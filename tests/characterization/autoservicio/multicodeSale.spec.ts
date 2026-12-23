import { describe, expect, it } from "@jest/globals";
import {
    expectCreditInstallmentsVoucher,
    expectDebitVoucher
} from "../../support/assertions";
import { setupCharacterization, track } from "../../support/characterization";
import { buildResponseFrame } from "../../support/frames";
import {
    multiCodeSaleCreditVoucher,
    multiCodeSaleDebitVoucher,
    multiCodeSaleRealPosCreditResponse,
    multiCodeSaleRealPosResponse
} from "../../support/fixtures";
import type Transbank from "../../../src/index";
import type { PosSimulator } from "../../support/posSimulator";
import type { Tracked } from "../../support/characterization";
import { callUntyped } from "../../support/untyped";

const COMMERCE = 597029414303;
const DEBIT_WITHOUT_VOUCHER =
    "0271|00|597029414303|IM750164|123456|673501|1000|3331|63|DB|00-00-00|331|P |18032026|171113|597012345678";
const CREDIT_WITHOUT_VOUCHER =
    "0271|00|597029414303|IM750164|123456|785992|10000|6590|65|CR|||VI|18032026|171232|597012345678||03|03|3334|CUOTAS SIN INTERES";

const debitWithRawVoucher = (voucher: string): string =>
    `0271|00|597029414303|IM750164|123456|475618|1000|3331|62|DB|00-00-00|331|P |18032026|171040|597012345678|${voucher}`;

const { connectAutoservicio, disconnect } = setupCharacterization();

const completeSale = async <T>(
    sim: PosSimulator,
    pending: Tracked<T>,
    command: string,
    response: string
): Promise<T> => {
    await sim.expectCommand(command);
    await sim.sendAck();
    await sim.sendResponse(response);
    await sim.expectAck();

    return pending;
};

const multicodeSale = async (
    args: Parameters<Transbank.POSAutoservicio["multicodeSale"]>,
    command: string,
    response: string
) => {
    const { pos, sim } = await connectAutoservicio();
    const result = await completeSale(
        sim,
        track(pos.multicodeSale(...args)),
        command,
        response
    );
    await disconnect(pos);
    await sim.assertNoMoreWrites();

    return result;
};

describe("Autoservicio characterization - multicode sale - approved debit responses", () => {
    it("parses the approved debit response with voucher", async () => {
        const payload = debitWithRawVoucher(multiCodeSaleDebitVoucher);

        const response = await multicodeSale(
            [1000, "123456", COMMERCE, true],
            "0270|1000|123456|1|0|597029414303",
            payload
        );

        expect(response).toStrictEqual({
            functionCode: "0271",
            responseCode: 0,
            responseMessage: "Aprobado",
            success: true,
            commerceCode: 597029414303,
            terminalId: "IM750164",
            ticket: "123456",
            authorizationCode: "475618",
            amount: 1000,
            last4Digits: 3331,
            operationNumber: 62,
            cardType: "DB",
            accountingDate: "00-00-00",
            accountNumber: "331",
            cardBrand: "P",
            realDate: "18032026",
            realTime: "171040",
            commerceProviderCode: 597012345678,
            printingField: multiCodeSaleDebitVoucher.match(/.{40}/g),
            rawVoucher: multiCodeSaleDebitVoucher,
            installmentsType: null,
            installmentsNumber: null,
            installmentsAmount: null,
            installmentsTypeDescription: null,
            rawResponse: payload
        });
        expectDebitVoucher(response);
    });

    it("parses the approved debit response without voucher", async () => {
        const response = await multicodeSale(
            [1000, "123456", COMMERCE],
            "0270|1000|123456|0|0|597029414303",
            DEBIT_WITHOUT_VOUCHER
        );

        expect(response.functionCode).toBe("0271");
        expect(response.success).toBe(true);
        expect(response.authorizationCode).toBe("673501");
        expect(response.operationNumber).toBe(63);
        expect(response.commerceProviderCode).toBe(597012345678);
        expect(response.printingField).toBeNull();
        expect(response.rawVoucher).toBeNull();
        expect(response.installmentsType).toBeNull();
        expect(response.installmentsNumber).toBeNull();
        expect(response.installmentsAmount).toBeNull();
        expect(response.installmentsTypeDescription).toBeNull();
    });
});

describe("Autoservicio characterization - multicode sale - approved credit responses", () => {
    it.failing(
        "parses the approved credit response with fragmented voucher",
        async () => {
            const payload = `0271|00|597029414303|IM750164|123456|194937|10000|6590|64|CR|||VI|18032026|171153|597012345678|${multiCodeSaleCreditVoucher}|03|03|3334|CUOTAS SIN INTERES`;
            const { pos, sim } = await connectAutoservicio();
            const frame = buildResponseFrame(payload);

            const pending = track(
                pos.multicodeSale(10000, "123456", COMMERCE, true)
            );
            await sim.expectCommand("0270|10000|123456|1|0|597029414303");
            await sim.sendAck();
            await sim.sendFragmented(frame, 200);

            const response = await pending;
            expect(response.authorizationCode).toBe("194937");
            expect(response.accountingDate).toBeNull();
            expect(response.accountNumber).toBeNull();
            expect(response.realDate).toBe("18032026");
            expect(response.realTime).toBe("171153");
            expect(response.commerceProviderCode).toBe(597012345678);
            expectCreditInstallmentsVoucher(response);
            await disconnect(pos);
            await sim.assertNoMoreWrites();
        }
    );

    it("parses the approved credit response without voucher", async () => {
        const response = await multicodeSale(
            [10000, "123456", COMMERCE],
            "0270|10000|123456|0|0|597029414303",
            CREDIT_WITHOUT_VOUCHER
        );

        expect(response.authorizationCode).toBe("785992");
        expect(response.accountingDate).toBeNull();
        expect(response.printingField).toBeNull();
        expect(response.rawVoucher).toBeNull();
        expect(response.installmentsAmount).toBe(3334);
        expect(response.commerceProviderCode).toBe(597012345678);
    });
});

describe("Autoservicio characterization - multicode sale - vouchers", () => {
    it("returns no voucher when the voucher is missing", async () => {
        const response = await multicodeSale(
            [1000, "123456", COMMERCE],
            "0270|1000|123456|0|0|597029414303",
            DEBIT_WITHOUT_VOUCHER
        );

        expect(response.printingField).toBeNull();
        expect(response.rawVoucher).toBeNull();
        expect(response.commerceProviderCode).toBe(597012345678);
    });

    it("preserves the raw voucher when the voucher length is invalid", async () => {
        const response = await multicodeSale(
            [1000, "123456", COMMERCE, true],
            "0270|1000|123456|1|0|597029414303",
            debitWithRawVoucher("MULTICODIGO_INVALIDO")
        );

        expect(response.rawVoucher).toBe("MULTICODIGO_INVALIDO");
        expect(response.printingField).toStrictEqual(["MULTICODIGO_INVALIDO"]);
        expect(response.commerceProviderCode).toBe(597012345678);
    });

    it("splits the voucher in lines of 40", async () => {
        const first = "A".repeat(40);
        const second = "B".repeat(40);
        const raw = `${first}${second}`;

        const response = await multicodeSale(
            [1000, "123456", COMMERCE, true],
            "0270|1000|123456|1|0|597029414303",
            debitWithRawVoucher(raw)
        );

        expect(response.rawVoucher).toBe(raw);
        expect(response.printingField).toStrictEqual([first, second]);
        expect(response.commerceProviderCode).toBe(597012345678);
    });
});

describe("Autoservicio characterization - multicode sale - commerce codes", () => {
    it.failing(
        "sends an empty commerce code when it is not set or zero",
        async () => {
            const withoutCommerce = await multicodeSale(
                [1000, "123456", null],
                "0270|1000|123456|0|0|",
                DEBIT_WITHOUT_VOUCHER
            );
            expect(withoutCommerce.success).toBe(true);

            await multicodeSale(
                [1000, "123456", 0],
                "0270|1000|123456|0|0|",
                DEBIT_WITHOUT_VOUCHER
            );
        }
    );

    it.failing(
        "sends an empty commerce code when a JavaScript caller omits it",
        async () => {
            const { pos, sim } = await connectAutoservicio();

            await completeSale(
                sim,
                track(
                    Promise.resolve(
                        callUntyped(pos, "multicodeSale", 1000, "123456")
                    )
                ),
                "0270|1000|123456|0|0|",
                DEBIT_WITHOUT_VOUCHER
            );
        }
    );

    it("parses the real POS response without commerce provider code", async () => {
        const response = await multicodeSale(
            [1000, "NODE02", COMMERCE, true, true],
            "0270|1000|NODE02|1|1|597029414303",
            multiCodeSaleRealPosResponse
        );

        expect(response.success).toBe(true);
        expect(response.commerceCode).toBe(597029414303);
        expect(response.ticket).toBe("NODE02");
        expect(response.authorizationCode).toBe("912294");
        expect(response.operationNumber).toBe(86);
        expect(response.accountingDate).toBe("00-00-91");
        expect(response.accountNumber).toBeNull();
        expect(response.cardBrand).toBe("P");
        expect(response.realDate).toBe("04122026");
        expect(response.realTime).toBe("015127");
        expect(response.commerceProviderCode).toBeNull();
        expect(response.printingField).toBeNull();
        expect(response.rawVoucher).toBeNull();
        expect(response.installmentsType).toBeNull();
        expect(response.installmentsNumber).toBeNull();
        expect(response.installmentsAmount).toBeNull();
        expect(response.installmentsTypeDescription).toBeNull();
    });
});

describe("Autoservicio characterization - multicode sale - installments", () => {
    it("parses the real POS credit response with installments", async () => {
        const response = await multicodeSale(
            [10000, "NODE02", COMMERCE, true, true],
            "0270|10000|NODE02|1|1|597029414303",
            multiCodeSaleRealPosCreditResponse
        );

        expect(response.success).toBe(true);
        expect(response.authorizationCode).toBe("205110");
        expect(response.amount).toBe(10000);
        expect(response.last4Digits).toBe(6590);
        expect(response.operationNumber).toBe(87);
        expect(response.cardType).toBe("CR");
        expect(response.accountingDate).toBeNull();
        expect(response.accountNumber).toBeNull();
        expect(response.cardBrand).toBe("VI");
        expect(response.realDate).toBe("04122026");
        expect(response.realTime).toBe("015648");
        expect(response.commerceProviderCode).toBeNull();
        expect(response.printingField).toStrictEqual(["03"]);
        expect(response.rawVoucher).toBe("03");
        expect(response.installmentsType).toBe(3);
        expect(response.installmentsNumber).toBe(3334);
        expect(response.installmentsAmount).toBeNull();
        expect(response.installmentsTypeDescription).toBeNull();
    });

    it("reads installments after an empty voucher without provider", async () => {
        const response = await multicodeSale(
            [10000, "123456", COMMERCE],
            "0270|10000|123456|0|0|597029414303",
            "0271|00|597029414303|IM750164|123456|785992|10000|6590|65|CR|||VI|18032026|171232||03|03|3334|CUOTAS SIN INTERES"
        );

        expect(response.commerceProviderCode).toBeNull();
        expect(response.printingField).toStrictEqual(["03"]);
        expect(response.rawVoucher).toBe("03");
        expect(response.installmentsType).toBe(3);
        expect(response.installmentsNumber).toBe(3334);
        expect(response.installmentsAmount).toBeNull();
        expect(response.installmentsTypeDescription).toBeNull();
    });
});

describe("Autoservicio characterization - multicode sale - validation", () => {
    it.failing("validates amount and ticket before writing", async () => {
        const { pos, sim } = await connectAutoservicio();

        const invalidSales: [number, string][] = [
            [49, "123456"],
            [1000, "A".repeat(21)],
            [1000, "1|2"]
        ];

        for (const [amount, ticket] of invalidSales) {
            const pending = track(pos.multicodeSale(amount, ticket, COMMERCE));
            await sim.assertNoMoreWrites();
            expect(pending.state.settled).toBe(true);
            await expect(pending).rejects.toThrow();
        }
    });
});
