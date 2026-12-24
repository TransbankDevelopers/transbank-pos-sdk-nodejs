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
    failReads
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

describe("serial transport lost port that stays open", () => {
    const losePortOnce = async () => {
        const context = await openTransport();
        const { binding } = context;
        const close = binding.close.bind(binding);
        binding.close = () => Promise.reject(new Error("Driver error"));
        await failReads(binding, new Error("USB lost"));

        return {
            ...context,
            restoreClose: () => {
                binding.close = close;
            }
        };
    };

    it("closes it when asked to close", async () => {
        const { transport, binding, handlers, restoreClose } =
            await losePortOnce();
        restoreClose();

        await transport.close();

        expect(binding.isOpen).toBe(false);
        expect(handlers.closed).toStrictEqual(["Driver error"]);
    });

    it("closes it after waiting for a close that fails", async () => {
        const { transport, binding } = await openTransport();
        const close = binding.close.bind(binding);
        binding.close = () => Promise.reject(new Error("Busy"));
        const finishClose = delayClose(binding);
        await failReads(binding, new Error("USB lost"));
        const closing = transport.close();
        binding.close = close;

        finishClose();
        await closing;

        expect(binding.isOpen).toBe(false);
    });

    it("rejects the close while it cannot be closed", async () => {
        const { transport, handlers, restoreClose } = await losePortOnce();

        await expect(transport.close()).rejects.toThrow("Driver error");

        expect(handlers.closed).toStrictEqual(["Driver error"]);
        restoreClose();
        await transport.close();
    });

    it("closes it before opening again", async () => {
        const { transport, binding, handlers, restoreClose } =
            await losePortOnce();
        restoreClose();
        const secondHandlers = createHandlers();

        await transport.open(secondHandlers);
        bindingOf(transport).emitData(Buffer.from("0810"));
        await settle();

        expect(binding.isOpen).toBe(false);
        expect(secondHandlers.received).toStrictEqual(["0810"]);
        expect(handlers.received).not.toContain("0810");
        await transport.close();
    });

    it("does not open again while it cannot be closed", async () => {
        const { transport, restoreClose } = await losePortOnce();

        const opening = transport.open(createHandlers());

        await expect(opening).rejects.toThrow("Driver error");
        restoreClose();
        await transport.open(createHandlers());
        expect(transport.serialPort?.isOpen).toBe(true);
        await transport.close();
    });
});
