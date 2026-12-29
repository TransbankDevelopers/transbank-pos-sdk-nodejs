import { InvalidRequestError } from "../errors";

const MIN_AMOUNT = 50;
const MAX_AMOUNT = 999_999_999;
const ALLOWED_TICKET = /^[ -{}~\u00A0-\u00FF]*$/;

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
