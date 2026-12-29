import { describe, expect, it } from "@jest/globals";
import { track } from "../support/characterization";
import { buildIntegradoResponseFrame } from "../support/frames";
import { setupIntegrado } from "../support/integrado";
import type { PosIntegrado } from "../support/integrado";
import type { PosSimulator } from "../support/posSimulator";

const DEBIT =
    "0261|00|597029414300|IT750050|ABC123|708410|8000|0331|000143|DB|000000|  ********331      |DB|07042026|085034||0|0|00|";
const CREDIT =
    "0261|00|597029414300|IT750147|NODE10|783034|10000|6590|000156|CR|006000|3000000000000000000|VI|04122026|135018|7|500|1670|06|";
const END = "0261|00|597029414300|IT750050||||||||||||||||";
const NO_SALES = "0261|11||||||||||||||||||";
const MULTI_CODE =
    "0291|00|597029414300|IT750050|abc123|757752|12000|9480|000135|CR|000000|0000000000000000000|MC|22102025|114016||0|0|00|500|597012345678|";
const MULTI_CODE_REAL =
    "0291|00|597029414300|IT750147|NODE10|783034|10000|6590|000156|CR|006000|3000000000000000000|VI|04122026|135018||0|1670|06|0||";
const MULTI_CODE_END = "0291|00|597029414300|IT750147||||||||||||||||||";
const MULTI_CODE_NO_SALES = "0291|11||||||||||||||||||||";
const LATE_SALE = "0210|00|597029414300|IT750050|ABC123|925171|1000";
const DETAILS_COMMAND = "0260|1|";

const saleWith = (operationNumber: number): string =>
    DEBIT.replace("|000143|", `|${operationNumber}|`);

const SECOND_END_WINDOW_MS = 1000;
const TIMEOUT_MS = 5000;

const { connect, expectNotRepeated, expectRepeated } = setupIntegrado();

const sendFrames = async (
    sim: PosSimulator,
    frames: string[]
): Promise<void> => {
    for (const frame of frames) {
        await sim.sendResponse(frame);
        await sim.expectAck();
    }
};

const receive = async <T>(
    operation: (pos: PosIntegrado) => Promise<T>,
    command: string,
    frames: string[]
): Promise<T> => {
    const { pos, sim } = await connect();
    const details = track(operation(pos));
    await sim.expectCommand(command);
    await sim.sendAck();
    await sendFrames(sim, frames);
    await sim.elapse(SECOND_END_WINDOW_MS);

    expect(details.state.settled).toBe(true);
    await sim.assertNoMoreWrites();

    return details;
};

const startDetails = async (options = {}) => {
    const { pos, sim } = await connect(options);
    const details = track(pos.details());
    await sim.expectCommand(DETAILS_COMMAND);

    return { pos, sim, details };
};

describe("PosIntegrado details", () => {
    it("reads every field of a sale", async () => {
        const [first, second] = await receive(
            (pos) => pos.details(),
            DETAILS_COMMAND,
            [DEBIT, CREDIT, END, END]
        );

        expect(first).toStrictEqual({
            functionCode: "0261",
            responseCode: { value: 0, message: "Aprobado", isSuccess: true },
            commerceCode: "597029414300",
            terminalId: "IT750050",
            ticket: "ABC123",
            authorizationCode: "708410",
            amount: 8000,
            last4Digits: "0331",
            operationNumber: 143,
            cardType: "DB",
            accountingDate: { raw: "000000", iso: null },
            accountNumber: "********331",
            cardBrand: "DB",
            realDate: { raw: "07042026085034", iso: "2026-04-07T08:50:34" },
            employeeId: null,
            tip: 0,
            installmentAmount: 0,
            installmentsCount: 0,
            raw: DEBIT
        });
        expect(second).toMatchObject({
            employeeId: 7,
            tip: 500,
            installmentAmount: 1670,
            installmentsCount: 6
        });
    });

    it.each([
        ["one empty frame", [DEBIT, END], 1],
        ["two empty frames", [DEBIT, CREDIT, END, END], 2],
        ["no sales", [NO_SALES, NO_SALES], 0],
        ["a rejection", ["0261|26||||||", "0261|26||||||"], 0]
    ])("finishes with %s", async (_name, frames, count) => {
        const details = await receive(
            (pos) => pos.details(),
            DETAILS_COMMAND,
            frames
        );

        expect(details).toHaveLength(count);
    });

    it("rejects a sale without a valid response code", async () => {
        const details = receive((pos) => pos.details(), DETAILS_COMMAND, [
            "0261|XX|597029414300|IT750050|ABC123|708410|8000",
            END
        ]);

        await expect(details).rejects.toHaveProperty(
            "name",
            "MalformedResponseError"
        );
    });

    it("is repeated without ACK", async () => {
        const result = expectRepeated((pos) => pos.details(), DETAILS_COMMAND);

        await expect(result).resolves.toBeUndefined();
    });
});

