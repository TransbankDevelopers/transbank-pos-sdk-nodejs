import { afterEach, beforeEach } from "@jest/globals";
import Transbank from "../../../src/index";
import { SerialPortMock } from "serialport";
import { forgetOpenedPort } from "../../support/openedPorts";
import type { AnyPos } from "../../support/posSimulator";
import { PORT_PATH, cleanupPos } from "./mockPos";

export type SuiteContext = {
    createIntegrado: () => Transbank.POSIntegrado;
    createAutoservicio: () => Transbank.POSAutoservicio;
};

export function setupSuiteContext(): SuiteContext {
    let pos: AnyPos | null = null;

    beforeEach(() => {
        pos = null;
        SerialPortMock.binding.reset();
        forgetOpenedPort();
        SerialPortMock.binding.createPort(PORT_PATH, {
            echo: false,
            record: true
        });
    });

    afterEach(async () => {
        await cleanupPos(pos);
    });

    return {
        createIntegrado() {
            const integrado = new Transbank.POSIntegrado();
            pos = integrado;

            return integrado;
        },
        createAutoservicio() {
            const autoservicio = new Transbank.POSAutoservicio();
            pos = autoservicio;

            return autoservicio;
        }
    };
}
