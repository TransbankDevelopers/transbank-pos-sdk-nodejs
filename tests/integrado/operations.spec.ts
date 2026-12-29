import { describe, expect, it } from "@jest/globals";
import { track } from "../support/characterization";
import { setupIntegrado } from "../support/integrado";

const APPROVED = { value: 0, message: "Aprobado", isSuccess: true };
const SLOW_CLOSE_MS = 29_000;

const { connect, run, expectNotRepeated, expectRepeated, expectInvalid } =
    setupIntegrado();

describe("PosIntegrado refund", () => {
    it("refunds a sale by its operation number", async () => {
        const raw = "1210|00|597029414300|IT750147|694211|000149||";

        const result = run((pos) => pos.refund(149), "1200|149|", raw);

        await expect(result).resolves.toStrictEqual({
            functionCode: "1210",
            responseCode: APPROVED,
            commerceCode: "597029414300",
            terminalId: "IT750147",
            authorizationCode: "694211",
            operationNumber: 149,
            raw
        });
    });

    it.each([
        [21, "1210|21|597029414300|IT750147||147||"],
        [4, "1210|04|597029414300|IT750147||149||"],
        [7, "1210|07|597029414300|IT750147||149||"]
    ])("returns the rejection %p", async (value, raw) => {
        const response = await run((pos) => pos.refund(149), "1200|149|", raw);

        expect(response.responseCode).toMatchObject({
            value,
            isSuccess: false
        });
        expect(response.authorizationCode).toBeNull();
    });

    it("is never repeated without ACK", async () => {
        const result = expectNotRepeated((pos) => pos.refund(149), "1200|149|");

        await expect(result).resolves.toBeUndefined();
    });

    it.each([0, -1, 1.5, 1_000_000, Number.NaN])(
        "rejects the operation number %p",
        async (operationNumber) => {
            const result = expectInvalid(
                (pos) => pos.refund(operationNumber),
                "operationNumber"
            );

            await expect(result).resolves.toBeUndefined();
        }
    );
});

describe("PosIntegrado totals", () => {
    it.each([
        ["0710|00|007|34000||", 7, 34_000],
        ["0710|00|250|4500000000||", 250, 4_500_000_000],
        ["0710|00|000|||", 0, null]
    ])("reads %p", async (raw, transactionCount, totalAmount) => {
        const result = run((pos) => pos.totals(), "0700||", raw);

        await expect(result).resolves.toStrictEqual({
            functionCode: "0710",
            responseCode: APPROVED,
            transactionCount,
            totalAmount,
            raw
        });
    });

    it("is repeated without ACK", async () => {
        const result = expectRepeated((pos) => pos.totals(), "0700||");

        await expect(result).resolves.toBeUndefined();
    });
});

describe("PosIntegrado close batch", () => {
    it("waits for a slow response", async () => {
        const { pos, sim } = await connect();
        const raw = "0510|00|597029414300|IT750050||";
        const closing = track(pos.closeBatch());
        await sim.expectCommand("0500||");
        await sim.sendAck();
        await sim.elapse(SLOW_CLOSE_MS);
        await sim.sendResponse(raw);
        await sim.expectAck();

        await expect(closing).resolves.toStrictEqual({
            functionCode: "0510",
            responseCode: APPROVED,
            commerceCode: "597029414300",
            terminalId: "IT750050",
            raw
        });
    });

    it("is never repeated without ACK", async () => {
        const result = expectNotRepeated((pos) => pos.closeBatch(), "0500||");

        await expect(result).resolves.toBeUndefined();
    });
});

describe("PosIntegrado normal mode", () => {
    it("completes with the ACK", async () => {
        const { pos, sim } = await connect();
        const changing = track(pos.setNormalMode());
        await sim.expectCommand("0300");
        await sim.sendAck();

        await expect(changing).resolves.toBeUndefined();
    });

    it("is never repeated without ACK", async () => {
        const result = expectNotRepeated((pos) => pos.setNormalMode(), "0300");

        await expect(result).resolves.toBeUndefined();
    });
});

describe("PosIntegrado malformed responses", () => {
    it.each([
        ["sale", "0200|50|||0|0", "0210|XX"],
        ["lastSale", "0250|", "0260"],
        ["multiCodeLastSale", "0280|0", "0281|"],
        ["refund", "1200|1|", "1210|XX|597029414300"],
        ["totals", "0700||", "0710"],
        ["closeBatch", "0500||", "0510|XX"]
    ] as const)("rejects the response of %s", async (name, command, raw) => {
        const requests = {
            sale: { amount: 50, ticket: "" },
            refund: 1
        };
        const { pos, sim } = await connect();
        const operation: () => Promise<unknown> = {
            sale: () => pos.sale(requests.sale),
            lastSale: () => pos.lastSale(),
            multiCodeLastSale: () => pos.multiCodeLastSale(),
            refund: () => pos.refund(requests.refund),
            totals: () => pos.totals(),
            closeBatch: () => pos.closeBatch()
        }[name];

        const result = track(operation());
        await sim.expectCommand(command);
        await sim.sendAck();
        await sim.sendResponse(raw);
        await sim.expectAck();

        await expect(result).rejects.toHaveProperty(
            "name",
            "MalformedResponseError"
        );
    });
});
