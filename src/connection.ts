import {
    requestAck,
    requestDetails,
    requestResponse,
    textOf
} from "./client.js";
import { pollCommand } from "./command/index.js";
import type {
    Command,
    DetailsCommand,
    ResponseCommand
} from "./command/index.js";
import {
    BusyError,
    ConnectionError,
    NotConnectedError,
    PosError
} from "./errors.js";
import type { ExchangePolicy } from "./exchange.js";
import { assertAckRetries, assertTimeout } from "./link/index.js";
import type {
    LinkLogger,
    ResponseLrc,
    Session,
    SessionEvent
} from "./link/index.js";
import { createSerialSession, listSerialPorts } from "./link/serial.js";
import type { SerialPortInfo } from "./link/serial.js";
import { toPublicError } from "./publicError.js";
import { isolateLogger } from "./safeLogger.js";

const FRAME_TIMEOUT_MS = 2000;

export type PortInfo = SerialPortInfo;

export type ConnectionLogger = LinkLogger;

export type ConnectionModel = {
    baudRate: number;
    responseLrc: ResponseLrc;
};

export type ConnectionSettings = ConnectionModel & {
    timeoutMs: number;
    ackTimeoutMs: number;
    ackRetries: number;
    logger: ConnectionLogger;
};

export type ConnectionListeners = {
    onIntermediate: (raw: string) => void;
    onDisconnected: (error: Error | null) => void;
};

const assertBaudRate = (baudRate: number): void => {
    if (!Number.isInteger(baudRate) || baudRate <= 0) {
        throw new RangeError("The baud rate must be a positive integer.");
    }
};

const assertSettings = ({
    baudRate,
    timeoutMs,
    ackTimeoutMs,
    ackRetries
}: ConnectionSettings): void => {
    assertBaudRate(baudRate);
    assertTimeout("POS", timeoutMs);
    assertTimeout("ACK", ackTimeoutMs);
    assertAckRetries(ackRetries);
};

export const listPorts = async (): Promise<PortInfo[]> => {
    try {
        return await listSerialPorts();
    } catch (error) {
        throw new ConnectionError("The ports could not be listed.", {
            cause: error
        });
    }
};

type Attempt = {
    isCancelled: boolean;
    finished: Promise<void>;
    finish: () => void;
};

const createAttempt = (): Attempt => {
    let finish: () => void = () => undefined;

    const finished = new Promise<void>((resolve) => {
        finish = resolve;
    });

    return { isCancelled: false, finished, finish };
};

const assertActive = ({ isCancelled }: Attempt, cause?: unknown): void => {
    if (isCancelled) {
        throw new ConnectionError("The connection was cancelled.", { cause });
    }
};

export class Connection {
    private readonly settings: ConnectionSettings;

    private readonly listeners: ConnectionListeners;

    private session: Session | null = null;

    private openPath: string | null = null;

    private attempt: Attempt | null = null;

    private isBusy = false;

    constructor(settings: ConnectionSettings, listeners: ConnectionListeners) {
        assertSettings(settings);
        this.settings = {
            ...settings,
            logger: isolateLogger(settings.logger)
        };
        this.listeners = listeners;
    }

    get path(): string | null {
        return this.openPath;
    }

    async open(path: string): Promise<void> {
        await this.run(async (attempt) => {
            await this.establish(path, attempt);

            return path;
        });
    }

    async openFirst(): Promise<PortInfo | null> {
        let found: PortInfo | null = null;

        await this.run(async (attempt) => {
            await this.closeQuietly();

            for (const port of await listPorts()) {
                assertActive(attempt);

                if (await this.isAnsweredBy(port.path, attempt)) {
                    found = port;

                    return port.path;
                }
            }

            return null;
        });

        return found;
    }

    async close(): Promise<void> {
        const { attempt } = this;

        if (attempt !== null) {
            attempt.isCancelled = true;
        }

        try {
            await this.session?.close();
        } catch (error) {
            throw new ConnectionError("The port failed to close.", {
                cause: error
            });
        } finally {
            await attempt?.finished;
        }
    }

