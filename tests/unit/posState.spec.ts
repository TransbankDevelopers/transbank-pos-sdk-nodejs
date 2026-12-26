import { describe, expect, it } from "@jest/globals";
import Transbank from "../../src/index";
import { setupCharacterization, track } from "../support/characterization";
import { MODEL, PosSimulator } from "../support/posSimulator";

const PORT_PATH = "/dev/mock-pos";
const TIMEOUT_MS = 5000;
const ACK_TIMEOUT_MS = 1000;
const DETAIL = "0261|00|597029414300|IT750050|ABC123|708410|8000";

const { connectAutoservicio, connectIntegrado, finish } =
    setupCharacterization();

describe("POSBase finished commands", () => {
    it("does not end the next command with an old timeout", async () => {
        const { pos, sim } = await connectAutoservicio();
        pos.posTimeout = TIMEOUT_MS;
        const first = track(pos.poll());
        await sim.expectCommand("0100");
        await sim.elapse(500);
        await sim.sendAck();
        await first;
        await sim.elapse(TIMEOUT_MS - 1000);

        const second = track(pos.loadKeys());
        await sim.expectCommand("0800");
        await sim.elapse(ACK_TIMEOUT_MS);

        await sim.expectCommand("0800");
        expect(second.state.settled).toBe(false);
    });

    it("does not send later messages to an old callback", async () => {
        const { pos, sim } = await connectAutoservicio();
        const received: unknown[] = [];

        const sale = track(
            pos.sale(1000, "123456", true, false, (message) => {
                received.push(message.responseCode);
            })
        );

        await sim.expectCommand("0200|1000|123456|0|1");
        await sim.sendAck();
        await sim.sendResponse("0210|00");
        await sim.expectAck();
        await sale;

        await sim.sendResponse("0900|80");

        expect(received).toStrictEqual([]);
        await finish(pos, sim);
    });
});

describe("POSBase timeout of a command", () => {
    it("restarts with each sales detail", async () => {
        const { pos, sim } = await connectIntegrado();
        pos.posTimeout = TIMEOUT_MS;
        const pending = track(pos.send("0260|1|", true, () => false));
        await sim.expectCommand("0260|1|");
        await sim.sendAck();
        await sim.elapse(TIMEOUT_MS - 1000);
        await sim.sendResponse(DETAIL);
        await sim.elapse(TIMEOUT_MS - 1000);
        const settledEarly = pending.state.settled;

        await sim.elapse(1000);

        expect(settledEarly).toBe(false);
        await expect(pending).rejects.toThrow("in 5 seconds");
    });

    it("reports the missing response when an intermediate replaced the ACK", async () => {
        const { pos, sim } = await connectAutoservicio();
        pos.posTimeout = TIMEOUT_MS;
        const sale = track(pos.sale(1000, "123456", true));
        await sim.expectCommand("0200|1000|123456|0|1");
        await sim.sendResponse("0900|80");

        await sim.elapse(TIMEOUT_MS);

        await expect(sale).rejects.toThrow(
            "Response of POS has not been received in 5 seconds"
        );
    });
});

describe("POSBase public state", () => {
    it("resolves true when disconnecting", async () => {
        const { pos } = await connectAutoservicio();

        await expect(pos.disconnect()).resolves.toBe(true);
        await expect(pos.disconnect()).resolves.toBe(true);
    });

    it("does not look for ports while it is connecting", async () => {
        const pos = new Transbank.POSAutoservicio();
        const sim = new PosSimulator(MODEL.AUTOSERVICIO);
        let searches = 0;

        pos.listPorts = () => {
            searches += 1;

            return Promise.resolve([]);
        };

        const connecting = track(pos.connect(PORT_PATH));

        await expect(pos.autoconnect()).resolves.toBe(false);
        expect(searches).toBe(0);
        await sim.expectCommand("0100");
        await sim.sendAck();
        await connecting;
        await finish(pos, sim);
    });

    it("shows the bytes of the port with setDebug", async () => {
        const { pos, sim } = await connectAutoservicio();
        const lines: unknown[] = [];

        pos.logger = {
            log: (...args) => {
                lines.push(...args);
            }
        };

        pos.setDebug();
        const poll = track(pos.poll());
        await sim.expectCommand("0100");
        await sim.sendAck();
        await poll;

        expect(lines).toContain("written 02 30 31 30 30 03 02");
        expect(lines).toContain("read 06");
        await finish(pos, sim);
    });

    it("keeps the spaces of the raw response", async () => {
        const { pos, sim } = await connectAutoservicio();
        const response = "0810|00|597029414300|IM750164  ";
        const pending = track(pos.loadKeys());
        await sim.expectCommand("0800");
        await sim.sendAck();
        await sim.sendResponse(response);
        await sim.expectAck();

        await expect(pending).resolves.toMatchObject({ rawResponse: response });
        await finish(pos, sim);
    });
});
