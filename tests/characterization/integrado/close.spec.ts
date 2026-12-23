import { describe, expect, it } from "@jest/globals";
import { setupCharacterization, track } from "../../support/characterization";

const APPROVED = "0510|00|597029414300|IT750050||";
const SLOW_RESPONSE_DELAY_MS = 29000;
const NOT_RETRANSMITTED_TIMEOUT_MS = 10000;

describe("Integrado characterization - close batch", () => {
    const { connectIntegrado, disconnect } = setupCharacterization();

    const startCloseBatch = async () => {
        const { pos, sim } = await connectIntegrado();
        const closeBatch = track(pos.closeDay());
        await sim.expectCommand("0500||");

        return { pos, sim, closeBatch };
    };

    const closeBatch = async (response: string) => {
        const { pos, sim, closeBatch: pending } = await startCloseBatch();

        await sim.sendAck();
        await sim.sendResponse(response);
        await sim.expectAck();

        await disconnect(pos);
        await sim.assertNoMoreWrites();

        return pending;
    };

    it("sends the expected command and parses the approved response", async () => {
        await expect(closeBatch(APPROVED)).resolves.toStrictEqual({
            functionCode: "0510",
            responseCode: 0,
            commerceCode: 597029414300,
            terminalId: "IT750050",
            responseMessage: "Aprobado",
            success: true,
            rawResponse: APPROVED
        });
    });

    it("returns an unsuccessful response when rejected", async () => {
        const response = await closeBatch("0510|02|597029414300|IT750050||");

        expect(response.responseCode).toBe(2);
        expect(response.success).toBe(false);
        expect(response.responseMessage).toBe("Host no Responde");
    });

    it("waits for a slow response", async () => {
        const { sim, closeBatch: pending } = await startCloseBatch();

        await sim.sendAck();
        await sim.assertNoWriteWithin(SLOW_RESPONSE_DELAY_MS);
        await sim.sendResponse(APPROVED);
        await sim.expectAck();

        expect((await pending).success).toBe(true);
    });

    it.failing("is not retransmitted without ACK", async () => {
        const { pos, sim } = await connectIntegrado();
        pos.posTimeout = NOT_RETRANSMITTED_TIMEOUT_MS;

        const pending = track(pos.closeDay());
        await sim.expectCommand("0500||");
        await sim.assertNoWriteWithin(NOT_RETRANSMITTED_TIMEOUT_MS - 1000);
        expect(pending.state.settled).toBe(false);
        await sim.elapse(1000);

        await expect(pending).rejects.toThrow();
    });

    it.failing(
        "fails as malformed when the response code is missing",
        async () => {
            const { sim, closeBatch: pending } = await startCloseBatch();

            await sim.sendAck();
            await sim.sendResponse("0510");
            await sim.expectAck();

            await expect(pending).rejects.toThrow();
        }
    );

    it("parses a real POS response", async () => {
        const response = await closeBatch("0510|00|597029414300|IT750147||");

        expect(response.success).toBe(true);
        expect(response.commerceCode).toBe(597029414300);
        expect(response.terminalId).toBe("IT750147");
    });
});
