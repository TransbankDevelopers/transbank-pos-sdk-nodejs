import { jest } from "@jest/globals";
import type * as SerialPortModule from "serialport";

jest.unstable_mockModule("serialport", () => {
    const actual = jest.requireActual<typeof SerialPortModule>("serialport");

    return {
        ...actual,
        SerialPort: actual.SerialPortMock
    };
});
