import { EventEmitter } from "node:events";
import { answers, functionCodeOf, isRepeatable } from "./commands";
import { ExchangeError, exchange } from "./exchange";
import type { ExchangeFailure, ExchangeHandlers, Step } from "./exchange";
import { Session } from "./link";
import type { SessionEvent } from "./link";
import { encodeResponse } from "./link/protocol/frame";
import type { ResponseLrc } from "./link/protocol/frame";
import { assertTimeout } from "./link/timeout";
import { SerialTransport, listSerialPorts } from "./link/transport/serial";
import type { SerialPortInfo } from "./link/transport/serial";
import responseMessages from "./responseCodes";
import { normalizeEmptyField, parseNumber } from "./helpers/fieldParser";

const ACK = 0x06;
const FRAME_TIMEOUT_MS = 2000;
const FUNCTION_CODE_SALES_DETAIL_RESPONSE = "0261";
const SUCCESSFUL_RESPONSE_CODE = 0;

export type PortInfo = SerialPortInfo;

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

type ResponseHandlers<T> = Omit<ExchangeHandlers<T>, "onRelease">;

const ignore: { type: "ignore" } = { type: "ignore" };

const done = <T>(value: T): Step<T> => ({ type: "done", value });

const textOf = (payload: Uint8Array): string => Buffer.from(payload).toString();

export type DebugLogger = {
    log: (...args: unknown[]) => void;
};

export default class POSBase extends EventEmitter {
    currentPort: string | null = null;
    connected = false;
    defaultBaudRate: number;
    ackTimeout = 1000;
    ackRetries = 3;
    posTimeout = 150000;
    debugEnabled = false;
    logger: DebugLogger = console;
    responseAsString = true;
    waiting = false;
    connecting = false;
    protected readonly responseLrc: ResponseLrc = "excludesStx";
    private session: Session | null = null;
    private unsubscribe: () => void = () => undefined;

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

