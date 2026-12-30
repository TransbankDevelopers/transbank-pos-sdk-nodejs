import { dateOf, dateTimeOf } from "./posDate.js";
import type { PosDate } from "./posDate.js";

const FIELD_SEPARATOR = "|";
const DIGITS = /^\d+$/;

export class Fields {
    private readonly values: readonly string[];

    constructor(payload: string) {
        this.values = payload.split(FIELD_SEPARATOR);
    }

    original(index: number): string | null {
        return this.values[index] ?? null;
    }

    text(index: number): string | null {
        const value = this.original(index)?.trim() ?? "";

        return value === "" ? null : value;
    }

    number(index: number): number | null {
        const value = this.text(index);

        if (value === null || !DIGITS.test(value)) {
            return null;
        }

        const parsed = Number(value);

        return Number.isSafeInteger(parsed) ? parsed : null;
    }

    date(index: number): PosDate | null {
        const raw = this.text(index);

        return raw === null ? null : dateOf(raw);
    }

    dateTime(dateIndex: number, timeIndex: number): PosDate | null {
        const raw = `${this.text(dateIndex) ?? ""}${this.text(timeIndex) ?? ""}`;

        return raw === "" ? null : dateTimeOf(raw);
    }
}
