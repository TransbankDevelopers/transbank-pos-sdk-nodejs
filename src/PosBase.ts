import { EventEmitter } from "node:events";
import { SerialPort } from "serialport";
import { InterByteTimeoutParser } from "@serialport/parser-inter-byte-timeout";
import responseMessages from "./responseCodes";
import { buildCommandFrame } from "./helpers/lrc";
import { normalizeEmptyField, parseNumber } from "./helpers/fieldParser";

const ACK = 0x06;
const FUNCTION_CODE_INTERMEDIATE_MESSAGE = "0900";
const FUNCTION_CODE_SALES_DETAIL_RESPONSE = "0261";
const SUCCESSFUL_RESPONSE_CODE = 0;

export type PortInfo = Awaited<ReturnType<typeof SerialPort.list>>[number];

export type IntermediateResponse = {
    responseCode: number | null;
    responseMessage: string | null;
    rawResponse: string | null;
};

export type LoadKeysResponse = {
    functionCode: string | null;
    responseCode: number | null;
    commerceCode: number | null;
    terminalId: string | null;
    responseMessage: string | null;
    success: boolean;
    rawResponse: string | null;
};

export type IntermediateCallback = (
    response: IntermediateResponse,
    data: Buffer
) => void;

export type SendCallback = {
    bivarianceHack(
        response: IntermediateResponse | string,
        data: Buffer
    ): boolean | void;
}["bivarianceHack"];

type DataHandler = (data: Buffer) => void;

const frameToText = (frame: Buffer): string => frame.toString().slice(1, -2);

export type DebugLogger = {
    log: (...args: unknown[]) => void;
};

export default class POSBase extends EventEmitter {
    currentPort: string | null = null;
    connected = false;
    defaultBaudRate: number;
    ackTimeout = 2000;
    posTimeout = 150000;
    debugEnabled = false;
    logger: DebugLogger = console;
    port: SerialPort | null = null;
    parser: InterByteTimeoutParser | undefined;
    responseAsString = true;
    waiting = false;
    connecting = false;
    responseCallback: DataHandler = () => undefined;
    ackCallback: DataHandler = () => undefined;

    constructor() {
        super();
        this.defaultBaudRate =
            this.constructor.name === "POSAutoservicio" ? 19200 : 115200;
    }

    debug(...args: unknown[]): void {
        if (this.debugEnabled) {
            this.logger.log(...args);
        }
    }

    setDebug(debug = true): void {
        this.debugEnabled = debug;
    }

    getResponsesAsString(): void {
        this.responseAsString = true;
    }

    getResponsesAsHexArray(): void {
        this.responseAsString = false;
    }

    getConnectedPort(): string | null {
        return this.currentPort;
    }

    isConnected(): boolean {
        return this.connected;
    }

    raw_serial_port(): SerialPort | null {
        return this.port;
    }

    raw_parser(): InterByteTimeoutParser | undefined {
        return this.parser;
    }

    listPorts(): Promise<PortInfo[]> {
        return SerialPort.list();
    }

    bufferToPrintableString(buffer: Buffer | number[]): string {
        let printableString = "";
        const lrcIndex = buffer.length - 1;

        buffer.forEach((char, index) => {
            if (index === lrcIndex) {
                printableString += `{0x${char.toString(16).padStart(2, "0")}}`;
            } else {
                printableString +=
                    32 <= char && char < 126
                        ? String.fromCodePoint(char)
                        : `{0x${char.toString(16).padStart(2, "0")}}`;
            }
        });

        return printableString;
    }

