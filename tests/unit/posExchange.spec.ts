import { describe, expect, it } from "@jest/globals";
import Transbank from "../../src/index";
import { setupCharacterization, track } from "../support/characterization";
import {
    buildFrameWithInvalidLrc,
    buildIntegradoResponseFrame,
    buildResponseFrame
} from "../support/frames";
import { lastOpenedPort } from "../support/openedPorts";
import { MODEL, PosSimulator } from "../support/posSimulator";

const PORT_PATH = "/dev/mock-pos";
const SALE_COMMAND = "0200|1000|123456|0|0";
const LATE_SALE = "0210|00|597029414300|IM750164|999999";
const DETAIL_SALE =
    "0261|00|597029414300|IT750050|ABC123|708410|8000|3331|000143|DB|000000|  ********331      |DB|07042026|085034||0|0|00|";
const TIMEOUT_MS = 5000;
const FRAME_TIMEOUT_MS = 2000;
const CLOSED = "The connection was closed before receiving the response";

const { connectAutoservicio, connectIntegrado, finish } =
    setupCharacterization();

describe("POSBase late responses", () => {
    it("loses a response that arrives after the timeout", async () => {
        const { pos, sim } = await connectAutoservicio();
        pos.posTimeout = TIMEOUT_MS;
        const sale = track(pos.sale(1000, "123456"));
        await sim.expectCommand(SALE_COMMAND);
        await sim.sendAck();
        await sim.elapse(TIMEOUT_MS);
        await expect(sale).rejects.toThrow(
            "Response of POS has not been received in 5 seconds"
        );

        await sim.sendResponse(LATE_SALE);
        await sim.expectAck();
        const poll = track(pos.poll());
        await sim.expectCommand("0100");
        await sim.sendAck();

        await expect(poll).resolves.toBe(true);
        await finish(pos, sim);
    });

    it("discards the detail received before the ACK of the command", async () => {
        const { pos, sim } = await connectIntegrado();
        const received: unknown[] = [];

        const pending = track(
            pos.send("0260|1|", true, (response) => {
                received.push(response);

                return true;
            })
        );

        await sim.expectCommand("0260|1|");
        await sim.sendResponse("0261|00|late");
        await sim.expectAck();
        await sim.sendAck();
        await sim.sendResponse(DETAIL_SALE);
        await sim.expectAck();

        await expect(pending).resolves.toBe(DETAIL_SALE);
        expect(received).toStrictEqual([DETAIL_SALE]);
        await finish(pos, sim);
    });

    it("completes a sale after a truncated response", async () => {
        const { pos, sim } = await connectAutoservicio();
        await sim.sendBytes(buildResponseFrame(LATE_SALE).subarray(0, 10));
        await sim.elapse(FRAME_TIMEOUT_MS);

        const sale = track(pos.sale(1000, "123456"));
        await sim.expectCommand(SALE_COMMAND);
        await sim.sendAck();
        await sim.sendResponse("0210|00");
        await sim.expectAck();

        await expect(sale).resolves.toMatchObject({ success: true });
        await finish(pos, sim);
    });
});

describe("POSBase intermediate callback", () => {
    it.each([
        ["Autoservicio", connectAutoservicio, buildResponseFrame],
        ["Integrado", connectIntegrado, buildIntegradoResponseFrame]
    ])("receives the raw frame of %s", async (_name, connect, build) => {
        const { pos, sim } = await connect();
        const frames: Buffer[] = [];

        const pending = track(
            pos.send("0200|1000|123456|0|1", true, (_response, frame) => {
                frames.push(frame);
            })
        );

        await sim.expectCommand("0200|1000|123456|0|1");
        await sim.sendAck();
        await sim.sendResponse("0900|78");
        await sim.sendResponse("0210|00");
        await sim.expectAck();
        await pending;

        expect(frames).toStrictEqual([build("0900|78")]);
        await finish(pos, sim);
    });

    it("receives the bytes sent by the POS when the LRC is invalid", async () => {
        const { pos, sim } = await connectAutoservicio();
        const invalid = buildFrameWithInvalidLrc("0900|78");
        const frames: Buffer[] = [];

        const pending = track(
            pos.send("0200|1000|123456|0|1", true, (_response, frame) => {
                frames.push(frame);
            })
        );

        await sim.expectCommand("0200|1000|123456|0|1");
        await sim.sendAck();
        await sim.sendBytes(invalid);
        await sim.sendResponse("0210|00");
        await sim.expectAck();
        await pending;

        expect(frames).toStrictEqual([invalid]);
        await finish(pos, sim);
    });

    it("restarts the command timeout with each message", async () => {
        const { pos, sim } = await connectAutoservicio();
        pos.posTimeout = TIMEOUT_MS;
        const sale = track(pos.sale(1000, "123456", true));
        await sim.expectCommand("0200|1000|123456|0|1");
        await sim.sendAck();
        await sim.elapse(TIMEOUT_MS - 1000);
        await sim.sendResponse("0900|78");
        await sim.elapse(TIMEOUT_MS - 1000);
        const settledEarly = sale.state.settled;

        await sim.elapse(1000);

        expect(settledEarly).toBe(false);
        await expect(sale).rejects.toThrow("in 5 seconds");
    });

    it("completes the sale when the callback throws", async () => {
        const { pos, sim } = await connectAutoservicio();

        const sale = track(
            pos.sale(1000, "123456", true, false, () => {
                throw new Error("Callback error");
            })
        );

        await sim.expectCommand("0200|1000|123456|0|1");
        await sim.sendAck();
        const intermediate = sim.sendResponse("0900|78");
        await expect(intermediate).rejects.toThrow("Callback error");
        await sim.sendResponse("0210|00");
        await sim.expectAck();

        await expect(sale).resolves.toMatchObject({ success: true });
        await finish(pos, sim);
    });

    it("rejects the detail when its callback throws", async () => {
        const { pos, sim } = await connectIntegrado();
        const failure = new Error("Callback error");

        const pending = track(
            pos.send("0260|1|", true, () => {
                throw failure;
            })
        );

        await sim.expectCommand("0260|1|");
        await sim.sendAck();
        await sim.sendResponse(DETAIL_SALE);
        await sim.expectAck();

        await expect(pending).rejects.toBe(failure);
        await finish(pos, sim);
    });
});

