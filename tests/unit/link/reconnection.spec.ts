import { beforeEach, describe, expect, it } from "@jest/globals";
import { SerialPortMock } from "serialport";
import { Session } from "../../../src/link";
import { SerialTransport } from "../../../src/link/transport/serial";
import { ACK, buildResponseFrame } from "../../support/frames";
import { ManualClock } from "../../support/link";
import { settle } from "../../support/posSimulator";

const PORT_PATH = "/dev/mock-pos";

const currentBinding = (transport: SerialTransport) => {
    const port: unknown = transport.serialPort;

    if (!(port instanceof SerialPortMock) || !port.port) {
        throw new Error("The mock port is not open");
    }

    return port.port;
};

beforeEach(() => {
    SerialPortMock.binding.reset();
    SerialPortMock.binding.createPort(PORT_PATH, { echo: false, record: true });
});

describe("session over the serial transport", () => {
    it("publishes and answers each frame once after reconnecting", async () => {
        const transport = new SerialTransport({
            path: PORT_PATH,
            baudRate: 19200
        });
        const session = new Session(
            transport,
            {
                ackTimeoutMs: 1000,
                ackRetries: 3,
                frameTimeoutMs: 2000,
                responseLrc: "includesStx"
            },
            { clock: new ManualClock() }
        );
        const events: string[] = [];

        session.subscribe((event) => {
            events.push(event.type);
        });

        await session.open();
        await session.close();
        await session.open();
        await session.close();
        await session.open();

        const binding = currentBinding(transport);
        binding.emitData(buildResponseFrame("0810|00"));
        await settle();
        const written = [...binding.recording];
        await session.close();

        expect(written).toStrictEqual([ACK]);
        expect(events).toStrictEqual([
            "disconnected",
            "disconnected",
            "frame",
            "disconnected"
        ]);
    });
});
