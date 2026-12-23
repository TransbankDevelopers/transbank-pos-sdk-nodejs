const { SerialPortMock } = require("serialport");
const Transbank = require("../../src/index");
const { MODEL, PosSimulator, settle } = require("./posSimulator");

const PORT_PATH = "/dev/mock-pos";
const DEFAULT_COMMAND_TIMEOUT_MS = 150000;

const createPos = (model) =>
    model === MODEL.INTEGRADO
        ? new Transbank.POSIntegrado()
        : new Transbank.POSAutoservicio();

const track = (promise) => {
    const state = { settled: false, value: undefined, error: undefined };

    const tracked = promise.then(
        (value) => {
            state.settled = true;
            state.value = value;

            return value;
        },
        (error) => {
            state.settled = true;
            state.error = error;
            throw error;
        }
    );

    tracked.catch(() => undefined);

    return Object.assign(tracked, { state });
};

const closePos = async (pos) => {
    if (pos.isConnected()) {
        await pos.disconnect();
    }

    pos.raw_parser()?.removeAllListeners();
    pos.raw_parser()?.destroy?.();
    pos.raw_serial_port()?.removeAllListeners();
};

function setupCharacterization() {
    const opened = [];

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

    const open = async (model) => {
        const pos = createPos(model);
        opened.push(pos);
        const sim = new PosSimulator(pos, model);
        const connecting = track(pos.connect(PORT_PATH));
        await sim.expectCommand("0100");
        await sim.sendAck();
        await connecting;

        return { pos, sim };
    };

    const disconnect = async (pos) => {
        await pos.disconnect();
        await settle();
    };

    const finish = async (pos, sim) => {
        await disconnect(pos);
        await sim.assertNoMoreWrites();
    };

    return {
        connectAutoservicio: () => open(MODEL.AUTOSERVICIO),
        connectIntegrado: () => open(MODEL.INTEGRADO),
        disconnect,
        finish
    };
}

module.exports = {
    DEFAULT_COMMAND_TIMEOUT_MS,
    PORT_PATH,
    setupCharacterization,
    track
};