describe("POSBase NACK after the ACK timeout", () => {
    it("never sends a sale again", async () => {
        const { pos, sim } = await connectAutoservicio();
        const sale = track(pos.sale(1000, "123456"));
        await sim.expectCommand(SALE_COMMAND);
        await sim.elapse(1500);

        await sim.sendNack();
        await sim.assertNoMoreWrites();
        await sim.sendResponse("0210|00");
        await sim.expectAck();

        await expect(sale).resolves.toMatchObject({ success: true });
        await finish(pos, sim);
    });

    it("fails a repeatable command without retries left", async () => {
        const { pos, sim } = await connectAutoservicio();
        pos.ackRetries = 0;
        const loadKeys = track(pos.loadKeys());
        await sim.expectCommand("0800");
        await sim.elapse(1500);

        await sim.sendNack();

        await expect(loadKeys).rejects.toThrow(
            "The POS did not accept the message."
        );
        await finish(pos, sim);
    });
});

describe("POSBase failed commands", () => {
    it("reports a message that the POS never accepts", async () => {
        const { pos, sim } = await connectAutoservicio();
        pos.ackRetries = 1;
        const sale = track(pos.sale(1000, "123456"));
        await sim.expectCommand(SALE_COMMAND);
        await sim.sendNack();
        await sim.expectCommand(SALE_COMMAND);
        await sim.sendNack();

        await expect(sale).rejects.toThrow(
            "The POS did not accept the message."
        );
        await finish(pos, sim);
    });

    it("reports a command that was never acknowledged", async () => {
        const { pos, sim } = await connectAutoservicio();
        pos.posTimeout = TIMEOUT_MS;
        const sale = track(pos.sale(1000, "123456"));
        await sim.expectCommand(SALE_COMMAND);
        await sim.elapse(TIMEOUT_MS);

        await expect(sale).rejects.toThrow(
            "ACK has not been received in 5000 ms."
        );
        await finish(pos, sim);
    });

    it("does not report an acknowledged sale as a failed send", async () => {
        const { pos, sim } = await connectAutoservicio();
        const sale = track(pos.sale(1000, "123456"));
        await sim.expectCommand(SALE_COMMAND);
        await sim.sendAck();
        const port = await sim.binding();
        port.write = () => Promise.reject(new Error("Write error"));

        await sim.sendBytes(buildFrameWithInvalidLrc("0210|00"));

        await expect(sale).rejects.toThrow(CLOSED);
        expect(pos.isConnected()).toBe(false);
    });

    it("rejects the command in progress when disconnecting", async () => {
        const { pos, sim } = await connectAutoservicio();
        const sale = track(pos.sale(1000, "123456"));
        await sim.expectCommand(SALE_COMMAND);
        await sim.sendAck();

        await pos.disconnect();

        await expect(sale).rejects.toThrow(CLOSED);
        expect(pos.waiting).toBe(false);
    });
});

describe("POSBase connection without an answer", () => {
    it("fails and closes the port when the POS does not answer", async () => {
        const pos = new Transbank.POSAutoservicio();
        pos.ackRetries = 0;
        const sim = new PosSimulator(MODEL.AUTOSERVICIO);
        const connecting = track(pos.connect(PORT_PATH));
        await sim.expectCommand("0100");

        await sim.elapse(pos.ackTimeout);

        await expect(connecting).rejects.toThrow(
            "ACK has not been received in 1000 ms."
        );
        expect(lastOpenedPort()?.isOpen).toBe(false);
        expect(pos.isConnected()).toBe(false);
    });
});

describe("POSBase invalid timeouts", () => {
    it.each(["posTimeout", "ackTimeout"] as const)(
        "rejects the command with an invalid %s and accepts the next one",
        async (property) => {
            const { pos, sim } = await connectAutoservicio();
            const valid = pos[property];
            pos[property] = Number.NaN;

            await expect(pos.poll()).rejects.toThrow(RangeError);
            await sim.assertNoMoreWrites();
            pos[property] = valid;
            const poll = track(pos.poll());
            await sim.expectCommand("0100");
            await sim.sendAck();

            await expect(poll).resolves.toBe(true);
            await finish(pos, sim);
        }
    );
});

describe("POSBase invalid configuration", () => {
    it.each([
        ["posTimeout", 0],
        ["ackTimeout", Number.NaN],
        ["ackRetries", -1]
    ] as const)("autoconnect rejects %s = %p", async (property, value) => {
        const pos = new Transbank.POSAutoservicio();
        let searches = 0;
        pos[property] = value;

        pos.listPorts = () => {
            searches += 1;

            return Promise.resolve([]);
        };

        await expect(pos.autoconnect()).rejects.toThrow(RangeError);
        expect(searches).toBe(0);
    });

    it("keeps the connection when connect has an invalid timeout", async () => {
        const { pos } = await connectAutoservicio();
        pos.ackTimeout = 0;

        await expect(pos.connect(PORT_PATH)).rejects.toThrow(RangeError);

        expect(pos.isConnected()).toBe(true);
        expect(pos.connecting).toBe(false);
    });
});
