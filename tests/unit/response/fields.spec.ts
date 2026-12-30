import { describe, expect, it } from "@jest/globals";
import { Fields } from "../../../src/response/fields.js";

describe("response text fields", () => {
    it("trims the text of a field", () => {
        const fields = new Fields("0810| 00 |597029414300|IM750164 ");

        expect(fields.text(1)).toBe("00");
        expect(fields.text(3)).toBe("IM750164");
    });

    it.each(["0810|00|  ", "0810|00|", "0810|00"])(
        "has no text for a blank or missing field in %p",
        (payload) => {
            expect(new Fields(payload).text(2)).toBeNull();
        }
    );

    it("keeps the spaces of the original value", () => {
        const fields = new Fields("0210|  AB  ");

        expect(fields.original(1)).toBe("  AB  ");
        expect(fields.original(9)).toBeNull();
    });
});

describe("response number fields", () => {
    it.each([
        ["1000", 1000],
        [" 007 ", 7],
        ["0", 0]
    ])("reads %p", (value, expected) => {
        expect(new Fields(`0210|${value}`).number(1)).toBe(expected);
    });

    it.each(["abc", "", "-1", "1.5", "1e3", "0x1F", "99999999999999999999"])(
        "has no number for %p",
        (value) => {
            expect(new Fields(`0210|${value}`).number(1)).toBeNull();
        }
    );
});

describe("response date fields", () => {
    it.each([
        ["18032026", "2026-03-18"],
        ["29022028", "2028-02-29"]
    ])("reads %p", (raw, iso) => {
        expect(new Fields(`0210|${raw}`).date(1)).toStrictEqual({ raw, iso });
    });

    it.each([
        "00-00-00",
        "000000",
        "abc",
        "31022026",
        "29022026",
        "00012026",
        "01132026",
        "01010000"
    ])("keeps the unreadable date %p", (raw) => {
        expect(new Fields(`0210|${raw}`).date(1)).toStrictEqual({
            raw,
            iso: null
        });
    });

    it("has no date for a blank or missing field", () => {
        const fields = new Fields("0210| ");

        expect(fields.date(1)).toBeNull();
        expect(fields.date(9)).toBeNull();
    });
});

describe("response date and time fields", () => {
    it("joins both fields", () => {
        const fields = new Fields("1080|90|03022026|111543");

        expect(fields.dateTime(2, 3)).toStrictEqual({
            raw: "03022026111543",
            iso: "2026-02-03T11:15:43"
        });
    });

    it.each([
        ["00000000|000000", "00000000000000"],
        ["31022026|111543", "31022026111543"],
        ["03022026|", "03022026"],
        ["03022026|240000", "03022026240000"],
        ["03022026|116000", "03022026116000"],
        ["03022026|111560", "03022026111560"],
        ["abc|111543", "abc111543"]
    ])("keeps the unreadable value %p", (value, raw) => {
        expect(new Fields(`1080|90|${value}`).dateTime(2, 3)).toStrictEqual({
            raw,
            iso: null
        });
    });

    it.each(["1080|90", "1080|90| | "])("has no value in %p", (payload) => {
        expect(new Fields(payload).dateTime(2, 3)).toBeNull();
    });

    it("reads the last second of a day", () => {
        const dateTime = new Fields("03022026|235959").dateTime(0, 1);

        expect(dateTime?.iso).toBe("2026-02-03T23:59:59");
    });
});
