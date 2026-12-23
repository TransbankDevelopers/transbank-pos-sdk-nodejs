import { describe, expect, it } from "@jest/globals";
import { setupCharacterization, track } from "../../support/characterization";
import { salesOf } from "../../support/assertions";
import type { PosSimulator } from "../../support/posSimulator";
import { callUntyped, toRecords } from "../../support/untyped";

const DEBIT_ONE =
    "0261|00|597029414300|IT750050|ABC123|708410|8000|3331|000143|DB|000000|  ********331      |DB|07042026|085034||0|0|00|";
const DEBIT_TWO =
    "0261|00|597029414300|IT750050|ABC123|388892|7000|3331|000144|DB|000000|  ********331      |DB|07042026|085628||0|0|00|";
const END = "0261|00|597029414300|IT750050||||||||||||||||";
const NO_SALES = "0261|11||||||||||||||||||";
const MULTI_CODE_SALE =
    "0291|00|597029414300|IT750050|abc123|757752|12000|9480|000135|CR|000000|0000000000000000000|MC|22102025|114016||0|0|00|0|597012345678|";
const MULTI_CODE_END = "0291|00|597029414300|IT750050||||||||||||||||||";
const INSTALLMENTS =
    "0261|00|597029414300|IT750050|abc123|757752|12000|9480|000135|CR|22102025|0000000000000000000|MC|22102025|114016|7|500|3334|03";
const MALFORMED = "0261|XX|597029414300|IT750050|ABC123|708410|8000";
const REAL_POS_DEBIT =
    "0261|00|597029414300|IT750147|NODE09|340567|1000|3331|000155|DB|000091|                   |DB|04122026|134955||0|0|00|";
const REAL_POS_CREDIT =
    "0261|00|597029414300|IT750147|NODE10|783034|10000|6590|000156|CR|006000|3000000000000000000|VI|04122026|135018||0|1670|06|";
const REAL_POS_END = "0261|00|597029414300|IT750147||||||||||||||||";
const REAL_POS_MULTI_CODE_CREDIT =
    "0291|00|597029414300|IT750147|NODE10|783034|10000|6590|000156|CR|006000|3000000000000000000|VI|04122026|135018||0|1670|06|0||";
const REAL_POS_MULTI_CODE_END =
    "0291|00|597029414300|IT750147||||||||||||||||||";
const REAL_POS_MULTI_CODE_NO_SALES = "0291|11||||||||||||||||||||";
const SECOND_END_FRAME_WINDOW_MS = 1000;
const ACK_TIMEOUT_MS = 1000;
const CONFIGURED_TIMEOUT_MS = 5000;

const { connectIntegrado, disconnect } = setupCharacterization();

const sendFrames = async (
    sim: PosSimulator,
    frames: string[]
): Promise<void> => {
    for (const frame of frames) {
        await sim.sendResponse(frame);
        await sim.expectAck();
    }
};

const details = async (
    printOnPos: boolean,
    command: string,
    frames: string[]
) => {
    const { pos, sim } = await connectIntegrado();

    const salesDetail = track(pos.salesDetail(printOnPos));
    await sim.expectCommand(command);
    await sim.sendAck();
    await sendFrames(sim, frames);
    await sim.elapse(SECOND_END_FRAME_WINDOW_MS);

    expect(salesDetail.state.settled).toBe(true);
    await disconnect(pos);
    await sim.assertNoMoreWrites();

    return salesOf(await salesDetail);
};

const multicodeDetails = async (
    printOnPos: boolean,
    command: string,
    frames: string[]
) => {
    const { sim, pos } = await connectIntegrado();

    const salesDetail = track(
        Promise.resolve(callUntyped(pos, "multicodeSalesDetail", printOnPos))
    );
    await sim.expectCommand(command);
    await sim.sendAck();
    await sendFrames(sim, frames);
    await sim.elapse(SECOND_END_FRAME_WINDOW_MS);

    expect(salesDetail.state.settled).toBe(true);

    return toRecords(await salesDetail);
};

