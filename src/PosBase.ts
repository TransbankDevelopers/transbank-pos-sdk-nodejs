import { EventEmitter } from "node:events";
import { requestAck, requestResponse } from "./client";
import type { ResponseListeners } from "./client";
import { messageOf } from "./commands";
import { ExchangeError } from "./exchange";
import type { ExchangeFailure, ExchangePolicy } from "./exchange";
import { assertAckRetries, assertTimeout } from "./link";
import type { ResponseLrc, Session, SessionEvent } from "./link";
import { createSerialSession, listSerialPorts } from "./link/serial";
import type { SerialPortInfo } from "./link/serial";
import responseMessages from "./response/messages";
import { normalizeEmptyField, parseNumber } from "./helpers/fieldParser";

const ACK = 0x06;
const FRAME_TIMEOUT_MS = 2000;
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

        const policy = this.policy(true);
        this.connecting = true;

        try {
            await this.closePreviousConnection();
            await this.openSession(portName, baudRate);
            await this.checkConnection(policy);
            this.connecting = false;
            this.currentPort = portName;
            this.emit("port_opened", this.currentPort);
        } catch (error) {
            this.connecting = true;
            await this.closeQuietly();
            this.connected = false;
            this.connecting = false;
            throw error;
        }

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

        const session = createSerialSession(
            { path, baudRate },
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

    private checkConnection(policy: ExchangePolicy): Promise<true> {
        return this.transmit("0100", (session) =>
            requestAck(session, messageOf("0100"), policy)
        );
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

        this.policy(true);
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
        if (!waitResponse) {
            return this.transmit(payload, (session) =>
                requestAck(session, messageOf(payload), this.policy(false))
            );
        }

        return this.transmit(payload, (session) =>
            requestResponse(
                session,
                messageOf(payload),
                this.policy(false),
                this.listenersOf(callback)
            )
        );
    }

    private policy(requiresAck: boolean): ExchangePolicy {
        assertTimeout("POS", this.posTimeout);
        assertTimeout("ACK", this.ackTimeout);
        assertAckRetries(this.ackRetries);

        return {
            timeoutMs: this.posTimeout,
            ackTimeoutMs: this.ackTimeout,
            ackRetries: this.ackRetries,
            requiresAck
        };
    }

    private listenersOf(callback: SendCallback | null): ResponseListeners {
        if (typeof callback !== "function") {
            return { onIntermediate: () => undefined, onSalesDetail: null };
        }

        return {
            onIntermediate: ({ text, raw }) => {
                const response = this.intermediateResponse(text);

                if (response.responseCode !== null) {
                    callback(response, raw);
                }
            },
            onSalesDetail: ({ text, raw }) => Boolean(callback(text, raw))
        };
    }

    private async transmit<T>(
        payload: string,
        request: (session: Session) => Promise<T>
    ): Promise<T> {
        const session = this.sessionFor(payload);
        this.waiting = true;

        try {
            this.debug(`Sending message: ${payload}`);

            return await request(session);
        } catch (error) {
            throw this.publicError(error);
        } finally {
            this.waiting = false;
        }
    }

    private publicError(error: unknown): unknown {
        return error instanceof ExchangeError
            ? new Error(this.failureMessage(error.failure), { cause: error })
            : error;
    }

    private failureMessage(failure: ExchangeFailure): string {
        switch (failure.reason) {
            case "ackTimeout":
                return `ACK has not been received in ${this.ackTimeout * (this.ackRetries + 1)} ms.`;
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

    private sessionFor(payload: unknown): Session {
        if (typeof payload !== "string") {
            throw new TypeError("The message for the POS must be a string.");
        }

        if (!this.connected || this.session === null) {
            throw new Error(
                "You have to connect to a POS to send this message: " + payload
            );
        }

        if (this.waiting) {
            throw new Error(
                "Another message was already sent and it is still waiting for a response from the POS"
            );
        }

        return this.session;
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
