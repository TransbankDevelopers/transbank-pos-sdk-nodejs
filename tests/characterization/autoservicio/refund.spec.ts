import { describe, expect, it } from "@jest/globals";
import { setupCharacterization, track } from "../../support/characterization";

const CREDIT_APPROVED = "1210|00|597029414300|IM750164|162529|000142";

const { connectAutoservicio, finish } = setupCharacterization();

const refund = async (response: string) => {
    const { pos, sim } = await connectAutoservicio();
    const pending = track(pos.refund());
    await sim.expectCommand("1200");
    await sim.sendAck();
    await sim.sendResponse(response);
    await sim.expectAck();
    await finish(pos, sim);

    return pending;
};

describe("Autoservicio characterization - refund - responses", () => {
    it("parses the approved response", async () => {
        const response = await refund(CREDIT_APPROVED);

        expect(response).toMatchObject({
            functionCode: "1210",
            responseCode: 0,
            commerceCode: 597029414300,
            terminalId: "IM750164",
            authorizationCode: "162529",
            operationId: "000142",
            success: true
        });
    });

    it("returns null for missing fields", async () => {
        const response = await refund("1210|05");

        expect(response.responseCode).toBe(5);
        expect(response.commerceCode).toBeNull();
        expect(response.terminalId).toBeNull();
        expect(response.authorizationCode).toBeNull();
        expect(response.operationId).toBeNull();
    });
});
