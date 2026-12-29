import { describe, expect, it } from "@jest/globals";
import { setupAutoservicio } from "../support/autoservicio";
import type { PosAutoservicio } from "../support/autoservicio";
import { track } from "../support/characterization";
import { closeWithDataVoucher } from "../support/fixtures";
import { lastOpenedPort } from "../support/openedPorts";
import { callUntyped } from "../support/untyped";

const APPROVED = { value: 0, message: "Aprobado", isSuccess: true };

const { connect, run, expectNotRepeated, expectRepeated, expectInvalid } =
    setupAutoservicio();

describe("PosAutoservicio refund", () => {
    it("refunds the last sale", async () => {
        const raw = "1210|00|597029414300|IM750164|162529|000142";

        const response = await run((pos) => pos.refund(), "1200", raw);

        expect(response).toStrictEqual({
            functionCode: "1210",
            responseCode: APPROVED,
            commerceCode: "597029414300",
            terminalId: "IM750164",
            authorizationCode: "162529",
            operationNumber: 142,
            raw
        });
    });

    it("returns a rejection without details", async () => {
        const response = await run((pos) => pos.refund(), "1200", "1210|05");

        expect(response.responseCode.value).toBe(5);
        expect(response.operationNumber).toBeNull();
    });
});

describe("PosAutoservicio close batch", () => {
    it.each([
        [undefined, "0500|0", "", null],
        [
            { sendVoucher: true },
            "0500|1",
            closeWithDataVoucher,
            { raw: closeWithDataVoucher }
        ]
    ])(
        "closes the batch with %p",
        async (options, command, voucher, expected) => {
            const raw = `0510|00|597029414300|IM750164|${voucher}`;

            const response = await run(
                (pos) => pos.closeBatch(options),
                command,
                raw
            );

            expect(response).toMatchObject({
                functionCode: "0510",
                responseCode: APPROVED,
                commerceCode: "597029414300",
                terminalId: "IM750164",
                voucher: expected,
                raw
            });
        }
    );
});

describe("PosAutoservicio initialization", () => {
    it("completes with the ACK", async () => {
        const { pos, sim } = await connect();
        const starting = track(pos.initialization());
        await sim.expectCommand("0070");
        await sim.sendAck();

        await expect(starting).resolves.toBeUndefined();
    });

    it("accepts the code 90 as a success", async () => {
        const raw = "1080|90|03022026|111543";

        const response = await run(
            (pos) => pos.initializationResponse(),
            "0080",
            raw
        );

        expect(response).toStrictEqual({
            functionCode: "1080",
            responseCode: {
                value: 90,
                message: "Inicialización Exitosa",
                isSuccess: true
            },
            realDate: { raw: "03022026111543", iso: "2026-02-03T11:15:43" },
            raw
        });
    });

    it.each(["1080|91|00000000|000000", "1080|00"])(
        "does not take %p as a success",
        async (raw) => {
            const response = await run(
                (pos) => pos.initializationResponse(),
                "0080",
                raw
            );

            expect(response.responseCode.isSuccess).toBe(false);
        }
    );
});

describe("PosAutoservicio repetition", () => {
    it.each<[string, (pos: PosAutoservicio) => Promise<unknown>]>([
        ["1200", (pos) => pos.refund()],
        ["0500|0", (pos) => pos.closeBatch()],
        ["0070", (pos) => pos.initialization()]
    ])("never repeats %s without ACK", async (command, operation) => {
        const result = expectNotRepeated(operation, command);

        await expect(result).resolves.toBeUndefined();
    });

    it("repeats the initialization response without ACK", async () => {
        const result = expectRepeated(
            (pos) => pos.initializationResponse(),
            "0080"
        );

        await expect(result).resolves.toBeUndefined();
    });
});

describe("PosAutoservicio model", () => {
    it("uses its baud rate", async () => {
        await connect();

        expect(lastOpenedPort()?.openOptions.baudRate).toBe(19_200);
    });

    it.each<[string, (pos: PosAutoservicio) => Promise<unknown>]>([
        ["1210", (pos) => pos.refund()],
        ["0510|XX", (pos) => pos.closeBatch()],
        ["1080|", (pos) => pos.initializationResponse()],
        ["0260|A", (pos) => pos.lastSale()]
    ])("rejects the malformed response %p", async (raw, operation) => {
        const { pos, sim } = await connect();
        const result = track(operation(pos));
        await sim.elapse(0);
        sim.cursor = (await sim.binding()).recording.length;
        await sim.sendAck();
        await sim.sendResponse(raw);
        await sim.expectAck();

        await expect(result).rejects.toHaveProperty(
            "name",
            "MalformedResponseError"
        );
    });

    it.each([
        ["closeBatch", { sendVoucher: "1" }, "sendVoucher"],
        ["closeBatch", null, "request"],
        ["lastSale", { voucher: true }, "voucher"],
        ["lastSale", null, "request"]
    ])("%s rejects the options %p", async (method, options, field) => {
        const result = expectInvalid(
            (pos) => Promise.resolve(callUntyped(pos, method, options)),
            field
        );

        await expect(result).resolves.toBeUndefined();
    });
});