    connect(
        portName: string | null = null,
        baudRate = this.defaultBaudRate
    ): Promise<boolean> {
        this.debug("Connecting to " + portName + " @" + baudRate);

        return new Promise((resolve, reject) => {
            if (this.connecting) {
                reject(
                    new Error(
                        "Another connect command was already sent and it is still waiting"
                    )
                );

                return;
            }

            if (this.connected) {
                this.debug(
                    "Trying to connect to a port while its already connected. Disconnecting... "
                );

                this.disconnect()
                    .then(() => {
                        resolve(this.connect(portName, baudRate));
                    })
                    .catch(() => {
                        resolve(this.connect(portName, baudRate));
                    });

                this.connecting = false;

                return;
            }

            if (portName === null || portName === "") {
                reject(
                    new Error("A port name is required to connect to the POS.")
                );

                return;
            }

            this.connecting = true;

            let port: SerialPort;

            try {
                port = new SerialPort({
                    path: portName,
                    baudRate: baudRate,
                    autoOpen: false
                });
            } catch (error) {
                this.connecting = false;
                reject(
                    new Error("Could not open serial connection...", {
                        cause: error
                    })
                );

                return;
            }

            this.port = port;

            port.open((err) => {
                if (err) {
                    this.debug("Error opening port", err);
                    this.connecting = false;
                    reject(
                        new Error("Could not open serial connection...", {
                            cause: err
                        })
                    );
                }
            });

            const parser = port.pipe(
                new InterByteTimeoutParser({ interval: 100 })
            );
            this.parser = parser;

            parser.on("data", (data: Buffer) => {
                this.debug(`IN <-- ${this.bufferToPrintableString(data)}`);

                if (this.itsAnACK(data)) {
                    this.ackCallback(data);

                    return;
                }

                this.port?.write(Buffer.from([ACK]));
                this.debug(`OUT --> ${this.bufferToPrintableString([ACK])}`);
                this.responseCallback(data);
            });

            port.on("open", () => {
                this.debug("Port opened");
                this.connected = true;

                this.poll()
                    .then(() => {
                        this.currentPort = portName;
                        this.emit("port_opened", this.currentPort);
                        resolve(true);
                    })
                    .catch(async (e: unknown) => {
                        this.connecting = false;
                        this.connected = false;
                        this.waiting = false;
                        this.currentPort = null;

                        if (this.port?.isOpen === true) {
                            await this.disconnect();
                        }

                        reject(e);
                    });
            });

            port.on("close", () => {
                this.debug("Port closed");
                this.currentPort = null;
                this.waiting = false;
                this.connected = false;
                this.emit("port_closed");
            });

            this.connecting = false;
        });
    }

    disconnect(): Promise<boolean> {
        return new Promise((resolve, reject) => {
            const port = this.port;

            if (port?.isOpen !== true) {
                resolve(true);

                return;
            }

            port.close((error) => {
                if (error) {
                    this.debug("Error closing port", error);
                    reject(error);
                } else {
                    this.debug("Port closed successfully");
                    resolve(true);
                }
            });
        });
    }

    async autoconnect(
        baudrate = this.defaultBaudRate
    ): Promise<PortInfo | false> {
        if (this.connecting) {
            this.debug(
                "It is already trying to connect. Please wait for it to finish"
            );

            return false;
        }

        const ports = await this.listPorts();

        for (const port of ports) {
            this.debug("Trying to connect to " + port.path);

            try {
                await this.connect(port.path, baudrate);
                this.connecting = false;

                return port;
            } catch (e) {
                this.debug("Error to connect " + port.path);
                this.debug(e);
            }
        }

        this.connecting = false;
        this.debug("Autoconnection failed");

        return false;
    }

    send(
        payload: string,
        waitResponse: false,
        callback?: SendCallback | null
    ): Promise<true>;

    send(
        payload: string,
        waitResponse?: true,
        callback?: SendCallback | null
    ): Promise<string | Buffer>;

    send(
        payload: string,
        waitResponse?: boolean,
        callback?: SendCallback | null
    ): Promise<string | Buffer | true>;

    send(
        payload: string,
        waitResponse = true,
        callback: SendCallback | null = null
    ): Promise<string | Buffer | true> {
        if (!waitResponse) {
            return this.transmit(payload, false, callback);
        }

        return this.transmit(payload, true, callback).then((frame) =>
            this.responseAsString ? frameToText(frame) : frame
        );
    }

    protected sendText(
        payload: string,
        callback: SendCallback | null = null
    ): Promise<string> {
        return this.transmit(payload, true, callback).then(frameToText);
    }

