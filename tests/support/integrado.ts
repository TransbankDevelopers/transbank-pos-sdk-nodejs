import { expect } from "@jest/globals";
import Transbank from "../../src/index";
import { track } from "./characterization";
import { PORT_PATH, setupFakePort } from "./fakePort";
import { MODEL, PosSimulator } from "./posSimulator";

export type PosIntegrado = Transbank.PosIntegrado;

type Options = ConstructorParameters<typeof Transbank.PosIntegrado>[0];

export const setupIntegrado = () => {
    const created: PosIntegrado[] = [];

    setupFakePort(async () => {
        for (const pos of created.splice(0)) {
            await pos.disconnect();
        }
    });

    const connect = async (options: Options = {}) => {
        const pos = new Transbank.PosIntegrado(options);
        created.push(pos);
        const sim = new PosSimulator(MODEL.INTEGRADO);
        const connecting = track(pos.connect(PORT_PATH));
        await sim.expectCommand("0100");
        await sim.sendAck();
        await connecting;

        return { pos, sim };
    };

    const run = async <T>(
        operation: (pos: PosIntegrado) => Promise<T>,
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
        operation: (pos: PosIntegrado) => Promise<unknown>,
        command: string
    ): Promise<void> => {
        const { pos, sim } = await connect();
        void track(operation(pos));
        await sim.expectCommand(command);
        await sim.assertNoWriteWithin(10_000);
    };

    const expectRepeated = async (
        operation: (pos: PosIntegrado) => Promise<unknown>,
        command: string
    ): Promise<void> => {
        const { pos, sim } = await connect();
        void track(operation(pos));
        await sim.expectCommand(command);
        await sim.elapse(1000);
        await sim.expectCommand(command);
    };

    const expectInvalid = async (
        operation: (pos: PosIntegrado) => Promise<unknown>,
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
