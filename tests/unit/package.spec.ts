import { describe, expect, it } from "@jest/globals";
import EventEmitter from "node:events";
import * as sdk from "../../src/index.js";

describe("package entry point", () => {
    it("exports the POS models, the errors and the port list", () => {
        const names = Object.keys(sdk).sort();

        expect(names).toStrictEqual([
            "BusyError",
            "ConnectionError",
            "InvalidRequestError",
            "MalformedResponseError",
            "NotConnectedError",
            "PosAutoservicio",
            "PosError",
            "PosIntegrado",
            "RejectedError",
            "TimeoutError",
            "listPorts"
        ]);
    });

    it.each([
        ["PosIntegrado", new sdk.PosIntegrado()],
        ["PosAutoservicio", new sdk.PosAutoservicio()]
    ])("creates %s as a disconnected event emitter", (_name, pos) => {
        expect(pos).toBeInstanceOf(EventEmitter);
        expect(pos.connectedPort).toBeNull();
    });

    it("rejects with the exported errors", async () => {
        const pos = new sdk.PosIntegrado();
        const poll = pos.poll();
        const sale = pos.sale({ amount: 1, ticket: "" });

        await expect(poll).rejects.toBeInstanceOf(sdk.NotConnectedError);
        await expect(sale).rejects.toBeInstanceOf(sdk.InvalidRequestError);
        await expect(sale).rejects.toBeInstanceOf(sdk.PosError);
    });
});
