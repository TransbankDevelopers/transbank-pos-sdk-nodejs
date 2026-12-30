import { EventEmitter } from "node:events";
import { loadKeysCommand, pollCommand } from "./command/index.js";
import type {
    Command,
    DetailsCommand,
    LoadKeysResponse,
    ResponseCommand
} from "./command/index.js";
import { Connection } from "./connection.js";
import type {
    ConnectionLogger,
    ConnectionModel,
    PortInfo
} from "./connection.js";
import { parseIntermediate } from "./response/index.js";
import type { IntermediateMessage } from "./response/index.js";

const DEFAULT_TIMEOUT_MS = 150_000;
const DEFAULT_ACK_TIMEOUT_MS = 1000;
const DEFAULT_ACK_RETRIES = 3;

export { listPorts } from "./connection.js";
export type { PortInfo } from "./connection.js";

export type PosLogger = ConnectionLogger;

export type PosOptions = {
    baudRate?: number | undefined;
    timeoutMs?: number | undefined;
    ackTimeoutMs?: number | undefined;
    ackRetries?: number | undefined;
    logger?: PosLogger | undefined;
};

export type PosEvents = {
    connected: [port: string];
    disconnected: [error: Error | null];
    intermediate: [message: IntermediateMessage];
};

const silentLogger: PosLogger = {
    debug: () => undefined,
    trace: () => undefined
};

export abstract class Pos extends EventEmitter<PosEvents> {
    private readonly connection: Connection;

    protected constructor(
        model: ConnectionModel,
        {
            baudRate = model.baudRate,
            timeoutMs = DEFAULT_TIMEOUT_MS,
            ackTimeoutMs = DEFAULT_ACK_TIMEOUT_MS,
            ackRetries = DEFAULT_ACK_RETRIES,
            logger = silentLogger
        }: PosOptions
    ) {
        super();

        this.connection = new Connection(
            {
                baudRate,
                responseLrc: model.responseLrc,
                timeoutMs,
                ackTimeoutMs,
                ackRetries,
                logger
            },
            {
                onIntermediate: (raw) => {
                    this.publishIntermediate(raw);
                },
                onDisconnected: (error) => {
                    this.emit("disconnected", error);
                }
            }
        );
    }

    get connectedPort(): string | null {
        return this.connection.path;
    }

    async connect(port: string): Promise<void> {
        if (typeof port !== "string" || port === "") {
            throw new TypeError("The port name is required.");
        }

        await this.connection.open(port);
        this.announce(port);
    }

    async autoconnect(): Promise<PortInfo | null> {
        const port = await this.connection.openFirst();

        if (port !== null) {
            this.announce(port.path);
        }

        return port;
    }

    disconnect(): Promise<void> {
        return this.connection.close();
    }

    poll(): Promise<void> {
        return this.requestAck(pollCommand);
    }

    loadKeys(): Promise<LoadKeysResponse> {
        return this.requestResponse(loadKeysCommand);
    }

    protected requestAck(command: Command): Promise<void> {
        return this.connection.sendForAck(command);
    }

    protected requestResponse<T>(command: ResponseCommand<T>): Promise<T> {
        return this.connection.sendForResponse(command);
    }

    protected requestDetails<T>(command: DetailsCommand<T>): Promise<T[]> {
        return this.connection.sendForDetails(command);
    }

    private announce(port: string): void {
        try {
            this.emit("connected", port);
        } catch (error) {
            setTimeout(() => {
                throw error;
            }, 0);
        }
    }

    private publishIntermediate(raw: string): void {
        const message = parseIntermediate(raw);

        if (message !== null) {
            this.emit("intermediate", message);
        }
    }
}
