const Transbank = require("../../src/index");
const { setupCharacterization, track } = require("../support/characterization");

const { connectAutoservicio, connectIntegrado, finish } =
    setupCharacterization();

const LOAD_KEYS_APPROVED = "0810|00|597029414300|IM750164";

const createLogger = () => {
    const lines = [];

    return { lines, log: (...args) => lines.push(args) };
};

describe("POSBase connection", () => {
    it("rejects a connection without a port name", async () => {
        const pos = new Transbank.POSIntegrado();

        await expect(pos.connect()).rejects.toThrow(
            "A port name is required to connect to the POS."
        );
        expect(pos.connecting).toBe(false);
    });

    it("allows a new connection after a rejected one", async () => {
        const failed = new Transbank.POSIntegrado();
        await expect(failed.connect(null)).rejects.toThrow();

        const { pos, sim } = await connectIntegrado();

        expect(pos.isConnected()).toBe(true);
        expect(failed.connecting).toBe(false);
        await finish(pos, sim);
    });
});

describe("POSBase debug output", () => {
    it("writes debug messages to the configured logger", () => {
        const pos = new Transbank.POSIntegrado();
        const logger = createLogger();
        pos.logger = logger;
        pos.setDebug(true);

        pos.debug("message", 1);

        expect(logger.lines).toEqual([["message", 1]]);
    });

    it("keeps connection errors out of the console while debug is disabled", async () => {
        const pos = new Transbank.POSAutoservicio();
        const logger = createLogger();
        const consoleLog = jest.spyOn(console, "log").mockImplementation();
        pos.logger = logger;
        pos.listPorts = async () => [{ path: "/dev/missing-pos" }];

        await expect(pos.autoconnect()).resolves.toBe(false);

        expect(logger.lines).toEqual([]);
        expect(consoleLog).not.toHaveBeenCalled();
        consoleLog.mockRestore();
    });

    it("reports connection errors to the logger while debug is enabled", async () => {
        const pos = new Transbank.POSAutoservicio();
        const logger = createLogger();
        pos.logger = logger;
        pos.setDebug(true);
        pos.listPorts = async () => [{ path: "/dev/missing-pos" }];

        await expect(pos.autoconnect()).resolves.toBe(false);

        const messages = logger.lines
            .flat()
            .filter((entry) => entry instanceof Error)
            .map((error) => error.message);

        expect(messages).toContain("Could not open serial connection...");
    });
});

describe("POSBase last sale errors", () => {
    it("rejects with the parser error", async () => {
        const { pos, sim } = await connectIntegrado();
        const parseError = new Error("Invalid last sale response");

        pos.lastSaleResponse = () => {
            throw parseError;
        };

        const pending = track(pos.getLastSale());
        await sim.expectCommand("0250|");
        await sim.sendAck();
        await sim.sendResponse("0260|00");
        await sim.expectAck();

        await expect(pending).rejects.toBe(parseError);
        await finish(pos, sim);
    });
});

describe("POSBase hexadecimal responses", () => {
    it("parses command responses in hexadecimal mode", async () => {
        const { pos, sim } = await connectAutoservicio();
        pos.getResponsesAsHexArray();

        const pending = track(pos.loadKeys());
        await sim.expectCommand("0800");
        await sim.sendAck();
        await sim.sendResponse(LOAD_KEYS_APPROVED);
        await sim.expectAck();

        await expect(pending).resolves.toMatchObject({
            functionCode: "0810",
            responseCode: 0,
            success: true
        });
        await finish(pos, sim);
    });

    it("resolves raw frames when sending in hexadecimal mode", async () => {
        const { pos, sim } = await connectAutoservicio();
        pos.getResponsesAsHexArray();

        const pending = track(pos.send("0800"));
        await sim.expectCommand("0800");
        await sim.sendAck();
        await sim.sendResponse(LOAD_KEYS_APPROVED);
        await sim.expectAck();

        const frame = await pending;

        expect(Buffer.isBuffer(frame)).toBe(true);
        const payload = frame.toString().slice(1, -2);

        expect(payload).toBe(LOAD_KEYS_APPROVED);
        await finish(pos, sim);
    });
});