describe("PosIntegrado end of the details", () => {
    it("waits one second for a second empty frame", async () => {
        const { sim, details } = await startDetails();
        await sim.sendAck();
        await sendFrames(sim, [DEBIT, END]);

        await sim.elapse(SECOND_END_WINDOW_MS - 101);
        const settledEarly = details.state.settled;
        await sim.elapse(1);

        expect(settledEarly).toBe(false);
        expect(details.state.settled).toBe(true);
    });

    it("finishes as soon as the second empty frame arrives", async () => {
        const { sim, details } = await startDetails();
        await sim.sendAck();
        await sendFrames(sim, [END]);
        const settledEarly = details.state.settled;

        await sendFrames(sim, [END]);

        expect(settledEarly).toBe(false);
        await expect(details).resolves.toStrictEqual([]);
    });

    it("keeps a sale that arrives after the first empty frame", async () => {
        const details = await receive((pos) => pos.details(), DETAILS_COMMAND, [
            END,
            DEBIT
        ]);

        expect(details).toHaveLength(1);
    });

    it("does not extend the last wait with an intermediate message", async () => {
        const { sim, details } = await startDetails();
        await sim.sendAck();
        await sendFrames(sim, [DEBIT, END]);
        await sim.sendResponse("0900|82");

        await sim.elapse(SECOND_END_WINDOW_MS);

        expect(details.state.settled).toBe(true);
        await expect(details).resolves.toHaveLength(1);
    });
});

describe("PosIntegrado interrupted details", () => {
    it("fails without the empty frame", async () => {
        const { sim, details } = await startDetails({ timeoutMs: TIMEOUT_MS });
        await sim.sendAck();
        await sendFrames(sim, [DEBIT]);

        await sim.elapse(TIMEOUT_MS);

        await expect(details).rejects.toHaveProperty("name", "TimeoutError");
    });

    it("restarts the timeout with each sale", async () => {
        const { sim, details } = await startDetails({ timeoutMs: TIMEOUT_MS });
        await sim.sendAck();

        for (const operationNumber of [1, 2, 3]) {
            await sim.elapse(TIMEOUT_MS - 1000);
            await sendFrames(sim, [saleWith(operationNumber)]);
        }

        await sendFrames(sim, [END, END]);

        await expect(details).resolves.toHaveLength(3);
    });
});

describe("PosIntegrado repeated or late details", () => {
    it("keeps one copy of a sale that the POS sends again", async () => {
        const details = await receive((pos) => pos.details(), DETAILS_COMMAND, [
            DEBIT,
            DEBIT,
            CREDIT,
            END,
            DEBIT,
            CREDIT,
            END
        ]);

        expect(details.map(({ raw }) => raw)).toStrictEqual([DEBIT, CREDIT]);
    });

    it("waits for every sale that arrives after the empty frame", async () => {
        const { sim, details } = await startDetails();
        await sim.sendAck();
        await sendFrames(sim, [END]);

        for (const operationNumber of [1, 2, 3]) {
            await sim.elapse(500);
            await sendFrames(sim, [saleWith(operationNumber)]);
        }

        await sim.elapse(SECOND_END_WINDOW_MS);

        await expect(details).resolves.toHaveLength(3);
    });

    it("waits for a sale that is arriving when the last wait ends", async () => {
        const { sim, details } = await startDetails();
        const frame = buildIntegradoResponseFrame(CREDIT);
        await sim.sendAck();
        await sendFrames(sim, [DEBIT, END]);
        await sim.elapse(700);
        await sim.sendBytes(frame.subarray(0, 20));
        await sim.elapse(500);
        const settledEarly = details.state.settled;
        await sim.sendBytes(frame.subarray(20));
        await sim.elapse(SECOND_END_WINDOW_MS);

        expect(settledEarly).toBe(false);
        await expect(details).resolves.toHaveLength(2);
    });
});

