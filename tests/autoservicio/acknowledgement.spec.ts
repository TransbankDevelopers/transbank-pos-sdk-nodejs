import { describe, expect, it } from "@jest/globals";
import { setupAutoservicio } from "../support/autoservicio";
import { buildFrameWithInvalidLrc } from "../support/frames";
import { track } from "../support/track";

const COMMAND = "0200|1000|123456|0|0";
const APPROVED = "0210|00";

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
