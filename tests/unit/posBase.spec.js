const Transbank = require("../../src/index");
const { setupCharacterization, track } = require("../support/characterization");
const { MODEL, PosSimulator } = require("../support/posSimulator");

const PORT_PATH = "/dev/mock-pos";
const MISSING_PORT_PATH = "/dev/missing-pos";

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

    it("connects the same instance after a failed connection", async () => {
        const pos = new Transbank.POSIntegrado();
        const sim = new PosSimulator(pos, MODEL.INTEGRADO);
        await expect(pos.connect(MISSING_PORT_PATH)).rejects.toThrow(
            "Could not open serial connection..."
        );

        const connecting = track(pos.connect(PORT_PATH));
        await sim.expectCommand("0100");
        await sim.sendAck();

        await expect(connecting).resolves.toBe(true);
        expect(pos.connecting).toBe(false);
        await finish(pos, sim);
    });

    it("rejects a second connection while the first is in progress", async () => {
        const pos = new Transbank.POSIntegrado();
        const sim = new PosSimulator(pos, MODEL.INTEGRADO);

        const first = track(pos.connect(PORT_PATH));
        const second = track(pos.connect(PORT_PATH));

        await expect(second).rejects.toThrow(
            "Another connect command was already sent and it is still waiting"
        );
        await sim.expectCommand("0100");
        await sim.sendAck();
        await expect(first).resolves.toBe(true);
        expect(pos.connecting).toBe(false);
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

const SALE_APPROVED =
    "0210|00|597029414300|IT750050|ABC123|925171|1200|00|0|3331|000072|DB|000000|0000000000000000331|P|16032026|120653||||";
const DETAIL_SALE =
    "0261|00|597029414300|IT750050|ABC123|708410|8000|3331|000143|DB|000000|  ********331      |DB|07042026|085034||0|0|00|";
const DETAIL_END = "0261|00|597029414300|IT750050||||||||||||||||";
const DETAIL_END_WINDOW_MS = 1000;

describe("POSBase hexadecimal mode", () => {
    it("parses command responses", async () => {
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

    it("resolves send with the response text", async () => {
        const { pos, sim } = await connectAutoservicio();
        pos.getResponsesAsHexArray();

        const pending = track(pos.send("0800"));
        await sim.expectCommand("0800");
        await sim.sendAck();
        await sim.sendResponse(LOAD_KEYS_APPROVED);
        await sim.expectAck();

        await expect(pending).resolves.toBe(LOAD_KEYS_APPROVED);
        await finish(pos, sim);
    });

    it("parses intermediate messages", async () => {
        const { pos, sim } = await connectIntegrado();
        const received = [];
        pos.getResponsesAsHexArray();

        const pending = track(
            pos.sale(1200, "ABC123", true, true, (message) =>
                received.push(message.responseCode)
            )
        );

        await sim.expectCommand("0200|1200|ABC123||1|1");
        await sim.sendAck();
        await sim.sendResponse("0900|84");
        await sim.expectAck();
        await sim.sendResponse(SALE_APPROVED);
        await sim.expectAck();

        await expect(pending).resolves.toMatchObject({ success: true });
        expect(received).toEqual([84]);
        await finish(pos, sim);
    });

    it("parses the sales detail", async () => {
        const { pos, sim } = await connectIntegrado();
        pos.getResponsesAsHexArray();

        const pending = track(pos.salesDetail(false));
        await sim.expectCommand("0260|1|");
        await sim.sendAck();

        for (const frame of [DETAIL_SALE, DETAIL_END, DETAIL_END]) {
            await sim.sendResponse(frame);
            await sim.expectAck();
        }

        await sim.elapse(DETAIL_END_WINDOW_MS);
        const sales = await pending;

        expect(sales).toHaveLength(1);
        expect(sales[0].authorizationCode).toBe("708410");
        await finish(pos, sim);
    });
});
