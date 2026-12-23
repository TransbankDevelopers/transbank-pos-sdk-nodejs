import { describe, expect, it } from "@jest/globals";
import { hasVoucherWidth } from "../../support/assertions";
import { setupCharacterization, track } from "../../support/characterization";
import {
    closeWithDataVoucher,
    closeWithoutDataVoucher
} from "../../support/fixtures";
import type Transbank from "../../../src/index";

const WITHOUT_VOUCHER = "0510|00|597029414300|IM750164|";

const withVoucher = (voucher: string): string =>
    `0510|00|597029414300|IM750164|${voucher}`;

const linesOf = (text: string): string[] => {
    const lines: string[] = [];

    for (let start = 0; start < text.length; start += 40) {
        lines.push(text.slice(start, start + 40));
    }

    return lines;
};

type CloseResponse = Awaited<ReturnType<Transbank.POSAutoservicio["closeDay"]>>;

const expectApproved = (response: CloseResponse): void => {
    expect(response.functionCode).toBe("0510");
    expect(response.responseCode).toBe(0);
    expect(response.success).toBe(true);
    expect(response.commerceCode).toBe(597029414300);
    expect(response.terminalId).toBe("IM750164");
};

const { connectAutoservicio, disconnect } = setupCharacterization();

const close = async (
    sendVoucher: boolean,
    command: string,
    payload: string
) => {
    const { pos, sim } = await connectAutoservicio();
    const response = track(pos.closeDay(sendVoucher));
    await sim.expectCommand(command);
    await sim.sendAck();
    await sim.sendResponse(payload);
    await sim.expectAck();
    await disconnect(pos);
    await sim.assertNoMoreWrites();

    return response;
};

describe("Autoservicio characterization - close - captured transactions", () => {
    it("parses the approved response with voucher when there are captured transactions", async () => {
        const payload = withVoucher(closeWithDataVoucher);
        const response = await close(true, "0500|1", payload);

        expect(response).toStrictEqual({
            functionCode: "0510",
            responseCode: 0,
            commerceCode: 597029414300,
            terminalId: "IM750164",
            printingField: linesOf(closeWithDataVoucher),
            rawVoucher: closeWithDataVoucher,
            responseMessage: "Aprobado",
            success: true,
            rawResponse: payload
        });
        expect(response.printingField?.every(hasVoucherWidth)).toBe(true);
        const text = response.printingField?.join("");

        for (const expected of [
            "REPORTE DEL CIERRE DEL TERMINAL",
            "NUMERO              TOTAL",
            "VISA",
            "TOTAL CAPTURAS",
            "$20.000"
        ]) {
            expect(text).toContain(expected);
        }
    });

    it("parses the approved response without voucher when there are captured transactions", async () => {
        const response = await close(false, "0500|0", WITHOUT_VOUCHER);

        expectApproved(response);
        expect(response.printingField).toBeNull();
        expect(response.rawVoucher).toBeNull();
    });
});

describe("Autoservicio characterization - close - no captured transactions", () => {
    it("parses the approved response with voucher when there are no captured transactions", async () => {
        const response = await close(
            true,
            "0500|1",
            withVoucher(closeWithoutDataVoucher)
        );

        expectApproved(response);
        const text = response.printingField?.join("");
        expect(text).toContain("REPORTE DEL CIERRE DEL TERMINAL");
        expect(text).toContain("NUMERO              TOTAL");
        expect(text).not.toContain("VISA");
        expect(text).toContain("TOTAL CAPTURAS");
        expect(text).toContain("$0");
    });

    it("parses the approved response without voucher when there are no captured transactions", async () => {
        const response = await close(false, "0500|0", WITHOUT_VOUCHER);

        expectApproved(response);
        expect(response.printingField).toBeNull();
        expect(response.rawVoucher).toBeNull();
    });
});

describe("Autoservicio characterization - close - vouchers", () => {
    it("returns no voucher when the voucher is missing", async () => {
        const response = await close(
            false,
            "0500|0",
            "0510|00|597029414300|IM750164"
        );

        expectApproved(response);
        expect(response.printingField).toBeUndefined();
        expect(response.rawVoucher).toBeNull();
    });

    it("preserves the raw voucher when the voucher length is invalid", async () => {
        const response = await close(
            true,
            "0500|1",
            withVoucher("CIERRE_INVALIDO")
        );

        expect(response.rawVoucher).toBe("CIERRE_INVALIDO");
        expect(response.printingField).toStrictEqual(["CIERRE_INVALIDO"]);
    });

    it("splits the voucher in lines of 40 when the length is a multiple of 40", async () => {
        const first = "A".repeat(40);
        const second = "B".repeat(40);
        const raw = `${first}${second}`;
        const response = await close(true, "0500|1", withVoucher(raw));

        expect(response.rawVoucher).toBe(raw);
        expect(response.printingField).toStrictEqual([first, second]);
    });
});

describe("Autoservicio characterization - close - protocol", () => {
    it.failing(
        "fails as malformed when the response code is not numeric",
        async () => {
            const { pos, sim } = await connectAutoservicio();

            const response = track(pos.closeDay(false));
            await sim.expectCommand("0500|0");
            await sim.sendAck();
            await sim.sendResponse("0510|XX");
            await sim.expectAck();

            await expect(response).rejects.toThrow();
        }
    );
});
