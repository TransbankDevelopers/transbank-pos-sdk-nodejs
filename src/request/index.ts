import { InvalidRequestError } from "../errors.js";

const MIN_AMOUNT = 50;
const MAX_AMOUNT = 999_999_999;
const MAX_OPERATION_NUMBER = 999_999;
const COMMERCE_CODE = /^\d{1,12}$/;
const ALLOWED_TICKET = /^[ -{}~\u00A0-\u00FF]*$/;

export const assertRequest = (
    request: unknown,
    allowedFields: readonly string[]
): void => {
    if (typeof request !== "object" || request === null) {
        throw new InvalidRequestError(
            "request",
            "The request must be an object."
        );
    }

    const unsupportedField = Object.keys(request).find(
        (field) => !allowedFields.includes(field)
    );

    if (unsupportedField !== undefined) {
        throw new InvalidRequestError(
            unsupportedField,
            "The request has a field that is not supported."
        );
    }
};

export const assertOption = (field: string, value: unknown): void => {
    if (value !== undefined && typeof value !== "boolean") {
        throw new InvalidRequestError(
            field,
            `The option ${field} must be a boolean.`
        );
    }
};

export const assertAmount = (amount: number): void => {
    if (
        !Number.isInteger(amount) ||
        amount < MIN_AMOUNT ||
        amount > MAX_AMOUNT
    ) {
        throw new InvalidRequestError(
            "amount",
            `The amount must be an integer between ${MIN_AMOUNT} and ${MAX_AMOUNT}.`
        );
    }
};

const assertTicketText = (ticket: unknown): void => {
    if (typeof ticket !== "string") {
        throw new InvalidRequestError("ticket", "The ticket must be a string.");
    }

    if (!ALLOWED_TICKET.test(ticket)) {
        throw new InvalidRequestError(
            "ticket",
            "The ticket has a character that is not allowed."
        );
    }
};

export const assertTicketMaxLength = (
    ticket: string,
    maxLength: number
): void => {
    assertTicketText(ticket);

    if (ticket.length > maxLength) {
        throw new InvalidRequestError(
            "ticket",
            `The ticket must have at most ${maxLength} characters.`
        );
    }
};

export const assertTicketLength = (ticket: string, length: number): void => {
    assertTicketText(ticket);

    if (ticket.length !== length) {
        throw new InvalidRequestError(
            "ticket",
            `The ticket must have ${length} characters.`
        );
    }
};

export const assertCommerceProviderCode = (
    commerceProviderCode: string | undefined
): void => {
    if (
        commerceProviderCode !== undefined &&
        (typeof commerceProviderCode !== "string" ||
            !COMMERCE_CODE.test(commerceProviderCode))
    ) {
        throw new InvalidRequestError(
            "commerceProviderCode",
            "The commerce provider code must be a string of up to 12 digits."
        );
    }
};

export const assertOperationNumber = (operationNumber: number): void => {
    if (
        !Number.isInteger(operationNumber) ||
        operationNumber < 1 ||
        operationNumber > MAX_OPERATION_NUMBER
    ) {
        throw new InvalidRequestError(
            "operationNumber",
            `The operation number must be an integer between 1 and ${MAX_OPERATION_NUMBER}.`
        );
    }
};
