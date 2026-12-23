import { describe, expect, it } from "@jest/globals";
import { setupCharacterization, track } from "../support/characterization";
import type { AnyPos } from "../support/posSimulator";

const PORT_PATH = "/dev/mock-pos";
const LOAD_KEYS_APPROVED = "0810|00|597029414300|IM750164";
const REFUND_APPROVED = "1210|00|597029414300|IT750050|162529|123456||";
const WRITE_FAILED = "Failed to send message to POS.";

const { connectAutoservicio, connectIntegrado, disconnect, finish } =
    setupCharacterization();

const failNextWrite = (pos: AnyPos): void => {
    const port = pos.raw_serial_port();

    if (!port) {
        throw new Error("The POS did not create a serial port");
    }

    const write = port.write.bind(port);

    port.write = (...args: unknown[]) => {
        port.write = write;
        const callback = args.at(-1);

        if (typeof callback === "function") {
            Reflect.apply(callback, port, [new Error("Write error")]);
        }

        return true;
    };
};

describe("POSBase port events", () => {
    it("emits port_opened with the port name", async () => {
        const { pos, sim } = await connectAutoservicio();
        const ports: unknown[] = [];
        await disconnect(pos);

        pos.on("port_opened", (port) => {
            ports.push(port);
        });

        const connecting = track(pos.connect(PORT_PATH));
        await sim.restart();
        await sim.expectCommand("0100");
        await sim.sendAck();
        await connecting;

        expect(ports).toStrictEqual([PORT_PATH]);
        expect(pos.getConnectedPort()).toBe(PORT_PATH);
        await finish(pos, sim);
    });

    it("emits port_closed and forgets the port", async () => {
        const { pos } = await connectAutoservicio();
        let closed = 0;

        pos.on("port_closed", () => {
            closed += 1;
        });

        await disconnect(pos);

        expect(closed).toBe(1);
        expect(pos.isConnected()).toBe(false);
        expect(pos.getConnectedPort()).toBeNull();
    });
});

describe("POSBase command in progress", () => {
    it("rejects a second command without writing it", async () => {
        const { pos, sim } = await connectAutoservicio();

        const first = track(pos.loadKeys());
        await sim.expectCommand("0800");
        const second = track(pos.poll());

        await expect(second).rejects.toThrow(
            "Another message was already sent"
        );
        await sim.sendAck();
        await sim.sendResponse(LOAD_KEYS_APPROVED);
        await sim.expectAck();
        await expect(first).resolves.toMatchObject({ success: true });
        await finish(pos, sim);
    });
});

describe("POSBase write errors", () => {
    it("rejects the command", async () => {
        const { pos } = await connectAutoservicio();
        failNextWrite(pos);

        await expect(pos.poll()).rejects.toThrow(WRITE_FAILED);
    });

    it.failing("accepts a new command right after the failure", async () => {
        const { pos, sim } = await connectAutoservicio();
        failNextWrite(pos);
        await expect(pos.poll()).rejects.toThrow(WRITE_FAILED);

        const retry = track(pos.poll());
        await sim.expectCommand("0100");
        await sim.sendAck();

        await expect(retry).resolves.toBe(true);
    });
});

describe("POSIntegrado refund command", () => {
    it("sends the first six digits of the operation id", async () => {
        const { pos, sim } = await connectIntegrado();

        const pending = track(pos.refund("12345678"));
        await sim.expectCommand("1200|123456|");
        await sim.sendAck();
        await sim.sendResponse(REFUND_APPROVED);
        await sim.expectAck();

        await expect(pending).resolves.toMatchObject({ success: true });
        await finish(pos, sim);
    });
});
