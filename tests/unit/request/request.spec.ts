import { describe, expect, it } from "@jest/globals";
import { InvalidRequestError, PosError } from "../../../src/errors.js";
import {
    assertAmount,
    assertTicketLength,
    assertTicketMaxLength
} from "../../../src/request/index.js";

const MAX_LENGTH = 20;
const LONGEST_TICKET = "Ñ".repeat(MAX_LENGTH);

const calling =
    (validate: (...args: never[]) => void, ...args: unknown[]) =>
    (): void => {
        Reflect.apply(validate, undefined, args);
    };

describe("request amount", () => {
    it.each([50, 1000, 999_999_999])("accepts %p", (amount) => {
        expect(calling(assertAmount, amount)).not.toThrow();
    });

    it.each([
        49,
        0,
        -1000,
        1_000_000_000,
        1000.5,
        Number.NaN,
        Number.POSITIVE_INFINITY
    ])("rejects %p", (amount) => {
        expect(calling(assertAmount, amount)).toThrow(InvalidRequestError);
    });

    it("rejects an amount that is not a number", () => {
        expect(calling(assertAmount, "1000")).toThrow(InvalidRequestError);
    });

    it("tells which field is invalid", () => {
        const error = new InvalidRequestError("amount", "Reason.");

        expect(error).toBeInstanceOf(PosError);
        expect(error.name).toBe("InvalidRequestError");
        expect(error.field).toBe("amount");
        expect(error.message).toBe("Reason.");
    });
});

describe("request ticket characters", () => {
    it.each(["", "ABC123", " !~{}ÑÿA", "\u00A0"])("accepts %p", (ticket) => {
        expect(
            calling(assertTicketMaxLength, ticket, MAX_LENGTH)
        ).not.toThrow();
    });

    it.each(["|", "\u0002", "\u0003", "\u007F", "\u0085", "€", "\u0103", "😀"])(
        "rejects %p",
        (character) => {
            expect(
                calling(assertTicketMaxLength, `A${character}`, MAX_LENGTH)
            ).toThrow("The ticket has a character that is not allowed.");
        }
    );

    it("rejects a ticket that is not text", () => {
        expect(calling(assertTicketMaxLength, 123, MAX_LENGTH)).toThrow(
            InvalidRequestError
        );
    });
});

describe("request ticket length", () => {
    it("accepts the maximum and rejects one more", () => {
        expect(
            calling(assertTicketMaxLength, LONGEST_TICKET, MAX_LENGTH)
        ).not.toThrow();

        expect(
            calling(assertTicketMaxLength, `${LONGEST_TICKET}A`, MAX_LENGTH)
        ).toThrow("The ticket must have at most 20 characters.");
    });

    it("accepts only the exact length", () => {
        expect(calling(assertTicketLength, "ÑBC123", 6)).not.toThrow();
    });

    it.each(["ABC12", "ABC1234", ""])("rejects %p", (ticket) => {
        expect(calling(assertTicketLength, ticket, 6)).toThrow(
            "The ticket must have 6 characters."
        );
    });
});
