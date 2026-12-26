import { Session } from ".";
import type { LinkConfig, SessionDependencies } from ".";
import { SerialTransport } from "./transport/serial";
import type { SerialOptions } from "./transport/serial";

export { listSerialPorts } from "./transport/serial";
export type { SerialPortInfo } from "./transport/serial";

export const createSerialSession = (
    options: SerialOptions,
    config: LinkConfig,
    dependencies: SessionDependencies = {}
): Session => new Session(new SerialTransport(options), config, dependencies);
