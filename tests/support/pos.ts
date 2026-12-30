import { Pos } from "../../src/pos.js";
import type { ConnectionModel } from "../../src/connection.js";
import type { PosOptions } from "../../src/pos.js";
import { track } from "./track.js";
import { PORT_PATH, setupFakePort } from "./fakePort.js";
import { MODEL, PosSimulator, settle } from "./posSimulator.js";

const AUTOSERVICIO_MODEL: ConnectionModel = {
    baudRate: 19200,
    responseLrc: "includesStx"
};

const INTEGRADO_MODEL: ConnectionModel = {
    baudRate: 115200,
    responseLrc: "excludesStx"
};

export { INTEGRADO_MODEL };

export class TestPos extends Pos {
    constructor(options: PosOptions = {}, model = AUTOSERVICIO_MODEL) {
        super(model, options);
    }
}

export const setupPos = () => {
    const created: Pos[] = [];

    setupFakePort(async () => {
        for (const pos of created.splice(0)) {
            await pos.disconnect();
        }
    });

    const startPos = async (options: PosOptions = {}) => {
        const pos = new TestPos(options);
        created.push(pos);
        const sim = new PosSimulator(MODEL.AUTOSERVICIO);
        const connecting = track(pos.connect(PORT_PATH));
        await sim.expectCommand("0100");

        return { pos, sim, connecting };
    };

    const connectPos = async (options: PosOptions = {}) => {
        const { pos, sim, connecting } = await startPos(options);
        await sim.sendAck();
        await connecting;

        return { pos, sim };
    };

    const createPos = (
        options: PosOptions = {},
        model = AUTOSERVICIO_MODEL
    ): TestPos => {
        const pos = new TestPos(options, model);
        created.push(pos);

        return pos;
    };

    return { startPos, connectPos, createPos };
};

export const reconnect = async (pos: Pos, sim: PosSimulator) => {
    const connecting = track(pos.connect(PORT_PATH));
    await settle();
    await sim.restart();
    await sim.expectCommand("0100");
    await sim.sendAck();
    await connecting;
};
