import { describe, expect, it } from "@jest/globals";
import {
    DEFAULT_COMMAND_TIMEOUT_MS,
    setupCharacterization,
    track
} from "../../support/characterization";
import { buildFrameWithInvalidLrc } from "../../support/frames";

const RESPONSE = "0810|00|597029414300|IM750164";
const CONFIGURED_TIMEOUT_MS = 5000;

describe("Autoservicio characterization - core", () => {
    const { connectAutoservicio, disconnect } = setupCharacterization();

    it("poll sends the expected command and completes on ACK", async () => {
        const { pos, sim } = await connectAutoservicio();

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
            const { pos, sim } = await connectAutoservicio();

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
            const { pos, sim } = await connectAutoservicio();
            pos.posTimeout = CONFIGURED_TIMEOUT_MS;

            const poll = track(pos.poll());
            await sim.expectCommand("0100");
            await sim.elapse(CONFIGURED_TIMEOUT_MS - 1);
            expect(poll.state.settled).toBe(false);
            await sim.elapse(1);

            await expect(poll).rejects.toThrow();
        }
    );

    it.failing(
        "poll fails right away when the connection closes before ACK",
        async () => {
            const { pos, sim } = await connectAutoservicio();

            const poll = track(pos.poll());
            await sim.expectCommand("0100");
            await (await sim.binding()).close();
            await sim.elapse(0);

            expect(poll.state.settled).toBe(true);
            await expect(poll).rejects.toThrow();
        }
    );

    it("initialization sends the expected command and completes on ACK", async () => {
        const { pos, sim } = await connectAutoservicio();

        const initialization = track(pos.initialization());
        await sim.expectCommand("0070");
        await sim.sendAck();

        await expect(initialization).resolves.toBe(true);
        await disconnect(pos);
        await sim.assertNoMoreWrites();
    });

    it.failing(
        "initialization fails with timeout after 150 seconds without ACK",
        async () => {
            const { pos, sim } = await connectAutoservicio();

            const initialization = track(pos.initialization());
            await sim.expectCommand("0070");
            await sim.elapse(DEFAULT_COMMAND_TIMEOUT_MS - 1);
            expect(initialization.state.settled).toBe(false);
            await sim.elapse(1);

            await expect(initialization).rejects.toThrow();
        }
    );
});

describe("Autoservicio characterization - link", () => {
    const { connectAutoservicio, disconnect } = setupCharacterization();

    it("acks valid frames without a command in progress", async () => {
        const { pos, sim } = await connectAutoservicio();

        await sim.sendResponse(RESPONSE);
        await sim.expectAck();

        await disconnect(pos);
        await sim.assertNoMoreWrites();
    });

    it.failing(
        "nacks invalid frames without a command in progress",
        async () => {
            const { pos, sim } = await connectAutoservicio();

            await sim.sendBytes(buildFrameWithInvalidLrc(RESPONSE));
            await sim.expectNack();

            await disconnect(pos);
            await sim.assertNoMoreWrites();
        }
    );

    it("disconnect releases the port before returning", async () => {
        const { pos, sim } = await connectAutoservicio();
        const binding = await sim.binding();

        await pos.disconnect();

        expect(binding.isOpen).toBe(false);
    });

    it("disconnect releases the port after a command", async () => {
        const { pos, sim } = await connectAutoservicio();
        const binding = await sim.binding();

        const poll = track(pos.poll());
        await sim.expectCommand("0100");
        await sim.sendAck();
        await poll;
        await pos.disconnect();

        expect(binding.isOpen).toBe(false);
    });
});
