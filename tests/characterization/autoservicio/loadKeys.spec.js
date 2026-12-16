const {
    DEFAULT_COMMAND_TIMEOUT_MS,
    setupCharacterization,
    track
} = require("../../support/characterization");
const {
    ACK,
    buildFrameWithInvalidLrc,
    buildResponseFrame
} = require("../../support/frames");

const APPROVED_RESPONSE = "0810|00|597029414300|IM750164";

describe("Autoservicio characterization - load keys", () => {
    const { connectAutoservicio, disconnect } = setupCharacterization();

    const startLoadKeys = async () => {
        const { pos, sim } = await connectAutoservicio();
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
            terminalId: "IM750164",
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

            const response = await loadKeys;
            expect(response.functionCode).toBe("0810");
            expect(response.success).toBe(true);
            expect(response.terminalId).toBe("IM750164");
            await disconnect(pos);
            await sim.assertNoMoreWrites();
        }
    );

    it.failing(
        "does not ACK until a fragmented response is complete",
        async () => {
            const { sim, loadKeys } = await startLoadKeys();
            const frame = buildResponseFrame(APPROVED_RESPONSE);
            const half = Math.floor(frame.length / 2);

            await sim.sendAck();
            await sim.sendBytes(frame.subarray(0, half));
            await sim.assertNoWriteWithin(1000);
            await sim.sendBytes(frame.subarray(half));
            await sim.expectAck();

            expect((await loadKeys).terminalId).toBe("IM750164");
        }
    );

    it.failing("accepts ACK and response in a single read", async () => {
        const { pos, sim, loadKeys } = await startLoadKeys();

        await sim.sendBytes(
            Buffer.concat([
                Buffer.from([ACK]),
                buildResponseFrame(APPROVED_RESPONSE)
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

    it.failing(
        "nacks an invalid frame and acks a valid frame in a single read",
        async () => {
            const { pos, sim, loadKeys } = await startLoadKeys();

            await sim.sendAck();
            await sim.sendBytes(
                Buffer.concat([
                    buildFrameWithInvalidLrc(APPROVED_RESPONSE),
                    buildResponseFrame(APPROVED_RESPONSE)
                ])
            );
            await sim.expectNack();
            await sim.expectAck();

            expect((await loadKeys).success).toBe(true);
            await disconnect(pos);
            await sim.assertNoMoreWrites();
        }
    );

    it("returns an unsuccessful response for an unknown response code", async () => {
        const { sim, loadKeys } = await startLoadKeys();

        await sim.sendAck();
        await sim.sendResponse("0810|99|597029414300|IM750164");
        await sim.expectAck();

        const response = await loadKeys;
        expect(response.responseCode).toBe(99);
        expect(response.success).toBe(false);
        expect(response.responseMessage).toBeNull();
    });

    it("returns an unsuccessful response for rejected load keys", async () => {
        const { sim, loadKeys } = await startLoadKeys();

        await sim.sendAck();
        await sim.sendResponse("0810|26|597029414300|IM750164");
        await sim.expectAck();

        const response = await loadKeys;
        expect(response.success).toBe(false);
        expect(response.responseMessage).toBe("Debe Cargar Llaves");
    });

    it("returns null for missing fields", async () => {
        const { sim, loadKeys } = await startLoadKeys();

        await sim.sendAck();
        await sim.sendResponse("0810|00| ");
        await sim.expectAck();

        const response = await loadKeys;
        expect(response.success).toBe(true);
        expect(response.commerceCode).toBeNull();
        expect(response.terminalId).toBeNull();
    });

    it.failing(
        "fails as malformed when the response code is not numeric",
        async () => {
            const { sim, loadKeys } = await startLoadKeys();

            await sim.sendAck();
            await sim.sendResponse("0810|XX|597029414300|IM750164");
            await sim.expectAck();

            await expect(loadKeys).rejects.toThrow();
        }
    );

    it.failing(
        "fails as malformed when the response code is missing",
        async () => {
            const { sim, loadKeys } = await startLoadKeys();

            await sim.sendAck();
            await sim.sendResponse("0810");
            await sim.expectAck();

            await expect(loadKeys).rejects.toThrow();
        }
    );

    it("fails with timeout when only the ACK arrives", async () => {
        const { sim, loadKeys } = await startLoadKeys();

        await sim.sendAck();
        await sim.elapse(DEFAULT_COMMAND_TIMEOUT_MS);

        await expect(loadKeys).rejects.toThrow();
    });

    it.failing(
        "acks and ignores frames for other commands while waiting",
        async () => {
            const { pos, sim, loadKeys } = await startLoadKeys();

            await sim.sendAck();
            await sim.sendResponse("0510|00|597029414300|IM750164");
            await sim.expectAck();
            await sim.sendResponse(APPROVED_RESPONSE);
            await sim.expectAck();

            expect((await loadKeys).functionCode).toBe("0810");
            await disconnect(pos);
            await sim.assertNoMoreWrites();
        }
    );
});
