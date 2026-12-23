import { afterEach, beforeEach, jest } from "@jest/globals";
import { SerialPortMock } from "serialport";
import Transbank from "../../src/index";
import { MODEL, PosSimulator, settle } from "./posSimulator";
import type { AnyPos, Model } from "./posSimulator";

export const PORT_PATH = "/dev/mock-pos";
export const DEFAULT_COMMAND_TIMEOUT_MS = 150000;

export type TrackedState<T> = {
    settled: boolean;
    value: T | undefined;
    error: unknown;
};

export type Tracked<T> = Promise<T> & { state: TrackedState<T> };

export const track = <T>(promise: Promise<T>): Tracked<T> => {
    const state: TrackedState<T> = {
        settled: false,
        value: undefined,
        error: undefined
    };

    const tracked = promise.then(
        (value) => {
            state.settled = true;
            state.value = value;

            return value;
        },
        (error: unknown) => {
            state.settled = true;
            state.error = error;
            throw error;
        }
    );

    tracked.catch(() => undefined);

    return Object.assign(tracked, { state });
};

const closePos = async (pos: AnyPos): Promise<void> => {
    if (pos.isConnected()) {
        await pos.disconnect();
    }

    pos.raw_parser()?.removeAllListeners();
    pos.raw_parser()?.destroy();
    pos.raw_serial_port()?.removeAllListeners();
};

export function setupCharacterization() {
    const opened: AnyPos[] = [];

    beforeEach(() => {
        jest.useFakeTimers({
            doNotFake: ["nextTick", "setImmediate", "queueMicrotask"]
        });
        SerialPortMock.binding.reset();
        SerialPortMock.binding.createPort(PORT_PATH, {
            echo: false,
            record: true
        });
    });

    afterEach(async () => {
        for (const pos of opened.splice(0).reverse()) {
            await closePos(pos);
        }

        jest.clearAllTimers();
        jest.useRealTimers();
    });

    const open = async <T extends AnyPos>(pos: T, model: Model) => {
        opened.push(pos);
        const sim = new PosSimulator(pos, model);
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
