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

    readonly payload: string;

    constructor(payload: string) {
        super("The response of the POS has no valid response code.");
        this.payload = payload;
    }
}
