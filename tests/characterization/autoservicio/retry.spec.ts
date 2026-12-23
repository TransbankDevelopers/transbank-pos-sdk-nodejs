import { describe, expect, it } from "@jest/globals";
import { setupCharacterization, track } from "../../support/characterization";

const DEFAULT_ACK_TIMEOUT_MS = 1000;
const CONFIGURED_ACK_TIMEOUT_MS = 300;
const LOAD_KEYS_RESPONSE = "0810|00|597029414300|IM750164";

const { connectAutoservicio, disconnect } = setupCharacterization();

describe("Autoservicio characterization - retry - command retransmission", () => {
    it.failing(
        "retransmits the command when the ACK does not arrive in time",
        async () => {
            const { pos, sim } = await connectAutoservicio();
            pos.ackTimeout = CONFIGURED_ACK_TIMEOUT_MS;

            const poll = track(pos.poll());
            await sim.expectCommand("0100");
            await sim.assertNoWriteWithin(CONFIGURED_ACK_TIMEOUT_MS - 1);
            await sim.elapse(1);
            await sim.expectCommand("0100");
            await sim.sendAck();

            await expect(poll).resolves.toBe(true);
            await disconnect(pos);
            await sim.assertNoMoreWrites();
        }
    );

    it.failing("retransmits one second after by default", async () => {
        const { pos, sim } = await connectAutoservicio();

        const poll = track(pos.poll());
        await sim.expectCommand("0100");
        await sim.assertNoWriteWithin(DEFAULT_ACK_TIMEOUT_MS - 1);
        await sim.elapse(1);
        await sim.expectCommand("0100");
        await sim.sendAck();

        await expect(poll).resolves.toBe(true);
    });

    it.failing(
        "retransmits the command when the POS answers NACK",
        async () => {
            const { pos, sim } = await connectAutoservicio();

            const loadKeys = track(pos.loadKeys());
            await sim.expectCommand("0800");
            await sim.sendNack();
            await sim.expectCommand("0800");
            await sim.sendAck();
            await sim.sendResponse(LOAD_KEYS_RESPONSE);
            await sim.expectAck();

            expect((await loadKeys).success).toBe(true);
            await disconnect(pos);
            await sim.assertNoMoreWrites();
        }
    );

    it.failing(
        "stops retransmitting after the configured retries",
        async () => {
            const { pos, sim } = await connectAutoservicio();
            pos.posTimeout = 10000;

            const poll = track(pos.poll());
            await sim.expectCommand("0100");
            await sim.elapse(DEFAULT_ACK_TIMEOUT_MS);
            await sim.expectCommand("0100");
            await sim.elapse(DEFAULT_ACK_TIMEOUT_MS);
            await sim.expectCommand("0100");
            await sim.assertNoWriteWithin(9000);

            await expect(poll).rejects.toThrow();
        }
    );
});

describe("Autoservicio characterization - retry - no retransmission", () => {
    it("does not retransmit when retries are disabled", async () => {
        const { pos, sim } = await connectAutoservicio();
        pos.posTimeout = 5000;

        const poll = track(pos.poll());
        await sim.expectCommand("0100");
        await sim.assertNoWriteWithin(4000);

        await expect(poll).rejects.toThrow();
    });

    it("does not retransmit after the response arrives without ACK", async () => {
        const { pos, sim } = await connectAutoservicio();

        const loadKeys = track(pos.loadKeys());
        await sim.expectCommand("0800");
        await sim.sendResponse(LOAD_KEYS_RESPONSE);
        await sim.expectAck();
        await sim.assertNoWriteWithin(5000);

        expect((await loadKeys).success).toBe(true);
    });

    it("does not retransmit a sale when the ACK does not arrive in time", async () => {
        const { pos, sim } = await connectAutoservicio();
        pos.posTimeout = 10000;

        const sale = track(pos.sale(1000, "123456"));
        await sim.expectCommand("0200|1000|123456|0|0");
        await sim.assertNoWriteWithin(9000);

        await expect(sale).rejects.toThrow();
    });

    it.failing(
        "does not retransmit a multicode sale when the ACK does not arrive in time",
        async () => {
            const { pos, sim } = await connectAutoservicio();
            pos.posTimeout = 10000;

            const sale = track(pos.multicodeSale(1000, "123456", null));
            await sim.expectCommand("0270|1000|123456|0|0|");
            await sim.assertNoWriteWithin(9000);

            await expect(sale).rejects.toThrow();
        }
    );

    it("does not retransmit initialization when the ACK does not arrive in time", async () => {
        const { pos, sim } = await connectAutoservicio();
        pos.posTimeout = 10000;

        const initialization = track(pos.initialization());
        await sim.expectCommand("0070");
        await sim.assertNoWriteWithin(9000);

        await expect(initialization).rejects.toThrow();
    });
});

describe("Autoservicio characterization - retry - transaction retransmission", () => {
    it.failing("retransmits a sale when the POS answers NACK", async () => {
        const { pos, sim } = await connectAutoservicio();

        const sale = track(pos.sale(1000, "123456"));
        await sim.expectCommand("0200|1000|123456|0|0");
        await sim.sendNack();
        await sim.expectCommand("0200|1000|123456|0|0");
        await sim.sendAck();
        await sim.sendResponse("0210|00");
        await sim.expectAck();

        expect((await sale).success).toBe(true);
    });

    it.failing(
        "retransmits last sale when the ACK does not arrive in time",
        async () => {
            const { pos, sim } = await connectAutoservicio();

            const lastSale = track(pos.getLastSale(false));
            await sim.expectCommand("0250|0");
            await sim.elapse(DEFAULT_ACK_TIMEOUT_MS);
            await sim.expectCommand("0250|0");
            await sim.sendAck();
            await sim.sendResponse("0260|11");
            await sim.expectAck();

            expect((await lastSale).responseCode).toBe(11);
        }
    );
});
