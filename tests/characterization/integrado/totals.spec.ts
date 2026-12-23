import { describe, expect, it } from "@jest/globals";
import { setupCharacterization, track } from "../../support/characterization";
import { buildFrameWithInvalidLrc } from "../../support/frames";

const WITH_SALES = "0710|00|002|15000||";
const WITHOUT_SALES = "0710|00|000|||";
const REAL_POS_WITH_SALES = "0710|00|007|34000||";
const CONFIGURED_TIMEOUT_MS = 5000;
const ACK_TIMEOUT_MS = 1000;
const TOTALS_COMMAND = "0700|";
const LEGACY_TOTALS_COMMAND = "0700||";

const { connectIntegrado, disconnect } = setupCharacterization();

const startTotals = async () => {
    const { pos, sim } = await connectIntegrado();
    const pending = track(pos.getTotals());
    await sim.expectCommand(LEGACY_TOTALS_COMMAND);

    return { pos, sim, pending };
};

const totals = async (response: string) => {
    const { pos, sim, pending } = await startTotals();

    await sim.sendAck();
    await sim.sendResponse(response);
    await sim.expectAck();

    await disconnect(pos);
    await sim.assertNoMoreWrites();

    return pending;
};

describe("Integrado characterization - totals - responses", () => {
    it.failing("sends the expected command", async () => {
        const { pos, sim } = await connectIntegrado();

        void track(pos.getTotals());
        await sim.expectCommand(TOTALS_COMMAND);
    });

    it("parses the approved response with sales", async () => {
        await expect(totals(WITH_SALES)).resolves.toStrictEqual({
            functionCode: "0710",
            responseCode: 0,
            txCount: 2,
            txTotal: 15000,
            responseMessage: "Aprobado",
            success: true,
            rawResponse: WITH_SALES
        });
    });

    it("parses the approved response without sales", async () => {
        const response = await totals(WITHOUT_SALES);

        expect(response.success).toBe(true);
        expect(response.txCount).toBe(0);
        expect(response.txTotal).toBeNull();
    });

    it("parses a real POS response", async () => {
        const response = await totals(REAL_POS_WITH_SALES);

        expect(response.txCount).toBe(7);
        expect(response.txTotal).toBe(34000);
    });

    it("reads totals above the maximum sale amount", async () => {
        const response = await totals("0710|00|150|12345678901||");

        expect(response.txCount).toBe(150);
        expect(response.txTotal).toBe(12345678901);
    });
});

describe("Integrado characterization - totals - protocol", () => {
    it.failing(
        "fails as malformed when the response code is missing",
        async () => {
            const { sim, pending } = await startTotals();

            await sim.sendAck();
            await sim.sendResponse("0710");
            await sim.expectAck();

            await expect(pending).rejects.toThrow();
        }
    );

    it.failing(
        "sends NACK and keeps waiting when the response LRC is invalid",
        async () => {
            const { sim, pending } = await startTotals();

            await sim.sendAck();
            await sim.sendBytes(buildFrameWithInvalidLrc(WITH_SALES));
            await sim.expectNack();
            await sim.sendResponse(WITH_SALES);
            await sim.expectAck();

            expect((await pending).txCount).toBe(2);
        }
    );

    it.failing("is retransmitted when the POS does not ACK", async () => {
        const { sim, pending } = await startTotals();

        await sim.elapse(ACK_TIMEOUT_MS);
        await sim.expectCommand(LEGACY_TOTALS_COMMAND);
        await sim.sendAck();
        await sim.sendResponse(WITH_SALES);
        await sim.expectAck();

        expect((await pending).success).toBe(true);
    });

    it("fails with timeout when only the ACK arrives", async () => {
        const { pos, sim } = await connectIntegrado();
        pos.posTimeout = CONFIGURED_TIMEOUT_MS;

        const pending = track(pos.getTotals());
        await sim.expectCommand(LEGACY_TOTALS_COMMAND);
        await sim.sendAck();
        await sim.elapse(CONFIGURED_TIMEOUT_MS);

        await expect(pending).rejects.toThrow();
    });
});
