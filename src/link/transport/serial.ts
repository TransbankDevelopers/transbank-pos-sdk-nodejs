import { SerialPort } from "serialport";
import type { Transport, TransportHandlers } from ".";

export type SerialOptions = {
    path: string;
    baudRate: number;
};

export type SerialPortInfo = Awaited<
    ReturnType<typeof SerialPort.list>
>[number];

export const listSerialPorts = (): Promise<SerialPortInfo[]> =>
    SerialPort.list();

const toCallback =
    (resolve: () => void, reject: (error: Error) => void) =>
    (error?: Error | null): void => {
        if (error) {
            reject(error);

            return;
        }

        resolve();
    };

class SerialConnection {
    readonly port: SerialPort;

    private readonly writeErrors = new WeakSet<Error>();

    private readonly closed: Promise<void>;

    private isClosed = false;

    constructor(
        options: SerialOptions,
        { onData, onClose }: TransportHandlers
    ) {
        const port = new SerialPort({ ...options, autoOpen: false });
        this.port = port;

        this.closed = new Promise((resolve) => {
            const finish = (error: Error | null): void => {
                if (this.isClosed) {
                    return;
                }

                this.isClosed = true;
                port.removeListener("data", onData);
                resolve();
                onClose(error);
            };

            port.on("data", onData);

            port.on("close", (error?: Error | null) => {
                finish(error ?? null);
            });

            port.on("end", () => {
                finish(new Error("The serial port ended."));
                port.close(() => undefined);
            });

            port.on("error", (error: Error) => {
                if (!this.writeErrors.has(error)) {
                    finish(error);
                }
            });
        });
    }

    isActive(): boolean {
        return !this.isClosed && this.port.isOpen;
    }

    open(): Promise<void> {
        return new Promise((resolve, reject) => {
            this.port.open(toCallback(resolve, reject));
        });
    }

    write(bytes: Uint8Array): Promise<void> {
        return new Promise((resolve, reject) => {
            this.port.write(Buffer.from(bytes), (error) => {
                if (error) {
                    this.writeErrors.add(error);
                }

                toCallback(resolve, reject)(error);
            });
        });
    }

    close(): Promise<void> {
        if (!this.isClosed && this.port.closing) {
            return this.closed;
        }

        if (!this.isActive()) {
            return Promise.resolve();
        }

        return new Promise((resolve, reject) => {
            this.port.close(toCallback(resolve, reject));
        });
    }
}

export class SerialTransport implements Transport {
    private readonly options: SerialOptions;

    private connection: SerialConnection | null = null;

    private opening: Promise<void> | null = null;

    private closing: Promise<void> | null = null;

    constructor(options: SerialOptions) {
        this.options = options;
    }

    get serialPort(): SerialPort | null {
        return this.connection?.port ?? null;
    }

    open(handlers: TransportHandlers): Promise<void> {
        if (this.closing !== null) {
            const reopen = (): Promise<void> => this.open(handlers);

            return this.closing.then(reopen, reopen);
        }

        if (this.opening !== null || this.connection?.isActive() === true) {
            return Promise.reject(
                new Error("The serial port is already open.")
            );
        }

        this.opening = this.connect(handlers).finally(() => {
            this.opening = null;
        });

        return this.opening;
    }

    write(bytes: Uint8Array): Promise<void> {
        return this.connection?.isActive() === true
            ? this.connection.write(bytes)
            : Promise.reject(new Error("The serial port is not open."));
    }

    close(): Promise<void> {
        this.closing ??= this.disconnect().finally(() => {
            this.closing = null;
        });

        return this.closing;
    }

    private async connect(handlers: TransportHandlers): Promise<void> {
        const connection = new SerialConnection(this.options, handlers);
        this.connection = connection;

        await connection.open();
    }

    private async disconnect(): Promise<void> {
        await this.opening?.catch(() => undefined);
        await this.connection?.close();
    }
}
