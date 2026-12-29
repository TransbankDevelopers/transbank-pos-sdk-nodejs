import { describe, expect, it } from "@jest/globals";
import { track } from "../support/characterization";
import { setupIntegrado } from "../support/integrado";
import { lastOpenedPort } from "../support/openedPorts";
import { callUntyped } from "../support/untyped";

const SALE = { amount: 1000, ticket: "ABC123" };

const { connect, run } = setupIntegrado();

const callInvalid = async (method: string, request: unknown) => {
    const { pos, sim } = await connect();

    const result = track(Promise.resolve(callUntyped(pos, method, request)));
    await sim.elapse(0);
    await sim.assertNoMoreWrites();

    return result;
};

describe("PosIntegrado requests from JavaScript", () => {
    it.each([
        ["sale", undefined],
        ["sale", null],
        ["sale", "1000"],
        ["multiCodeSale", null],
        ["multiCodeLastSale", null],
        ["details", null],
        ["multiCodeDetails", 1]
    ])("%s rejects the request %p", async (method, request) => {
        await expect(callInvalid(method, request)).rejects.toMatchObject({
            name: "InvalidRequestError",
            message: "The request must be an object."
        });
    });

    it.each([
        ["sale", { ...SALE, commerceCode: "597029414303" }, "commerceCode"],
        ["multiCodeSale", { ...SALE, comerceCode: "1" }, "comerceCode"],
        ["details", { print: true }, "print"]
    ])("%s rejects an unknown field", async (method, request, field) => {
        await expect(callInvalid(method, request)).rejects.toMatchObject({
            name: "InvalidRequestError",
            field
        });
    });

    it.each([
        ["sale", { ...SALE, sendVoucher: "false" }, "sendVoucher"],
        ["sale", { ...SALE, sendStatus: 1 }, "sendStatus"],
        ["multiCodeLastSale", { sendVoucher: null }, "sendVoucher"],
        ["details", { printOnPos: "false" }, "printOnPos"]
    ])("%s rejects an option that is not boolean", async (...invalid) => {
        const [method, request, field] = invalid;

        await expect(callInvalid(method, request)).rejects.toMatchObject({
            name: "InvalidRequestError",
            field
        });
    });

    it("accepts the options as undefined", async () => {
        const request = { ...SALE, sendVoucher: undefined };

        const response = await run(
            (pos) => pos.sale(request),
            "0200|1000|ABC123||0|0",
            "0210|00"
        );

        expect(response.responseCode.isSuccess).toBe(true);
    });
});

describe("PosIntegrado limits", () => {
    it("uses the baud rate of the model", async () => {
        await connect();

        expect(lastOpenedPort()?.openOptions.baudRate).toBe(115_200);
    });

    it("accepts the highest operation number", async () => {
        const response = await run(
            (pos) => pos.refund(999_999),
            "1200|999999|",
            "1210|00"
        );

        expect(response.responseCode.isSuccess).toBe(true);
    });

    it("accepts a commerce code of one digit", async () => {
        const response = await run(
            (pos) => pos.multiCodeSale({ ...SALE, commerceCode: "1" }),
            "0270|1000|ABC123||0|0|1|",
            "0271|00"
        );

        expect(response.responseCode.isSuccess).toBe(true);
    });
});
