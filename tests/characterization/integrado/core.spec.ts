import { describe, expect, it } from "@jest/globals";
import {
    DEFAULT_COMMAND_TIMEOUT_MS,
    setupCharacterization,
    track
} from "../../support/characterization";

const RESPONSE = "0810|00|597029414300|80004133";
const LATE_DETAIL_RESPONSE = "0261|11||||||||||||||||||";
const CONFIGURED_TIMEOUT_MS = 5000;
const NOT_RETRANSMITTED_TIMEOUT_MS = 10000;
const ACK_TIMEOUT_MS = 1000;

const { connectIntegrado, disconnect } = setupCharacterization();

describe("Integrado characterization - core - poll", () => {
    it("poll sends the expected command and completes on ACK", async () => {
        const { pos, sim } = await connectIntegrado();

        const poll = track(pos.poll());
        await sim.expectCommand("0100");
        await sim.sendAck();

        await expect(poll).resolves.toBe(true);
        await disconnect(pos);
        await sim.assertNoMoreWrites();
    });

    it.failing(
        "poll fails with timeout after 150 seconds without ACK",
        async () => {
            const { pos, sim } = await connectIntegrado();

            const poll = track(pos.poll());
            await sim.expectCommand("0100");
            await sim.elapse(DEFAULT_COMMAND_TIMEOUT_MS - 1);
            expect(poll.state.settled).toBe(false);
            await sim.elapse(1);

            await expect(poll).rejects.toThrow();
        }
    );

    it.failing(
        "poll fails with the configured timeout without ACK",
        async () => {
            const { pos, sim } = await connectIntegrado();
            pos.posTimeout = CONFIGURED_TIMEOUT_MS;

            const poll = track(pos.poll());
            await sim.expectCommand("0100");
            await sim.elapse(CONFIGURED_TIMEOUT_MS - 1);
            expect(poll.state.settled).toBe(false);
            await sim.elapse(1);

            await expect(poll).rejects.toThrow();
        }
    );

    it.failing("poll is retransmitted when the POS answers NACK", async () => {
        const { pos, sim } = await connectIntegrado();

        const poll = track(pos.poll());
        await sim.expectCommand("0100");
        await sim.sendNack();
        await sim.expectCommand("0100");
        await sim.sendAck();

        await expect(poll).resolves.toBe(true);
        await disconnect(pos);
        await sim.assertNoMoreWrites();
    });

    it.failing(
        "poll fails right away when the connection closes before ACK",
        async () => {
            const { pos, sim } = await connectIntegrado();

            const poll = track(pos.poll());
            await sim.expectCommand("0100");
            await (await sim.binding()).close();
            await sim.elapse(0);

            expect(poll.state.settled).toBe(true);
            await expect(poll).rejects.toThrow();
        }
    );
});

describe("Integrado characterization - core - normal mode", () => {
    it("set normal mode sends the expected command and completes on ACK", async () => {
        const { pos, sim } = await connectIntegrado();

        const normalMode = track(pos.changeToNormalMode());
        await sim.expectCommand("0300");
        await sim.sendAck();

        await expect(normalMode).resolves.toBe(true);
        await disconnect(pos);
        await sim.assertNoMoreWrites();
    });

    it.failing(
        "set normal mode fails with timeout after 150 seconds without ACK",
        async () => {
            const { pos, sim } = await connectIntegrado();

            const normalMode = track(pos.changeToNormalMode());
            await sim.expectCommand("0300");
            await sim.elapse(DEFAULT_COMMAND_TIMEOUT_MS - 1);
            expect(normalMode.state.settled).toBe(false);
            await sim.elapse(1);

            await expect(normalMode).rejects.toThrow();
        }
    );

    it.failing("set normal mode is not retransmitted without ACK", async () => {
        const { pos, sim } = await connectIntegrado();
        pos.posTimeout = NOT_RETRANSMITTED_TIMEOUT_MS;

        const normalMode = track(pos.changeToNormalMode());
        await sim.expectCommand("0300");
        await sim.assertNoWriteWithin(NOT_RETRANSMITTED_TIMEOUT_MS - 1000);
        expect(normalMode.state.settled).toBe(false);
        await sim.elapse(1000);

        await expect(normalMode).rejects.toThrow();
    });
});

describe("Integrado characterization - core - connection", () => {
    it("acks valid frames without a command in progress", async () => {
        const { pos, sim } = await connectIntegrado();

        await sim.sendResponse(RESPONSE);
        await sim.expectAck();

        await disconnect(pos);
        await sim.assertNoMoreWrites();
    });

    it("disconnect releases the port before returning", async () => {
        const { pos, sim } = await connectIntegrado();
        const binding = await sim.binding();

        await pos.disconnect();

        expect(binding.isOpen).toBe(false);
    });

    it.failing(
        "poll is retransmitted when a late frame arrives instead of ACK",
        async () => {
            const { pos, sim } = await connectIntegrado();

            const poll = track(pos.poll());
            await sim.expectCommand("0100");
            await sim.sendResponse(LATE_DETAIL_RESPONSE);
            await sim.expectAck();
            await sim.elapse(ACK_TIMEOUT_MS);
            await sim.expectCommand("0100");
            await sim.sendAck();

            await expect(poll).resolves.toBe(true);
            await disconnect(pos);
            await sim.assertNoMoreWrites();
        }
    );
});
