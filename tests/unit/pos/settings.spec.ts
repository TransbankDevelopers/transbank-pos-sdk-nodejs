import { afterEach, describe, expect, it, jest } from "@jest/globals";
import { SerialPortMock } from "serialport";
import { ConnectionError } from "../../../src/errors.js";
import { listPorts } from "../../../src/pos.js";
import { track } from "../../support/track.js";
import { PORT_PATH } from "../../support/fakePort.js";
import { ACK } from "../../support/frames.js";
import { createRecordingLogger } from "../../support/link.js";
import { lastOpenedPort } from "../../support/openedPorts.js";
import { INTEGRADO_MODEL, setupPos } from "../../support/pos.js";
import { MODEL, PosSimulator } from "../../support/posSimulator.js";
import { failClose } from "../../support/serialTransport.js";

const APPROVED = "0810|00|597029414300|IM750164";
const DEFAULT_TIMEOUT_MS = 150_000;
const ACK_TIMEOUT_MS = 1000;

const { startPos, connectPos, createPos } = setupPos();

describe("Pos model", () => {
    it("uses the baud rate of the model", async () => {
        await connectPos();

        expect(lastOpenedPort()?.openOptions.baudRate).toBe(19200);
    });

    it("prefers the configured baud rate", async () => {
        await connectPos({ baudRate: 9600 });

        expect(lastOpenedPort()?.openOptions.baudRate).toBe(9600);
    });

    it("validates the LRC of the model", async () => {
        const pos = createPos({}, INTEGRADO_MODEL);
        const sim = new PosSimulator(MODEL.INTEGRADO);
        const connecting = track(pos.connect(PORT_PATH));
        await sim.expectCommand("0100");
        await sim.sendAck();
        await connecting;

        const loadKeys = track(pos.loadKeys());
        await sim.expectCommand("0800");
        await sim.sendAck();
        await sim.nackInvalidThenAcceptValid(APPROVED);

        await expect(loadKeys).resolves.toHaveProperty("raw", APPROVED);
    });
});

describe("Pos default times", () => {
    it("waits 150 seconds for a response", async () => {
        const { pos, sim } = await connectPos();
        const loadKeys = track(pos.loadKeys());
        await sim.expectCommand("0800");
        await sim.sendAck();

        await sim.elapse(DEFAULT_TIMEOUT_MS - 200);
        const settledEarly = loadKeys.state.settled;
        await sim.elapse(200);

        expect(settledEarly).toBe(false);
        await expect(loadKeys).rejects.toHaveProperty("isAcknowledged", true);
    });

    it("sends a repeatable command four times without ACK", async () => {
        const { pos, sim } = await connectPos();
        const loadKeys = track(pos.loadKeys());

        for (let attempt = 0; attempt < 4; attempt += 1) {
            await sim.expectCommand("0800");
            await sim.elapse(ACK_TIMEOUT_MS);
        }

        await sim.assertNoWriteWithin(ACK_TIMEOUT_MS);
        expect(loadKeys.state.settled).toBe(false);
    });

    it("tells that the connection had no ACK", async () => {
        const { sim, connecting } = await startPos({ ackRetries: 0 });

        await sim.elapse(ACK_TIMEOUT_MS);

        await expect(connecting).rejects.toHaveProperty(
            "isAcknowledged",
            false
        );
    });
});

describe("Pos connection errors", () => {
    it.each([
        [true, [ACK]],
        [false, []]
    ])(
        "tells if the lost command was acknowledged (%p)",
        async (isAcknowledged, answers) => {
            const { pos, sim } = await connectPos();
            const loadKeys = track(pos.loadKeys());
            await sim.expectCommand("0800");
            await sim.sendBytes(Buffer.from(answers));

            await sim.loseConnection();

            await expect(loadKeys).rejects.toMatchObject({
                name: "ConnectionError",
                isAcknowledged,
                cause: { message: "Port lost" }
            });
        }
    );

    it("tells that the command could not be written", async () => {
        const { pos, sim } = await connectPos();
        const port = await sim.binding();
        port.write = () => Promise.reject(new Error("EIO"));

        const loadKeys = track(pos.loadKeys());

        await expect(loadKeys).rejects.toThrow(ConnectionError);
        await expect(loadKeys).rejects.toThrow("could not be written");
    });
});

describe("Pos port errors", () => {
    afterEach(() => {
        jest.restoreAllMocks();
    });

    it("tells that the ports could not be listed", async () => {
        jest.spyOn(SerialPortMock, "list").mockRejectedValue(new Error("EIO"));
        const listing = listPorts();
        const searching = createPos().autoconnect();

        await expect(listing).rejects.toThrow(ConnectionError);
        await expect(searching).rejects.toThrow(ConnectionError);
    });

    it("tells that the port failed to close", async () => {
        const { pos, sim } = await connectPos();
        const port = await sim.binding();
        failClose(port, new Error("Driver error"));

        const disconnecting = pos.disconnect();

        await expect(disconnecting).rejects.toMatchObject({
            name: "ConnectionError",
            cause: { message: "Driver error" }
        });
        expect(pos.connectedPort).toBeNull();
    });

    it("logs why a port was skipped", async () => {
        const logger = createRecordingLogger();
        const pos = createPos({ logger, ackRetries: 0 });
        const searching = track(pos.autoconnect());
        const sim = new PosSimulator(MODEL.AUTOSERVICIO);
        await sim.expectCommand("0100");
        await sim.elapse(ACK_TIMEOUT_MS);

        await expect(searching).resolves.toBeNull();
        expect(logger.entries).toContain(
            `debug ${PORT_PATH} skipped: The POS did not acknowledge the command in time.`
        );
    });
});

describe("Pos logger errors", () => {
    it("does not lose a response when the logger throws", async () => {
        const fail = (): never => {
            throw new Error("Logger error");
        };

        const { pos, sim } = await connectPos({
            logger: { debug: fail, trace: fail }
        });

        const loadKeys = track(pos.loadKeys());
        await sim.expectCommand("0800");
        await sim.sendAck();
        await sim.sendResponse(APPROVED);
        await sim.expectAck();

        await expect(loadKeys).resolves.toHaveProperty("raw", APPROVED);
    });
});

describe("Pos intermediate text", () => {
    it("reads the message as Latin-1", async () => {
        const { pos, sim } = await connectPos();
        const messages: string[] = [];

        pos.on("intermediate", ({ raw }) => {
            messages.push(raw);
        });

        await sim.sendResponse("0900|78|Ñ");

        expect(messages).toStrictEqual(["0900|78|Ñ"]);
    });
});
