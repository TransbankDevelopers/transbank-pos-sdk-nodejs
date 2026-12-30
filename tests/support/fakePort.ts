import { afterEach, beforeEach, jest } from "@jest/globals";
import { SerialPortMock } from "serialport";
import { forgetOpenedPort } from "./openedPorts.js";

export const PORT_PATH = "/dev/mock-pos";

export const setupFakePort = (closeAll: () => Promise<void>): void => {
    beforeEach(() => {
        jest.useFakeTimers({
            doNotFake: ["nextTick", "setImmediate", "queueMicrotask"]
        });
        SerialPortMock.binding.reset();
        forgetOpenedPort();
        SerialPortMock.binding.createPort(PORT_PATH, {
            echo: false,
            record: true
        });
    });

    afterEach(async () => {
        await closeAll();
        jest.clearAllTimers();
        jest.useRealTimers();
    });
};