describe("Integrado characterization - details - sales", () => {
    it("parses sales when print on POS is disabled", async () => {
        const responses = await details(false, "0260|1|", [
            DEBIT_ONE,
            DEBIT_TWO,
            END,
            END
        ]);

        expect(responses).toHaveLength(2);
        expect(responses[0]).toStrictEqual({
            functionCode: "0261",
            responseCode: 0,
            commerceCode: 597029414300,
            terminalId: "IT750050",
            responseMessage: "Aprobado",
            success: true,
            ticket: "ABC123",
            authorizationCode: "708410",
            amount: 8000,
            last4Digits: 3331,
            operationNumber: 143,
            cardType: "DB",
            accountingDate: "000000",
            accountNumber: "********331",
            cardBrand: "DB",
            realDate: "07042026",
            realTime: "085034",
            employeeId: null,
            tip: 0,
            installmentsAmount: 0,
            installmentsNumber: 0,
            rawResponse: DEBIT_ONE
        });
        expect(responses[1]?.authorizationCode).toBe("388892");
        expect(responses[1]?.amount).toBe(7000);
        expect(responses[1]?.operationNumber).toBe(144);
    });

    it.failing("finishes with a single empty frame", async () => {
        const responses = await details(false, "0260|1|", [DEBIT_ONE, END]);

        expect(responses).toHaveLength(1);
    });

    it("returns an empty list when there are no sales", async () => {
        const responses = await details(false, "0260|1|", [NO_SALES, NO_SALES]);

        expect(responses).toStrictEqual([]);
    });

    it("completes on ACK when print on POS is enabled", async () => {
        const { pos, sim } = await connectIntegrado();

        const salesDetail = track(pos.salesDetail(true));
        await sim.expectCommand("0260|0|");
        await sim.sendAck();

        await expect(salesDetail).resolves.toBe(true);
        await sendFrames(sim, [NO_SALES, NO_SALES]);
        await disconnect(pos);
        await sim.assertNoMoreWrites();
    });
});

describe("Integrado characterization - details - late frames and installments", () => {
    it.failing(
        "ignores late frames from a previous details command",
        async () => {
            const { pos, sim } = await connectIntegrado();

            const first = track(pos.salesDetail(false));
            await sim.expectCommand("0260|1|");
            await sim.sendAck();
            await sendFrames(sim, [DEBIT_ONE, END]);
            await sim.elapse(SECOND_END_FRAME_WINDOW_MS);
            expect(first.state.settled).toBe(true);

            const second = track(pos.salesDetail(false));
            await sim.expectCommand("0260|1|");
            await sendFrames(sim, [END]);
            await sim.sendAck();
            await sendFrames(sim, [DEBIT_TWO, END]);
            await sim.elapse(SECOND_END_FRAME_WINDOW_MS);
            expect(second.state.settled).toBe(true);

            expect(await first).toHaveLength(1);
            const secondResponses = salesOf(await second);
            expect(secondResponses).toHaveLength(1);
            expect(secondResponses[0]?.operationNumber).toBe(144);
        }
    );

    it.failing("parses installments", async () => {
        const responses = await details(false, "0260|1|", [INSTALLMENTS, END]);

        const [detail] = responses;
        expect(detail?.last4Digits).toBe(9480);
        expect(detail?.operationNumber).toBe(135);
        expect(detail?.cardType).toBe("CR");
        expect(detail?.accountingDate).toBe("22102025");
        expect(detail?.accountNumber).toBe("0000000000000000000");
        expect(detail?.cardBrand).toBe("MC");
        expect(detail?.realDate).toBe("22102025");
        expect(detail?.realTime).toBe("114016");
        expect(detail?.employeeId).toBe(7);
        expect(detail?.tip).toBe(500);
        expect(detail?.installmentsAmount).toBe(3334);
        expect(detail?.installmentsNumber).toBe(3);
    });
});

describe("Integrado characterization - details - errors", () => {
    it.failing("is retransmitted when the POS does not ACK", async () => {
        const { pos, sim } = await connectIntegrado();

        const salesDetail = track(pos.salesDetail(false));
        await sim.expectCommand("0260|1|");
        await sim.elapse(ACK_TIMEOUT_MS);
        await sim.expectCommand("0260|1|");
        await sim.sendAck();
        await sendFrames(sim, [DEBIT_ONE, END]);
        await sim.elapse(SECOND_END_FRAME_WINDOW_MS);

        expect(salesDetail.state.settled).toBe(true);
        expect(await salesDetail).toHaveLength(1);
    });

    it("fails with timeout without the end frame", async () => {
        const { pos, sim } = await connectIntegrado();
        pos.posTimeout = CONFIGURED_TIMEOUT_MS;

        const salesDetail = track(pos.salesDetail(false));
        await sim.expectCommand("0260|1|");
        await sim.sendAck();
        await sendFrames(sim, [DEBIT_ONE]);
        await sim.elapse(CONFIGURED_TIMEOUT_MS);

        await expect(salesDetail).rejects.toThrow();
    });

    it.failing(
        "fails as malformed when a sale has no response code",
        async () => {
            const { pos, sim } = await connectIntegrado();

            const salesDetail = track(pos.salesDetail(false));
            await sim.expectCommand("0260|1|");
            await sim.sendAck();
            await sendFrames(sim, [MALFORMED, END]);
            await sim.elapse(SECOND_END_FRAME_WINDOW_MS);

            expect(salesDetail.state.settled).toBe(true);
            await expect(salesDetail).rejects.toThrow();
        }
    );
});

