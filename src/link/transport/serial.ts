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

            let endError: Error | null = null;

            port.on("close", (error?: Error | null) => {
                if (!port.closing) {
                    finish(error ?? endError);
                }
            });

            port.on("end", () => {
                endError = new Error("The serial port ended.");

                port.close(() => {
                    finish(endError);
                });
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

    isClosing(): boolean {
        return !this.isClosed && this.port.closing;
    }

    open(): Promise<void> {
        return new Promise((resolve, reject) => {
            this.port.open(toCallback(resolve, reject));
        });
    }

    write(bytes: Uint8Array): Promise<void> {
        return new Promise((resolve, reject) => {
            this.port.write(Buffer.from(bytes), (error) => {
                if (!error) {
                    resolve();

                    return;
                }

                this.writeErrors.add(error);

                if (this.port.closing) {
                    void this.closed.then(() => {
                        reject(error);
                    });

                    return;
                }

                reject(error);
            });
        });
    }

    close(): Promise<void> {
        if (this.isClosing()) {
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

    private pending: Promise<void> | null = null;

    constructor(options: SerialOptions) {
        this.options = options;
    }

    get serialPort(): SerialPort | null {
        return this.connection?.port ?? null;
    }

    open(handlers: TransportHandlers): Promise<void> {
        return this.runInOrder(() => this.connect(handlers));
    }

    async write(bytes: Uint8Array): Promise<void> {
        if (this.connection?.isActive() === true) {
            return this.connection.write(bytes);
        }

        await this.waitForClosingPort();
        throw new Error("The serial port is not open.");
    }

    close(): Promise<void> {
        return this.runInOrder(
            () => this.connection?.close() ?? Promise.resolve()
        );
    }

    private async connect(handlers: TransportHandlers): Promise<void> {
        if (this.connection?.isActive() === true) {
            throw new Error("The serial port is already open.");
        }

        await this.waitForClosingPort();
        const connection = new SerialConnection(this.options, handlers);
        this.connection = connection;
        await connection.open();
    }

    private async waitForClosingPort(): Promise<void> {
        if (this.connection?.isClosing() === true) {
            await this.connection.close();
        }
    }

    private runInOrder(operation: () => Promise<void>): Promise<void> {
        const current = this.pending
            ? this.pending.then(operation, operation)
            : operation();

        const release = (): void => {
            if (this.pending === current) {
                this.pending = null;
            }
        };

        this.pending = current;
        current.then(release, release);

        return current;
    }
}