    async sendForAck(command: Command): Promise<void> {
        const session = this.openedSession();

        await this.exchange(() =>
            requestAck(session, command, this.policy(false))
        );
    }

    async sendForResponse<T>(command: ResponseCommand<T>): Promise<T> {
        const session = this.openedSession();

        const raw = await this.exchange(() =>
            requestResponse(session, command, this.policy(false))
        );

        return command.parse(raw);
    }

    async sendForDetails<T>(command: DetailsCommand<T>): Promise<T[]> {
        const session = this.openedSession();

        const details = await this.exchange(() =>
            requestDetails(session, command, this.policy(false))
        );

        return details.map((raw) => command.parse(raw));
    }

    private async run(
        operation: (attempt: Attempt) => Promise<string | null>
    ): Promise<void> {
        const isRunningCommand = this.isBusy && this.openPath !== null;

        if (this.attempt !== null || isRunningCommand) {
            throw new BusyError();
        }

        const attempt = createAttempt();
        this.attempt = attempt;

        try {
            const path = await operation(attempt);
            assertActive(attempt);
            this.openPath = path;
        } catch (error) {
            assertActive(attempt, error);
            throw error;
        } finally {
            this.attempt = null;
            attempt.finish();
        }
    }

    private async establish(path: string, attempt: Attempt): Promise<void> {
        await this.closeQuietly();
        assertActive(attempt);

        try {
            const session = await this.openSession(path);
            assertActive(attempt);

            await this.exchange(() =>
                requestAck(session, pollCommand, this.policy(true))
            );

            assertActive(attempt);
        } catch (error) {
            await this.closeQuietly();
            throw error;
        }
    }

    private async isAnsweredBy(
        path: string,
        attempt: Attempt
    ): Promise<boolean> {
        try {
            await this.establish(path, attempt);

            return true;
        } catch (error) {
            if (attempt.isCancelled || !(error instanceof PosError)) {
                throw error;
            }

            this.settings.logger.debug(`${path} skipped: ${error.message}`);

            return false;
        }
    }

    private policy(requiresAck: boolean): ExchangePolicy {
        const { timeoutMs, ackTimeoutMs, ackRetries } = this.settings;

        return { timeoutMs, ackTimeoutMs, ackRetries, requiresAck };
    }

    private openedSession(): Session {
        if (this.attempt !== null) {
            throw new BusyError();
        }

        if (this.session === null || this.openPath === null) {
            throw new NotConnectedError();
        }

        return this.session;
    }

    private async exchange<T>(request: () => Promise<T>): Promise<T> {
        if (this.isBusy) {
            throw new BusyError();
        }

        this.isBusy = true;

        try {
            return await request();
        } catch (error) {
            throw toPublicError(error);
        } finally {
            this.isBusy = false;
        }
    }

    private async openSession(path: string): Promise<Session> {
        const { baudRate, responseLrc, ackTimeoutMs, ackRetries, logger } =
            this.settings;

        const session = createSerialSession(
            { path, baudRate },
            {
                ackTimeoutMs,
                ackRetries,
                frameTimeoutMs: FRAME_TIMEOUT_MS,
                responseLrc
            },
            { logger }
        );

        this.session = session;

        session.subscribe((event) => {
            this.handle(event);
        });

        try {
            await session.open();
        } catch (error) {
            throw new ConnectionError("The port could not be opened.", {
                cause: error
            });
        }

        return session;
    }

    private handle(event: SessionEvent): void {
        if (event.type === "intermediate") {
            this.listeners.onIntermediate(textOf(event.payload));
        } else if (event.type === "disconnected" && this.openPath !== null) {
            this.openPath = null;
            this.listeners.onDisconnected(event.error);
        }
    }

    private async closeQuietly(): Promise<void> {
        try {
            await this.session?.close();
        } catch {
            this.settings.logger.debug("the port failed to close");
        }
    }
}
