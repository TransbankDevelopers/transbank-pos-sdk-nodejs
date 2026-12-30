import { expect } from "@jest/globals";
import { track } from "./track.js";
import { PORT_PATH, setupFakePort } from "./fakePort.js";
import { PosSimulator } from "./posSimulator.js";
import type { Model } from "./posSimulator.js";

type TestedPos = {
    connect: (port: string) => Promise<void>;
    disconnect: () => Promise<void>;
};

type Options = { timeoutMs?: number; ackRetries?: number };

export const setupModel = <P extends TestedPos>(
    create: (options: Options) => P,
    model: Model
) => {
    const created: P[] = [];

    setupFakePort(async () => {
        for (const pos of created.splice(0)) {
            await pos.disconnect();
        }
    });

    const connect = async (options: Options = {}) => {
        const pos = create(options);
        created.push(pos);
        const sim = new PosSimulator(model);
        const connecting = track(pos.connect(PORT_PATH));
        await sim.expectCommand("0100");
        await sim.sendAck();
        await connecting;

        return { pos, sim };
    };

    const run = async <T>(
        operation: (pos: P) => Promise<T>,
        command: string,
        response: string
    ): Promise<T> => {
        const { pos, sim } = await connect();
        const result = track(operation(pos));
        await sim.expectCommand(command);
        await sim.sendAck();
        await sim.sendResponse(response);
        await sim.expectAck();
        await sim.assertNoMoreWrites();

        return result;
    };

    const expectNotRepeated = async (
        operation: (pos: P) => Promise<unknown>,
        command: string
    ): Promise<void> => {
        const { pos, sim } = await connect();
        void track(operation(pos));
        await sim.expectCommand(command);
        await sim.assertNoWriteWithin(10_000);
    };

    const expectRepeated = async (
        operation: (pos: P) => Promise<unknown>,
        command: string
    ): Promise<void> => {
        const { pos, sim } = await connect();
        void track(operation(pos));
        await sim.expectCommand(command);
        await sim.elapse(1000);
        await sim.expectCommand(command);
    };

    const expectInvalid = async (
        operation: (pos: P) => Promise<unknown>,
        field: string
    ): Promise<void> => {
        const { pos, sim } = await connect();
        const result = track(operation(pos));

        await expect(result).rejects.toMatchObject({
            name: "InvalidRequestError",
            field
        });
        await sim.assertNoMoreWrites();
    };

    return { connect, run, expectNotRepeated, expectRepeated, expectInvalid };
};