    listPorts(): Promise<PortInfo[]> {
        return listSerialPorts();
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

    async connect(
        portName: string | null = null,
        baudRate = this.defaultBaudRate
    ): Promise<boolean> {
        this.debug("Connecting to " + portName + " @" + baudRate);

        if (this.connecting) {
            throw new Error(
                "Another connect command was already sent and it is still waiting"
            );
        }

        if (portName === null || portName === "") {
            throw new Error("A port name is required to connect to the POS.");
        }

        this.connecting = true;

        try {
            await this.closePreviousConnection();
            await this.openSession(portName, baudRate);
            await this.checkConnection();
        } catch (error) {
            this.connecting = false;
            throw error;
        }

        this.connecting = false;
        this.currentPort = portName;
        this.emit("port_opened", this.currentPort);

        return true;
    }

    private async closePreviousConnection(): Promise<void> {
        if (this.connected) {
            this.debug(
                "Trying to connect to a port while its already connected. Disconnecting... "
            );
        }

        await this.closeQuietly();
        this.connected = false;
    }

    private async closeQuietly(): Promise<void> {
        try {
            await this.disconnect();
        } catch (error) {
            this.debug("Error closing port", error);
        }
    }

    private async openSession(path: string, baudRate: number): Promise<void> {
        this.unsubscribe();

        const log = (message: string): void => {
            this.debug(message);
        };

        const session = new Session(
            new SerialTransport({ path, baudRate }),
            {
                ackTimeoutMs: this.ackTimeout,
                ackRetries: this.ackRetries,
                frameTimeoutMs: FRAME_TIMEOUT_MS,
                responseLrc: this.responseLrc
            },
            { logger: { debug: log, trace: log } }
        );

        this.session = session;

        this.unsubscribe = session.subscribe((event) => {
            this.handleSessionEvent(event);
        });

        try {
            await session.open();
        } catch (error) {
            this.debug("Error opening port", error);
            throw new Error("Could not open serial connection...", {
                cause: error
            });
        }

        this.connected = true;
    }

    private async checkConnection(): Promise<void> {
        try {
            await this.sendForAck("0100", true);
        } catch (error) {
            await this.closeQuietly();
            this.connected = false;
            throw error;
        }
    }

    private handleSessionEvent(event: SessionEvent): void {
        if (event.type === "disconnected") {
            this.currentPort = null;
            this.connected = false;
            this.emit("port_closed");
        }
    }

    async disconnect(): Promise<boolean> {
        await this.session?.close();

        return true;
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

                return port;
            } catch (e) {
                this.debug("Error to connect " + port.path);
                this.debug(e);
            }
        }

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
    ): Promise<string>;

    send(
        payload: string,
        waitResponse?: boolean,
        callback?: SendCallback | null
    ): Promise<string | true>;

    send(
        payload: string,
        waitResponse = true,
        callback: SendCallback | null = null
    ): Promise<string | true> {
        return waitResponse
            ? this.sendForResponse(payload, callback)
            : this.sendForAck(payload, false);
    }

    private sendForAck(payload: string, requiresAck: boolean): Promise<true> {
        return this.transmit<true>(payload, requiresAck, {
            onAck: () => done(true),
            onFrame: () => ignore,
            onIntermediate: () => undefined
        });
    }

    private sendForResponse(
        payload: string,
        callback: SendCallback | null
    ): Promise<string> {
        let isAcknowledged = false;

        return this.transmit<string>(payload, false, {
            onAck: () => {
                isAcknowledged = true;

                return ignore;
            },
            onFrame: (frame) => {
                const response = textOf(frame);

                const isDetail =
                    functionCodeOf(response) ===
                    FUNCTION_CODE_SALES_DETAIL_RESPONSE;

                if (
                    !answers(payload, response) ||
                    (isDetail && !isAcknowledged)
                ) {
                    return ignore;
                }

                if (isDetail && typeof callback === "function") {
                    const isFinished = Boolean(
                        callback(response, this.rawFrame(frame))
                    );

                    return isFinished ? done(response) : { type: "continue" };
                }

                return done(response);
            },
            onIntermediate: (frame) => {
                const response = this.intermediateResponse(textOf(frame));

                if (
                    response.responseCode !== null &&
                    typeof callback === "function"
                ) {
                    callback(response, this.rawFrame(frame));
                }
            }
        });
    }

    private rawFrame(payload: Uint8Array): Buffer {
        return Buffer.from(encodeResponse(this.responseLrc, payload));
    }

    private async transmit<T>(
        payload: string,
        requiresAck: boolean,
        handlers: ResponseHandlers<T>
    ): Promise<T> {
        const rejection = this.sendRejection(payload);

        if (rejection !== null) {
            throw rejection;
        }

        const { session } = this;

        if (session === null) {
            throw this.notConnectedError(payload);
        }

        assertTimeout("POS", this.posTimeout);
        this.waiting = true;
        this.debug(`Sending message: ${payload}`);

        try {
            return await exchange(
                session,
                {
                    payload: Buffer.from(payload, "latin1"),
                    timeoutMs: this.posTimeout,
                    ackTimeoutMs: this.ackTimeout,
                    ackRetries: this.ackRetries,
                    isRepeatable: isRepeatable(payload),
                    requiresAck
                },
                {
                    ...handlers,
                    onRelease: () => {
                        this.waiting = false;
                    }
                }
            );
        } catch (error) {
            this.debug("Error sending message", error);

            throw error instanceof ExchangeError
                ? new Error(this.failureMessage(error.failure), {
                      cause: error
                  })
                : error;
        }
    }

    private failureMessage(failure: ExchangeFailure): string {
        switch (failure.reason) {
            case "ackTimeout":
                return `ACK has not been received in ${this.ackTimeout} ms.`;
            case "nack":
                return "The POS did not accept the message.";
            case "writeFailed":
                return "Failed to send message to POS.";
            case "disconnected":
                return "The connection was closed before receiving the response of the POS.";
            case "timeout":
                return failure.isAcknowledged
                    ? `Response of POS has not been received in ${this.posTimeout / 1000} seconds`
                    : `ACK has not been received in ${this.posTimeout} ms.`;
        }
    }

    private notConnectedError(payload: string): Error {
        return new Error(
            "You have to connect to a POS to send this message: " + payload
        );
    }

    private sendRejection(payload: string): Error | null {
        if (!this.connected) {
            return this.notConnectedError(payload);
        }

        if (this.waiting) {
            return new Error(
                "Another message was already sent and it is still waiting for a response from the POS"
            );
        }

        return null;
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
        return this.send("0800").then((data) => {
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
