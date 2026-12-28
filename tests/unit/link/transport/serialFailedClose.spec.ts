import { beforeEach, describe, expect, it } from "@jest/globals";
import { SerialPortMock } from "serialport";
import { track } from "../../../support/characterization";
import { settle } from "../../../support/posSimulator";
import {
    PORT_PATH,
    createHandlers,
    bindingOf,
    openTransport,
    delayClose,
    failClose,
    failReads
} from "../../../support/serialTransport";

beforeEach(() => {
    SerialPortMock.binding.reset();
    SerialPortMock.binding.createPort(PORT_PATH, { echo: false, record: true });
});

describe("serial transport close that fails", () => {
    it("rejects a write that waits for it", async () => {
        const { transport, binding, handlers } = await openTransport();
        failClose(binding, new Error("Busy"));
        const finishClose = delayClose(binding);
        const closing = expect(transport.close()).rejects.toThrow("Busy");
        const writing = track(transport.write(Buffer.from("0100")));

        finishClose();
        await closing;
        await settle();
        const { settled } = writing.state;

        expect(settled).toBe(true);
        await expect(writing).rejects.toThrow("The serial port is not open.");
        expect(handlers.closed).toStrictEqual(["Busy"]);
    });

    it("rejects a write that failed meanwhile", async () => {
        const { transport, binding } = await openTransport();
        binding.write = () => Promise.reject(new Error("EIO"));
        const writing = track(transport.write(Buffer.from("0100")));
        failClose(binding, new Error("Busy"));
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

    it("reports the lost port", async () => {
        const { transport, binding, handlers } = await openTransport();
        failClose(binding, new Error("Driver error"));

        await expect(transport.close()).rejects.toThrow("Driver error");

        expect(handlers.closed).toStrictEqual(["Driver error"]);
        await expect(transport.close()).resolves.toBeUndefined();
    });

    it("opens again after losing a port whose close fails", async () => {
        const { transport, binding, handlers } = await openTransport();
        failClose(binding, new Error("Driver error"));
        await failReads(binding, new Error("USB lost"));
        const secondHandlers = createHandlers();

        await transport.open(secondHandlers);
        bindingOf(transport).emitData(Buffer.from("0810"));
        await settle();

        expect(secondHandlers.received).toStrictEqual(["0810"]);
        expect(handlers.received).not.toContain("0810");
        expect(handlers.closed).toStrictEqual(["Driver error"]);
        await transport.close();
    });
});
