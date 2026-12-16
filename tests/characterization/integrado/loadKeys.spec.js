const {
    setupCharacterization,
    track
} = require("../../support/characterization");
const {
    ACK,
    buildFrameWithInvalidLrc,
    buildIntegradoResponseFrame,
    buildResponseFrame
} = require("../../support/frames");

const APPROVED_RESPONSE = "0810|00|597029414300|80004133";
const REAL_POS_FRAME = Buffer.from(
    "\x020810|00|597029414300|IT750147|\x03\x15",
    "latin1"
);
const ACK_TIMEOUT_MS = 1000;

describe("Integrado characterization - load keys", () => {
    const { connectIntegrado, disconnect } = setupCharacterization();

    const startLoadKeys = async () => {
        const { pos, sim } = await connectIntegrado();
        const loadKeys = track(pos.loadKeys());
        await sim.expectCommand("0800");
        return { pos, sim, loadKeys };
    };

    it("sends the expected command and parses the approved response", async () => {
        const { pos, sim, loadKeys } = await startLoadKeys();

        await sim.sendAck();
        await sim.sendResponse(APPROVED_RESPONSE);
        await sim.expectAck();

        await expect(loadKeys).resolves.toStrictEqual({
            functionCode: "0810",
            responseCode: 0,
            commerceCode: 597029414300,
            terminalId: "80004133",
            responseMessage: "Aprobado",
            success: true,
            rawResponse: APPROVED_RESPONSE
        });
        await disconnect(pos);
        await sim.assertNoMoreWrites();
    });

    it.failing(
        "sends NACK and keeps waiting when the response LRC is invalid",
        async () => {
            const { pos, sim, loadKeys } = await startLoadKeys();

            await sim.sendAck();
            await sim.sendBytes(buildFrameWithInvalidLrc(APPROVED_RESPONSE));
            await sim.expectNack();
            await sim.sendResponse(APPROVED_RESPONSE);
            await sim.expectAck();

            expect((await loadKeys).terminalId).toBe("80004133");
            await disconnect(pos);
            await sim.assertNoMoreWrites();
        }
    );

    it.failing("sends NACK when the response LRC includes STX", async () => {
        const { pos, sim, loadKeys } = await startLoadKeys();

        await sim.sendAck();
        await sim.sendBytes(buildResponseFrame(APPROVED_RESPONSE));
        await sim.expectNack();
        await sim.sendResponse(APPROVED_RESPONSE);
        await sim.expectAck();

        expect((await loadKeys).success).toBe(true);
        await disconnect(pos);
        await sim.assertNoMoreWrites();
    });

    it.failing(
        "does not ACK until a fragmented response is complete",
        async () => {
            const { sim, loadKeys } = await startLoadKeys();
            const frame = buildIntegradoResponseFrame(APPROVED_RESPONSE);
            const half = Math.floor(frame.length / 2);

            await sim.sendAck();
            await sim.sendBytes(frame.subarray(0, half));
            await sim.assertNoWriteWithin(1000);
            await sim.sendBytes(frame.subarray(half));
            await sim.expectAck();

            expect((await loadKeys).terminalId).toBe("80004133");
        }
    );

    it.failing("accepts ACK and response in a single read", async () => {
        const { pos, sim, loadKeys } = await startLoadKeys();

        await sim.sendBytes(
            Buffer.concat([
                Buffer.from([ACK]),
                buildIntegradoResponseFrame(APPROVED_RESPONSE)
            ])
        );
        await sim.expectAck();

        const response = await loadKeys;
        expect(response.success).toBe(true);
        expect(response.functionCode).toBe("0810");
        expect(response.rawResponse).toBe(APPROVED_RESPONSE);
        await disconnect(pos);
        await sim.assertNoMoreWrites();
    });

    it("returns an unsuccessful response for rejected load keys", async () => {
        const { sim, loadKeys } = await startLoadKeys();

        await sim.sendAck();
        await sim.sendResponse("0810|26|597029414300|80004133");
        await sim.expectAck();

        const response = await loadKeys;
        expect(response.success).toBe(false);
        expect(response.responseMessage).toBe("Debe Cargar Llaves");
    });

    it.failing(
        "fails as malformed when the response code is not numeric",
        async () => {
            const { sim, loadKeys } = await startLoadKeys();

            await sim.sendAck();
            await sim.sendResponse("0810|XX|597029414300|80004133");
            await sim.expectAck();

            await expect(loadKeys).rejects.toThrow();
        }
    );

    it.failing("is retransmitted when the POS does not ACK", async () => {
        const { sim, loadKeys } = await startLoadKeys();

        await sim.elapse(ACK_TIMEOUT_MS);
        await sim.expectCommand("0800");
        await sim.sendAck();
        await sim.sendResponse(APPROVED_RESPONSE);
        await sim.expectAck();

        expect((await loadKeys).success).toBe(true);
    });

    it.failing(
        "acks and ignores frames for other commands while waiting",
        async () => {
            const { pos, sim, loadKeys } = await startLoadKeys();

            await sim.sendAck();
            await sim.sendResponse("0510|00|597029414300|80004133");
            await sim.expectAck();
            await sim.sendResponse(APPROVED_RESPONSE);
            await sim.expectAck();

            expect((await loadKeys).functionCode).toBe("0810");
            await disconnect(pos);
            await sim.assertNoMoreWrites();
        }
    );

    it("parses a real POS response with trailing separator and LRC equal to NACK", async () => {
        const { pos, sim, loadKeys } = await startLoadKeys();

        await sim.sendAck();
        await sim.sendBytes(REAL_POS_FRAME);
        await sim.expectAck();

        const response = await loadKeys;
        expect(response.success).toBe(true);
        expect(response.commerceCode).toBe(597029414300);
        expect(response.terminalId).toBe("IT750147");
        expect(response.rawResponse).toBe("0810|00|597029414300|IT750147|");
        await disconnect(pos);
        await sim.assertNoMoreWrites();
    });
});