describe("PosIntegrado details of a faulty POS", () => {
    it("ends the last wait although the POS repeats a sale", async () => {
        const { sim, details } = await startDetails();
        await sim.sendAck();
        await sendFrames(sim, [DEBIT, END]);

        for (let copy = 0; copy < 3; copy += 1) {
            await sim.elapse(400);
            await sendFrames(sim, [DEBIT]);
        }

        expect(details.state.settled).toBe(true);
        await expect(details).resolves.toHaveLength(1);
    });

    it("fails although the POS repeats a sale without an end", async () => {
        const { sim, details } = await startDetails({ timeoutMs: TIMEOUT_MS });
        await sim.sendAck();

        for (let copy = 0; copy < 3; copy += 1) {
            await sendFrames(sim, [DEBIT]);
            await sim.elapse(2000);
        }

        await expect(details).rejects.toHaveProperty("name", "TimeoutError");
    });

    it("returns the sales when the last frame never ends", async () => {
        const { sim, details } = await startDetails();
        const frame = buildIntegradoResponseFrame(CREDIT);
        await sim.sendAck();
        await sendFrames(sim, [DEBIT, END]);
        await sim.sendBytes(frame.subarray(0, 20));

        await sim.elapse(3000);

        await expect(details).resolves.toHaveLength(1);
    });

    it("rejects the details when the port is lost in the last wait", async () => {
        const { sim, details } = await startDetails();
        await sim.sendAck();
        await sendFrames(sim, [DEBIT, END]);

        await sim.loseConnection();

        await expect(details).rejects.toHaveProperty("name", "ConnectionError");
    });

    it("ignores the frames of a previous command", async () => {
        const { sim, details } = await startDetails();
        await sendFrames(sim, [CREDIT, END]);
        await sim.sendAck();
        await sendFrames(sim, [LATE_SALE, DEBIT, END, END]);

        const sales = await details;

        expect(sales.map(({ raw }) => raw)).toStrictEqual([DEBIT]);
    });

    it("rejects the details when the port is lost", async () => {
        const { sim, details } = await startDetails();
        await sim.sendAck();
        await sendFrames(sim, [DEBIT]);

        await sim.loseConnection();

        await expect(details).rejects.toHaveProperty("name", "ConnectionError");
    });
});

describe("PosIntegrado printed details", () => {
    it.each([
        ["details", "0260|0|"],
        ["multiCodeDetails", "0290|0|"]
    ] as const)("%s completes with the ACK", async (name, command) => {
        const { pos, sim } = await connect();
        const details = track<unknown>(pos[name]({ printOnPos: true }));
        await sim.expectCommand(command);
        await sim.sendAck();

        await expect(details).resolves.toStrictEqual([]);
        await sendFrames(sim, [NO_SALES, NO_SALES]);
        await sim.assertNoMoreWrites();
    });

    it.each([
        ["details", "0260|0|"],
        ["multiCodeDetails", "0290|0|"]
    ] as const)("%s is never repeated without ACK", async (name, command) => {
        const result = expectNotRepeated(
            (pos) => pos[name]({ printOnPos: true }),
            command
        );

        await expect(result).resolves.toBeUndefined();
    });
});

describe("PosIntegrado multicode details", () => {
    it("is repeated without ACK", async () => {
        const result = expectRepeated(
            (pos) => pos.multiCodeDetails(),
            "0290|1|"
        );

        await expect(result).resolves.toBeUndefined();
    });

    it("reads the change and the provider", async () => {
        const details = await receive(
            (pos) => pos.multiCodeDetails(),
            "0290|1|",
            [MULTI_CODE, MULTI_CODE_REAL, MULTI_CODE_END, MULTI_CODE_END]
        );

        expect(details).toMatchObject([
            {
                functionCode: "0291",
                change: 500,
                commerceProviderCode: "597012345678"
            },
            { change: 0, commerceProviderCode: null }
        ]);
    });

    it("is empty without sales", async () => {
        const result = receive((pos) => pos.multiCodeDetails(), "0290|1|", [
            MULTI_CODE_NO_SALES,
            MULTI_CODE_NO_SALES
        ]);

        await expect(result).resolves.toStrictEqual([]);
    });
});
