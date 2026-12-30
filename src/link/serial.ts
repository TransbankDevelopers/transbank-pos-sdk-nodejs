import { Session } from "./index.js";
import type { LinkConfig, SessionDependencies } from "./index.js";
import { SerialTransport } from "./transport/serial.js";
import type { SerialOptions } from "./transport/serial.js";

export { listSerialPorts } from "./transport/serial.js";
export type { SerialPortInfo } from "./transport/serial.js";

export const createSerialSession = (
    options: SerialOptions,
    config: LinkConfig,
    dependencies: SessionDependencies = {}
): Session => new Session(new SerialTransport(options), config, dependencies);
