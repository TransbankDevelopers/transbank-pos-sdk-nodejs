export class PosError extends Error {
    override readonly name: string = "PosError";
}

export type RequestField = "amount" | "ticket";

export class InvalidRequestError extends PosError {
    override readonly name = "InvalidRequestError";

    readonly field: RequestField;

    constructor(field: RequestField, reason: string) {
        super(reason);
        this.field = field;
    }
}

export class MalformedResponseError extends PosError {
    override readonly name = "MalformedResponseError";

    declare readonly raw: string;

    constructor(raw: string) {
        super("The response of the POS has no valid response code.");
        Object.defineProperty(this, "raw", { value: raw });
    }
}

export class NotConnectedError extends PosError {
    override readonly name = "NotConnectedError";

    constructor() {
        super("The POS is not connected.");
    }
}

export class BusyError extends PosError {
    override readonly name = "BusyError";

    constructor() {
        super("The POS is busy with another operation.");
    }
}

export type ConnectionErrorOptions = {
    isAcknowledged?: boolean;
    cause?: unknown;
};

export class ConnectionError extends PosError {
    override readonly name = "ConnectionError";

    readonly isAcknowledged: boolean;

    constructor(
        message: string,
        { isAcknowledged = false, cause }: ConnectionErrorOptions = {}
    ) {
        super(message, { cause });
        this.isAcknowledged = isAcknowledged;
    }
}

export class RejectedError extends PosError {
    override readonly name = "RejectedError";

    constructor(options?: ErrorOptions) {
        super("The POS did not accept the command.", options);
    }
}

export class TimeoutError extends PosError {
    override readonly name = "TimeoutError";

    readonly isAcknowledged: boolean;

    constructor(isAcknowledged: boolean, options?: ErrorOptions) {
        super(
            isAcknowledged
                ? "The POS did not send the response in time."
                : "The POS did not acknowledge the command in time.",
            options
        );
        this.isAcknowledged = isAcknowledged;
    }
}
