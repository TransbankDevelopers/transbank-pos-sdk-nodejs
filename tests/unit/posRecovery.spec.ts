import { describe, expect, it } from "@jest/globals";
import Transbank from "../../src/index";
import { setupCharacterization, track } from "../support/characterization";
import { STX, buildResponseFrame } from "../support/frames";
import { lastOpenedPort } from "../support/openedPorts";
import { MODEL, PosSimulator } from "../support/posSimulator";
import { callUntyped } from "../support/untyped";

const PORT_PATH = "/dev/mock-pos";
const CONNECTION_LIMIT_MS = 4000;
const TIMEOUT_MS = 5000;
const FRAME_TIMEOUT_MS = 2000;
const SALE_COMMAND = "0200|1000|123456|0|0";
const RESPONSE = buildResponseFrame("0210|00");

const { connectAutoservicio, finish } = setupCharacterization();

const startConnection = async () => {
    const pos = new Transbank.POSAutoservicio();
    const sim = new PosSimulator(MODEL.AUTOSERVICIO);
    const connecting = track(pos.connect(PORT_PATH));
    await sim.expectCommand("0100");

    return { pos, sim, connecting };
};

const startSale = async () => {
    const { pos, sim } = await connectAutoservicio();
    pos.posTimeout = TIMEOUT_MS;
    const sale = track(pos.sale(1000, "123456"));
    await sim.expectCommand(SALE_COMMAND);

    return { pos, sim, sale };
};

describe("POSBase connection limit", () => {
    it("ends when a busy POS sends messages without ACK", async () => {
        const { pos, sim, connecting } = await startConnection();

        for (let elapsed = 0; elapsed < CONNECTION_LIMIT_MS; elapsed += 1000) {
            await sim.sendResponse("0900|80");
            await sim.elapse(900);
        }

        expect(connecting.state.settled).toBe(true);
        await expect(connecting).rejects.toThrow("ACK has not been received");
        expect(pos.connecting).toBe(false);
        expect(lastOpenedPort()?.isOpen).toBe(false);
    });

    it("ends when another device never stops a frame", async () => {
        const { sim, connecting } = await startConnection();
        await sim.sendBytes(Buffer.from([STX]));

        for (let elapsed = 0; elapsed < CONNECTION_LIMIT_MS; elapsed += 500) {
            await sim.sendBytes(Buffer.from("AAAA"));
            await sim.elapse(400);
        }

        expect(connecting.state.settled).toBe(true);
        await expect(connecting).rejects.toThrow("ACK has not been received");
    });
});

describe("POSBase after an invalid use", () => {
    it("accepts a command after a message that is not text", async () => {
        const { pos, sim } = await connectAutoservicio();

        const message = Buffer.from("0100");
        const sending = Promise.resolve(callUntyped(pos, "send", message));

        await expect(sending).rejects.toThrow(TypeError);
        const poll = track(pos.poll());
        await sim.expectCommand("0100");
        await sim.sendAck();

        await expect(poll).resolves.toBe(true);
        await finish(pos, sim);
    });

    it("accepts a command after a logger that throws", async () => {
        const { pos, sim } = await connectAutoservicio();
        pos.setDebug();

        pos.logger = {
            log: () => {
                throw new Error("Logger error");
            }
        };

        await expect(pos.poll()).rejects.toThrow("Logger error");
        pos.setDebug(false);

        const poll = track(pos.poll());
        await sim.expectCommand("0100");
        await sim.sendAck();

        await expect(poll).resolves.toBe(true);
    });

    it("closes the port when a port_opened listener throws", async () => {
        const { pos, sim, connecting } = await startConnection();

        pos.on("port_opened", () => {
            throw new Error("Listener error");
        });

        await sim.sendAck();

        await expect(connecting).rejects.toThrow("Listener error");
        expect(pos.isConnected()).toBe(false);
        expect(pos.getConnectedPort()).toBeNull();
        expect(lastOpenedPort()?.isOpen).toBe(false);
    });
});

describe("POSBase timeout while a response arrives", () => {
    it("keeps the response that ends after the timeout", async () => {
        const { pos, sim, sale } = await startSale();
        await sim.sendAck();
        await sim.elapse(TIMEOUT_MS - 200);
        await sim.sendBytes(RESPONSE.subarray(0, 5));
        await sim.elapse(500);
        const settledEarly = sale.state.settled;

        await sim.sendBytes(RESPONSE.subarray(5));
        await sim.expectAck();

        expect(settledEarly).toBe(false);
        await expect(sale).resolves.toMatchObject({ success: true });
        await finish(pos, sim);
    });

    it("fails when that response never ends", async () => {
        const { sim, sale } = await startSale();
        await sim.sendAck();
        await sim.elapse(TIMEOUT_MS - 200);
        await sim.sendBytes(RESPONSE.subarray(0, 5));

        await sim.elapse(FRAME_TIMEOUT_MS + 200);

        expect(sale.state.settled).toBe(true);
        await expect(sale).rejects.toThrow("in 5 seconds");
    });
});

describe("POSBase lost results", () => {
    it("completes a sale after a truncated intermediate", async () => {
        const { pos, sim, sale } = await startSale();
        await sim.sendAck();
        await sim.sendBytes(buildResponseFrame("0900|80").subarray(0, 6));

        await sim.sendBytes(RESPONSE);
        await sim.expectAck();

        await expect(sale).resolves.toMatchObject({ success: true });
        await finish(pos, sim);
    });
});