describe("Integrado characterization - details - multi code", () => {
    it.failing(
        "multi code details parses change and commerce provider code",
        async () => {
            const responses = await multicodeDetails(false, "0290|1|", [
                MULTI_CODE_SALE,
                MULTI_CODE_SALE,
                MULTI_CODE_SALE,
                MULTI_CODE_END,
                MULTI_CODE_END
            ]);

            expect(responses).toHaveLength(3);
            expect(responses[0]?.functionCode).toBe("0291");
            expect(responses[0]?.cardBrand).toBe("MC");
            expect(responses[0]?.change).toBe(0);
            expect(responses[0]?.commerceProviderCode).toBe(597012345678);
        }
    );

    it.failing(
        "multi code details completes on ACK when print on POS is enabled",
        async () => {
            const { pos, sim } = await connectIntegrado();

            const salesDetail = track(
                Promise.resolve(callUntyped(pos, "multicodeSalesDetail", true))
            );
            await sim.expectCommand("0290|0|");
            await sim.sendAck();

            await expect(salesDetail).resolves.toBe(true);
        }
    );
});

describe("Integrado characterization - details - end frames", () => {
    it.failing("waits up to one second for a second empty frame", async () => {
        const { pos, sim } = await connectIntegrado();

        const salesDetail = track(pos.salesDetail(false));
        await sim.expectCommand("0260|1|");
        await sim.sendAck();
        await sendFrames(sim, [DEBIT_ONE, END]);
        await sim.elapse(SECOND_END_FRAME_WINDOW_MS - 1);
        expect(salesDetail.state.settled).toBe(false);
        await sim.elapse(1);

        expect(salesDetail.state.settled).toBe(true);
        expect(await salesDetail).toHaveLength(1);
    });

    it("finishes as soon as the second empty frame arrives", async () => {
        const { pos, sim } = await connectIntegrado();

        const salesDetail = track(pos.salesDetail(false));
        await sim.expectCommand("0260|1|");
        await sim.sendAck();
        await sendFrames(sim, [END]);
        await sim.assertNoWriteWithin(300);
        expect(salesDetail.state.settled).toBe(false);
        await sendFrames(sim, [END]);

        expect(salesDetail.state.settled).toBe(true);
        expect(await salesDetail).toStrictEqual([]);
    });
});

describe("Integrado characterization - details - real POS", () => {
    it("parses real POS sales ending with two empty frames", async () => {
        const responses = await details(false, "0260|1|", [
            REAL_POS_DEBIT,
            REAL_POS_CREDIT,
            REAL_POS_END,
            REAL_POS_END
        ]);

        expect(responses).toHaveLength(2);
        expect(responses[0]?.ticket).toBe("NODE09");
        expect(responses[0]?.accountNumber).toBeNull();
        expect(responses[0]?.installmentsNumber).toBe(0);
        expect(responses[1]?.authorizationCode).toBe("783034");
        expect(responses[1]?.installmentsAmount).toBe(1670);
        expect(responses[1]?.installmentsNumber).toBe(6);
        expect(responses[1]?.accountingDate).toBe("006000");
        expect(responses[1]?.realDate).toBe("04122026");
        expect(responses[1]?.realTime).toBe("135018");
    });

    it.failing(
        "multi code details parses real POS sales without provider code",
        async () => {
            const responses = await multicodeDetails(false, "0290|1|", [
                REAL_POS_MULTI_CODE_CREDIT,
                REAL_POS_MULTI_CODE_END,
                REAL_POS_MULTI_CODE_END
            ]);

            expect(responses).toHaveLength(1);
            expect(responses[0]?.ticket).toBe("NODE10");
            expect(responses[0]?.change).toBe(0);
            expect(responses[0]?.commerceProviderCode).toBeNull();
        }
    );

    it.failing(
        "multi code details returns an empty list for a real POS without sales",
        async () => {
            const responses = await multicodeDetails(false, "0290|1|", [
                REAL_POS_MULTI_CODE_NO_SALES,
                REAL_POS_MULTI_CODE_NO_SALES
            ]);

            expect(responses).toStrictEqual([]);
        }
    );
});
