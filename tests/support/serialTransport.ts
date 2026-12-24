import { SerialPortMock } from "serialport";
import { SerialTransport } from "../../src/link/transport/serial";
import { settle } from "./posSimulator";

export const PORT_PATH = "/dev/mock-pos";

export const createHandlers = () => {
    const received: string[] = [];
    const closed: (string | null)[] = [];

    return {
        received,
        closed,
        onData: (bytes: Uint8Array) => {
            received.push(Buffer.from(bytes).toString());
        },
        onClose: (error: Error | null) => {
            closed.push(error?.message ?? null);
        }
    };
};

export const createTransport = (): SerialTransport =>
    new SerialTransport({ path: PORT_PATH, baudRate: 19200 });

export const bindingOf = (transport: SerialTransport) => {
    const port: unknown = transport.serialPort;

    if (!(port instanceof SerialPortMock) || !port.port) {
        throw new Error("The mock port is not open");
    }

    return port.port;
};

export const openTransport = async () => {
    const transport = createTransport();
    const handlers = createHandlers();
    await transport.open(handlers);

    return { transport, handlers, binding: bindingOf(transport) };
};

export const failCloses = (transport: SerialTransport, failure: Error) => {
    const port = transport.serialPort;

    if (!port) {
        throw new Error("The transport has no port");
    }

    const close = port.close.bind(port);
    port.close = (callback) => callback?.(failure);

    return (): void => {
        port.close = close;
    };
};

export const delayClose = (binding: ReturnType<typeof bindingOf>) => {
    const close = binding.close.bind(binding);
    let finish: () => void = () => undefined;

    const released = new Promise<void>((resolve) => {
        finish = resolve;
    });

    binding.close = async () => {
        await released;
        await close();
    };

    return (): void => {
        finish();
    };
};

export const failReads = async (
    binding: ReturnType<typeof bindingOf>,
    failure: Error
): Promise<void> => {
    binding.read = () => Promise.reject(failure);
    binding.emitData(Buffer.from("x"));
    await settle();
};
