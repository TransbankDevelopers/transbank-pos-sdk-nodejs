import { SerialPort } from "serialport";
import { TransportWriteError } from "./index.js";
import type { Transport, TransportHandlers } from "./index.js";

export type SerialOptions = {
    path: string;
    baudRate: number;
};

export type SerialPortInfo = {
    path: string;
    manufacturer: string | undefined;
    serialNumber: string | undefined;
    pnpId: string | undefined;
    locationId: string | undefined;
    productId: string | undefined;
    vendorId: string | undefined;
};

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

    private readonly handlers: TransportHandlers;

    private readonly writeErrors = new WeakSet<Error>();

    private wasLostByWrite = false;

    private closeWaiters: (() => void)[] = [];

    private isClosed = false;

    constructor(options: SerialOptions, handlers: TransportHandlers) {
        const port = new SerialPort({ ...options, autoOpen: false });
        this.port = port;
        this.handlers = handlers;

        let endError: Error | null = null;

        port.on("data", handlers.onData);

        port.on("close", (error?: Error | null) => {
            if (!port.closing) {
                this.finish(error ?? endError);
            }
        });

        port.on("end", () => {
            endError = new Error("The serial port ended.");

            port.close(() => {
                this.finish(endError);
            });
        });

        port.on("error", (error: Error) => {
            if (!this.writeErrors.has(error)) {
                this.finish(error);
            }
        });
    }

    isActive(): boolean {
        return !this.isClosed && this.port.isOpen;
    }

    isClosing(): boolean {
        return !this.isClosed && this.port.closing;
    }

    waitForClose(): Promise<void> {
        return new Promise((resolve) => {
            this.closeWaiters.push(resolve);
        });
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

                if (this.isClosing()) {
                    this.wasLostByWrite = true;

                    void this.waitForClose().then(() => {
                        reject(error);
                    });

                    return;
                }

                reject(error);
            });
        });
    }

    async close(): Promise<void> {
        if (this.isClosing()) {
            await this.waitForClose();
        }

        if (this.isActive()) {
            await this.closePort();
        }
    }

    private closePort(): Promise<void> {
        return new Promise((resolve, reject) => {
            const fail = (error: Error): void => {
                this.finish(error);
                reject(error);
            };

            this.port.close(toCallback(resolve, fail));
        });
    }

    private finish(error: Error | null): void {
        if (this.isClosed) {
            return;
        }

        this.isClosed = true;
        this.port.removeListener("data", this.handlers.onData);
        this.releaseCloseWaiters();
        this.handlers.onClose(
            error !== null && this.wasLostByWrite
                ? new TransportWriteError(error)
                : error
        );
    }

    private releaseCloseWaiters(): void {
        const waiters = this.closeWaiters;
        this.closeWaiters = [];

        waiters.forEach((release) => {
            release();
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

    get serialPort(): { readonly isOpen: boolean } | null {
        return this.connection?.port ?? null;
    }

    open(handlers: TransportHandlers): Promise<void> {
        return this.runInOrder(() => this.connect(handlers));
    }

    async write(bytes: Uint8Array): Promise<void> {
        if (this.connection?.isActive() === true) {
            return this.connection.write(bytes);
        }

        if (this.connection?.isClosing() === true) {
            await this.connection.waitForClose();
        }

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

        if (this.connection) {
            await this.connection.close();
        }

        const connection = new SerialConnection(this.options, handlers);
        this.connection = connection;
        await connection.open();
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
