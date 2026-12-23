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

export class SerialTransport implements Transport {
    private readonly options: SerialOptions;

    private port: SerialPort | null = null;

    constructor(options: SerialOptions) {
        this.options = options;
    }

    get serialPort(): SerialPort | null {
        return this.port;
    }

    open({ onData, onClose }: TransportHandlers): Promise<void> {
        return new Promise((resolve, reject) => {
            if (this.port?.isOpen === true || this.port?.opening === true) {
                reject(new Error("The serial port is already open."));

                return;
            }

            const port = new SerialPort({ ...this.options, autoOpen: false });
            this.port = port;

            port.on("data", onData);

            port.once("close", (error?: Error | null) => {
                onClose(error ?? null);
            });

            port.on("error", () => undefined);

            port.open((error) => {
                if (error) {
                    reject(error);

                    return;
                }

                resolve();
            });
        });
    }

    write(bytes: Uint8Array): Promise<void> {
        return new Promise((resolve, reject) => {
            if (this.port?.isOpen !== true) {
                reject(new Error("The serial port is not open."));

                return;
            }

            this.port.write(Buffer.from(bytes), (error) => {
                if (error) {
                    reject(error);

                    return;
                }

                resolve();
            });
        });
    }

    close(): Promise<void> {
        return new Promise((resolve, reject) => {
            if (this.port?.isOpen !== true) {
                resolve();

                return;
            }

            this.port.close((error) => {
                if (error) {
                    reject(error);

                    return;
                }

                resolve();
            });
        });
    }
}
