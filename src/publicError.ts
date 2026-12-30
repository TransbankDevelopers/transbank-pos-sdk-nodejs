import { ConnectionError, RejectedError, TimeoutError } from "./errors.js";
import { ExchangeError } from "./exchange.js";
import type { ExchangeFailure } from "./exchange.js";

const publicErrorOf = (failure: ExchangeFailure, cause: Error): Error => {
    switch (failure.reason) {
        case "nack":
            return new RejectedError({ cause });
        case "ackTimeout":
            return new TimeoutError(false, { cause });
        case "timeout":
            return new TimeoutError(failure.isAcknowledged, { cause });
        case "writeFailed":
            return new ConnectionError(
                "The command could not be written to the port.",
                { cause: failure.error, isAcknowledged: failure.isAcknowledged }
            );
        case "disconnected":
            return new ConnectionError(
                "The port was closed before the command finished.",
                { cause: failure.error, isAcknowledged: failure.isAcknowledged }
            );
    }
};

export const toPublicError = (error: unknown): unknown =>
    error instanceof ExchangeError
        ? publicErrorOf(error.failure, error)
        : error;