    private transmit(
        payload: string,
        waitResponse: false,
        callback: SendCallback | null
    ): Promise<true>;

    private transmit(
        payload: string,
        waitResponse: true,
        callback: SendCallback | null
    ): Promise<Buffer>;

    private transmit(
        payload: string,
        waitResponse: boolean,
        callback: SendCallback | null
    ): Promise<Buffer | true> {
        return new Promise((resolve, reject) => {
            if (!this.connected) {
                reject(
                    new Error(
                        "You have to connect to a POS to send this message: " +
                            payload
                    )
                );

                return;
            }

            if (this.waiting) {
                reject(
                    new Error(
                        "Another message was already sent and it is still waiting for a response from the POS"
                    )
                );

                return;
            }

            this.waiting = true;

            const timeout = setTimeout(() => {
                this.waiting = false;
                clearTimeout(responseTimeout);
                reject(
                    new Error(
                        "ACK has not been received in " +
                            this.ackTimeout +
                            " ms."
                    )
                );
            }, this.ackTimeout);

            this.ackCallback = () => {
                clearTimeout(timeout);

                if (!waitResponse) {
                    clearTimeout(responseTimeout);
                    this.waiting = false;
                    resolve(true);
                }
            };

            const buffer = buildCommandFrame(payload);

            this.debug(`OUT --> ${this.bufferToPrintableString(buffer)}`);

            this.port?.write(buffer, (err) => {
                if (err) {
                    this.debug("Error sending message", err);
                    reject(new Error("Failed to send message to POS."));
                }
            });

            let responseTimeout = setTimeout(() => {
                this.waiting = false;
                reject(
                    new Error(
                        `Response of POS has not been received in ${this.posTimeout / 1000} seconds`
                    )
                );
            }, this.posTimeout);

            this.responseCallback = (data: Buffer) => {
                clearTimeout(responseTimeout);
                const response = frameToText(data);
                const functionCode = data.toString().slice(1, 5);

                if (functionCode === FUNCTION_CODE_INTERMEDIATE_MESSAGE) {
                    if (typeof callback === "function") {
                        callback(this.intermediateResponse(response), data);
                    }

                    return;
                }

                if (functionCode === FUNCTION_CODE_SALES_DETAIL_RESPONSE) {
                    responseTimeout = setTimeout(() => {
                        this.waiting = false;
                        reject(
                            new Error(
                                `Response of POS has not been received in ${this.posTimeout / 1000} seconds after last message`
                            )
                        );
                    }, this.posTimeout);

                    if (typeof callback === "function") {
                        const isFinished = callback(response, data);

                        if (isFinished === true) {
                            clearTimeout(responseTimeout);
                            this.waiting = false;
                            resolve(data);
                        }

                        return;
                    }

                    clearTimeout(responseTimeout);
                }

                this.waiting = false;
                resolve(data);
            };
        });
    }

    getResponseMessage(response: number | null): string | null {
        if (response === null) {
            return null;
        }

        return responseMessages[response] ?? null;
    }

    itsAnACK(data: Buffer): boolean {
        return Buffer.compare(data, Buffer.from([ACK])) === 0;
    }

    poll(): Promise<true> {
        return this.send("0100", false);
    }

    loadKeys(): Promise<LoadKeysResponse> {
        return this.sendText("0800").then((data) => {
            const chunks = data.split("|");
            const responseCode = parseNumber(chunks[1]);

            return {
                functionCode: normalizeEmptyField(chunks[0]),
                responseCode: responseCode,
                commerceCode: parseNumber(chunks[2]),
                terminalId: normalizeEmptyField(chunks[3]),
                responseMessage: this.getResponseMessage(responseCode),
                success: responseCode === SUCCESSFUL_RESPONSE_CODE,
                rawResponse: normalizeEmptyField(data, false)
            };
        });
    }

    intermediateResponse(payload: string): IntermediateResponse {
        const chunks = payload.split("|");

        return {
            responseCode: parseNumber(chunks[1]),
            responseMessage: this.getResponseMessage(parseNumber(chunks[1])),
            rawResponse: normalizeEmptyField(payload, false)
        };
    }
}
