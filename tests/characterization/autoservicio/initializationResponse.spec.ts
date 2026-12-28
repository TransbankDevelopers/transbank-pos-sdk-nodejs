import { describe, expect, it } from "@jest/globals";
import { setupCharacterization, track } from "../../support/characterization";

const APPROVED_RESPONSE = "1080|90|03022026|111543";

describe("Autoservicio characterization - initialization response", () => {
    const { connectAutoservicio, disconnect } = setupCharacterization();

    const initializationResponse = async (payload: string) => {
        const { pos, sim } = await connectAutoservicio();
        const response = track(pos.initializationResponse());
        await sim.expectCommand("0080");
        await sim.sendAck();
        await sim.sendResponse(payload);
        await sim.expectAck();
        await disconnect(pos);
        await sim.assertNoMoreWrites();

        return response;
    };

    it("sends the expected command and parses the approved response", async () => {
        const response = await initializationResponse(APPROVED_RESPONSE);

        expect(response).toStrictEqual({
            functionCode: "1080",
            responseCode: 90,
            transactionDate: "03022026",
            transactionTime: "111543",
            responseMessage: "Inicialización Exitosa",
            success: true,
            rawResponse: APPROVED_RESPONSE
        });
    });

    it("returns a valid response", async () => {
        const response = await initializationResponse(
            "1080|90|06102025|151913"
        );

        expect(response.responseCode).toBe(90);
        expect(response.transactionDate).toBe("06102025");
        expect(response.transactionTime).toBe("151913");
    });

    it("reports a failed initialization", async () => {
        const response = await initializationResponse(
            "1080|91|06102025|151913"
        );

        expect(response.success).toBe(false);
        expect(response.responseMessage).toBe("Inicialización Fallida");
    });

    it("keeps an invalid real date", async () => {
        const response = await initializationResponse(
            "1080|90|00000000|000000"
        );

        expect(response.transactionDate).toBe("00000000");
        expect(response.transactionTime).toBe("000000");
    });

    it("keeps a real date without time", async () => {
        const response = await initializationResponse("1080|90|03022026");

        expect(response.transactionDate).toBe("03022026");
        expect(response.transactionTime).toBeNull();
    });

    it("returns null without real date", async () => {
        const response = await initializationResponse("1080|90");

        expect(response.transactionDate).toBeNull();
        expect(response.transactionTime).toBeNull();
    });

    it.failing(
        "fails as malformed when the response code is not numeric",
        async () => {
            await expect(
                initializationResponse("1080|XX|03022026|111543")
            ).rejects.toThrow();
        }
    );
});
