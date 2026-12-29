import Transbank from "../../src/index";
import { PORT_PATH, setupFakePort } from "./fakePort";
import { forgetOpenedPort } from "./openedPorts";
import { MODEL, PosSimulator, settle } from "./posSimulator";
import type { AnyPos, Model } from "./posSimulator";
import { track } from "./track";

export { track } from "./track";
export type { Tracked } from "./track";

export const DEFAULT_COMMAND_TIMEOUT_MS = 150000;

const closePos = async (pos: AnyPos): Promise<void> => {
    if (pos.isConnected()) {
        await pos.disconnect();
    }
};

export function setupCharacterization() {
    const opened: AnyPos[] = [];

    setupFakePort(async () => {
        for (const pos of opened.splice(0).reverse()) {
            await closePos(pos);
        }
    });

    const open = async <T extends AnyPos>(pos: T, model: Model) => {
        opened.push(pos);
        forgetOpenedPort();
        const sim = new PosSimulator(model);
        const connecting = track(pos.connect(PORT_PATH));
        await sim.expectCommand("0100");
        await sim.sendAck();
        await connecting;

        return { pos, sim };
    };

    const disconnect = async (pos: AnyPos): Promise<void> => {
        await pos.disconnect();
        await settle();
    };

    const finish = async (pos: AnyPos, sim: PosSimulator): Promise<void> => {
        await disconnect(pos);
        await sim.assertNoMoreWrites();
    };

    return {
        connectAutoservicio: () =>
            open(new Transbank.POSAutoservicio(), MODEL.AUTOSERVICIO),
        connectIntegrado: () =>
            open(new Transbank.POSIntegrado(), MODEL.INTEGRADO),
        disconnect,
        finish
    };
}
