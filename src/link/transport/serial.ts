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
    readonly serialPort: SerialPort;

    constructor(options: SerialOptions) {
        this.serialPort = new SerialPort({ ...options, autoOpen: false });
    }

    open({ onData, onClose }: TransportHandlers): Promise<void> {
        const port = this.serialPort;
        port.on("data", onData);

        port.on("close", (error?: Error | null) => {
            onClose(error ?? null);
        });

        port.on("error", () => undefined);

        return new Promise((resolve, reject) => {
            port.open((error) => {
                if (error) {
                    port.removeAllListeners();
                    reject(error);

                    return;
                }

                resolve();
            });
        });
    }

    write(bytes: Uint8Array): Promise<void> {
        return new Promise((resolve, reject) => {
            if (!this.serialPort.isOpen) {
                reject(new Error("The serial port is not open."));

                return;
            }

            this.serialPort.write(Buffer.from(bytes), (error) => {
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
            if (!this.serialPort.isOpen) {
                resolve();

                return;
            }

            this.serialPort.close((error) => {
                if (error) {
                    reject(error);

                    return;
                }

                resolve();
            });
        });
    }
}
