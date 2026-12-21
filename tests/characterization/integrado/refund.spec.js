const {
    setupCharacterization,
    track
} = require("../../support/characterization");
const { buildFrameWithInvalidLrc } = require("../../support/frames");

const DEBIT_DENIED = "1210|21|597029414300|IT750050||143||";
const CREDIT_APPROVED = "1210|00|597029414300|IT750050|162529|000142||";
const REAL_POS_CREDIT_APPROVED =
    "1210|00|597029414300|IT750147|694211|000149||";
const REAL_POS_DEBIT_NOT_ALLOWED = "1210|21|597029414300|IT750147||147||";
const REAL_POS_ALREADY_REFUNDED = "1210|04|597029414300|IT750147||149||";
const REAL_POS_CARD_NOT_OPERATED = "1210|07|597029414300|IT750147||149||";
const NOT_RETRANSMITTED_TIMEOUT_MS = 10000;

const { connectIntegrado, disconnect } = setupCharacterization();

const startRefund = async (operationId, command) => {
    const { pos, sim } = await connectIntegrado();
    const refund = track(pos.refund(operationId));
    await sim.expectCommand(command);
    return { pos, sim, refund };
};

const refund = async (operationId, command, response) => {
    const {
        pos,
        sim,
        refund: pending
    } = await startRefund(operationId, command);

    await sim.sendAck();
    await sim.sendResponse(response);
    await sim.expectAck();

    await disconnect(pos);
    await sim.assertNoMoreWrites();
    return pending;
};

describe("Integrado characterization - refund - responses", () => {
    it("parses the denied debit response", async () => {
        await expect(
            refund(143, "1200|143|", DEBIT_DENIED)
        ).resolves.toStrictEqual({
            functionCode: "1210",
            responseCode: 21,
            commerceCode: 597029414300,
            terminalId: "IT750050",
            authorizationCode: null,
            operationId: 143,
            responseMessage: "Anulación no Permitida",
            success: false,
            rawResponse: DEBIT_DENIED
        });
    });

    it("parses the approved credit response", async () => {
        const response = await refund(142, "1200|142|", CREDIT_APPROVED);

        expect(response.success).toBe(true);
        expect(response.responseMessage).toBe("Aprobado");
        expect(response.authorizationCode).toBe("162529");
        expect(response.operationId).toBe(142);
    });

    it.failing("returns null for missing fields", async () => {
        const response = await refund(7, "1200|7|", "1210|05");

        expect(response.responseCode).toBe(5);
        expect(response.commerceCode).toBeNull();
        expect(response.terminalId).toBeNull();
        expect(response.authorizationCode).toBeNull();
        expect(response.operationId).toBeNull();
    });
});

describe("Integrado characterization - refund - protocol", () => {
    it.failing(
        "fails as malformed when the response code is not numeric",
        async () => {
            const { sim, refund: pending } = await startRefund(
                142,
                "1200|142|"
            );

            await sim.sendAck();
            await sim.sendResponse("1210|XX|597029414300|IT750050||142||");
            await sim.expectAck();

            await expect(pending).rejects.toThrow();
        }
    );

    it.failing(
        "sends NACK and keeps waiting when the response LRC is invalid",
        async () => {
            const { sim, refund: pending } = await startRefund(
                142,
                "1200|142|"
            );

            await sim.sendAck();
            await sim.sendBytes(buildFrameWithInvalidLrc(CREDIT_APPROVED));
            await sim.expectNack();
            await sim.sendResponse(CREDIT_APPROVED);
            await sim.expectAck();

            expect((await pending).success).toBe(true);
        }
    );

    it.failing("is not retransmitted without ACK", async () => {
        const { pos, sim } = await connectIntegrado();
        pos.posTimeout = NOT_RETRANSMITTED_TIMEOUT_MS;

        const pending = track(pos.refund(142));
        await sim.expectCommand("1200|142|");
        await sim.assertNoWriteWithin(NOT_RETRANSMITTED_TIMEOUT_MS - 1000);
        expect(pending.state.settled).toBe(false);
        await sim.elapse(1000);

        await expect(pending).rejects.toThrow();
    });
});

describe("Integrado characterization - refund - real POS responses", () => {
    it("parses the real POS approved credit response", async () => {
        const response = await refund(
            149,
            "1200|149|",
            REAL_POS_CREDIT_APPROVED
        );

        expect(response.success).toBe(true);
        expect(response.terminalId).toBe("IT750147");
        expect(response.authorizationCode).toBe("694211");
        expect(response.operationId).toBe(149);
    });

    it("returns real POS rejections as unsuccessful responses", async () => {
        const cases = [
            [147, REAL_POS_DEBIT_NOT_ALLOWED, 21, "Anulación no Permitida"],
            [149, REAL_POS_ALREADY_REFUNDED, 4, "Transacción ya Fue Anulada"],
            [
                149,
                REAL_POS_CARD_NOT_OPERATED,
                7,
                "Transacción Cancelada desde el POS"
            ]
        ];

        for (const [operationId, payload, code, message] of cases) {
            const response = await refund(
                operationId,
                `1200|${operationId}|`,
                payload
            );

            expect(response.responseCode).toBe(code);
            expect(response.success).toBe(false);
            expect(response.responseMessage).toBe(message);
            expect(response.authorizationCode).toBeNull();
            expect(response.operationId).toBe(operationId);
        }
    });
});
