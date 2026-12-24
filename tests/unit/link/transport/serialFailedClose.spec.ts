import { beforeEach, describe, expect, it } from "@jest/globals";
import { SerialPortMock } from "serialport";
import { track } from "../../../support/characterization";
import { settle } from "../../../support/posSimulator";
import {
    PORT_PATH,
    openTransport,
    delayClose
} from "../../../support/serialTransport";

beforeEach(() => {
    SerialPortMock.binding.reset();
    SerialPortMock.binding.createPort(PORT_PATH, { echo: false, record: true });
});

describe("serial transport close that fails", () => {
    it("rejects a write that waits for it", async () => {
        const { transport, binding, handlers } = await openTransport();
        const close = binding.close.bind(binding);
        binding.close = () => Promise.reject(new Error("Busy"));
        const finishClose = delayClose(binding);
        const closing = expect(transport.close()).rejects.toThrow("Busy");
        const writing = track(transport.write(Buffer.from("0100")));

        finishClose();
        await closing;
        await settle();
        const { settled } = writing.state;

        expect(settled).toBe(true);
        await expect(writing).rejects.toThrow("The serial port is not open.");
        expect(handlers.closed).toStrictEqual([]);
        binding.close = close;
        await transport.close();
    });

    it("rejects a write that failed meanwhile", async () => {
        const { transport, binding } = await openTransport();
        binding.write = () => Promise.reject(new Error("EIO"));
        const writing = track(transport.write(Buffer.from("0100")));
        binding.close = () => Promise.reject(new Error("Busy"));
        const finishClose = delayClose(binding);
        const closing = expect(transport.close()).rejects.toThrow("Busy");

        await settle();
        finishClose();
        await closing;
        await settle();
        const { settled } = writing.state;

        expect(settled).toBe(true);
        await expect(writing).rejects.toThrow("EIO");
    });

    it("reports the lost port when the driver releases it anyway", async () => {
        const { transport, binding, handlers } = await openTransport();
        const close = binding.close.bind(binding);

        binding.close = async () => {
            await close();
            throw new Error("Driver error");
        };

        await expect(transport.close()).rejects.toThrow("Driver error");

        expect(handlers.closed).toStrictEqual(["Driver error"]);
        await expect(transport.close()).resolves.toBeUndefined();
    });
});
