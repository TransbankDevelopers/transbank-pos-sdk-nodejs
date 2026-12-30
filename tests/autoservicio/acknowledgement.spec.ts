import { describe, expect, it } from "@jest/globals";
import { setupAutoservicio } from "../support/autoservicio.js";
import { buildFrameWithInvalidLrc } from "../support/frames.js";
import { track } from "../support/track.js";

const COMMAND = "0200|1000|123456|0|0";
const APPROVED = "0210|00";
const DEFAULT_TIMEOUT_MS = 150_000;

const { connect } = setupAutoservicio();

const startSale = async (ackRetries: number) => {
    const { pos, sim } = await connect({ ackRetries });
    const sale = track(pos.sale({ amount: 1000, ticket: "123456" }));
    await sim.expectCommand(COMMAND);

    return { pos, sim, sale };
};

describe("PosAutoservicio sale acknowledgement", () => {
    it("sends the sale again when the POS answers NACK", async () => {
        const { sim, sale } = await startSale(3);

        await sim.sendNack();
        await sim.expectCommand(COMMAND);
        await sim.acknowledgeAndRespond(APPROVED);

        await expect(sale).resolves.toHaveProperty("raw", APPROVED);
    });

    it("tells that the POS never accepted the sale", async () => {
        const { sim, sale } = await startSale(1);
        await sim.sendNack();
        await sim.expectCommand(COMMAND);

        await sim.sendNack();

        await expect(sale).rejects.toHaveProperty("name", "RejectedError");
        await sim.assertNoMoreWrites();
    });

    it("never sends the sale again after the ACK timeout", async () => {
        const { sim, sale } = await startSale(3);
        await sim.elapse(1500);

        await sim.sendNack();
        await sim.assertNoMoreWrites();
        await sim.sendResponse(APPROVED);
        await sim.expectAck();

        await expect(sale).resolves.toHaveProperty("raw", APPROVED);
    });

    it("tells that the POS received a sale whose answer fails", async () => {
        const { pos, sim, sale } = await startSale(3);
        await sim.sendAck();
        const port = await sim.binding();
        port.write = () => Promise.reject(new Error("Write error"));

        await sim.sendBytes(buildFrameWithInvalidLrc(APPROVED));

        await expect(sale).rejects.toMatchObject({
            name: "ConnectionError",
            message: "The port was closed before the command finished.",
            isAcknowledged: true
        });
        expect(pos.connectedPort).toBeNull();
    });

    it("rejects the sale when disconnecting", async () => {
        const { pos, sim, sale } = await startSale(3);
        await sim.sendAck();

        await pos.disconnect();

        await expect(sale).rejects.toMatchObject({
            name: "ConnectionError",
            isAcknowledged: true
        });
    });
});

describe("PosAutoservicio response without ACK", () => {
    it("never sends an answered sale again", async () => {
        const { sim, sale } = await startSale(3);
        await sim.sendResponse(APPROVED);
        await sim.expectAck();
        await sale;

        await sim.sendNack();

        await expect(sim.assertNoWriteWithin(5000)).resolves.toBeUndefined();
    });

    it("accepts the next command right after the response", async () => {
        const { pos, sim, sale } = await startSale(3);
        await sim.sendResponse(APPROVED);
        await sim.expectAck();
        await sale;

        const lastSale = track(pos.lastSale());
        await sim.expectCommand("0250|0");
        await sim.acknowledgeAndRespond("0260|00");

        await expect(lastSale).resolves.toHaveProperty("raw", "0260|00");
    });

    it("does not repeat an answered command", async () => {
        const { pos, sim } = await connect();
        const loadKeys = track(pos.loadKeys());
        await sim.expectCommand("0800");
        await sim.sendResponse("0810|00");
        await sim.expectAck();
        await loadKeys;

        await expect(sim.assertNoWriteWithin(5000)).resolves.toBeUndefined();
    });
});

describe("PosAutoservicio command that ends with its ACK", () => {
    it("waits for the ACK until the command timeout", async () => {
        const { pos, sim } = await connect();
        const starting = track(pos.initialization());
        await sim.expectCommand("0070");
        await sim.elapse(DEFAULT_TIMEOUT_MS - 1000);
        const settledEarly = starting.state.settled;

        await sim.elapse(1000);

        expect(settledEarly).toBe(false);
        await expect(starting).rejects.toMatchObject({
            name: "TimeoutError",
            isAcknowledged: false
        });
    });
});
