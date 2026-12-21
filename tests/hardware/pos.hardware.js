const Transbank = require("../../index");

const SHORT_TIMEOUT_MS = 10000;
const HOST_TIMEOUT_MS = 60000;
const SALE_TIMEOUT_MS = 150000;
const MODELS = ["autoservicio", "integrado"];

const env = process.env;
const port = env.TBK_POS_PORT;
const model = (env.TBK_POS_MODEL ?? "").toLowerCase();

if (port && !MODELS.includes(model)) {
    throw new Error(
        `TBK_POS_MODEL debe ser autoservicio o integrado, no "${env.TBK_POS_MODEL ?? ""}"`
    );
}

const isAutoservicio = model === "autoservicio";
const isIntegrado = model === "integrado";
const isSet = (name) => env[name] !== undefined && env[name] !== "";
const sendVoucher = () => env.TBK_POS_VOUCHER !== "0";

const describeHardware = port ? describe : describe.skip;
const itWhen = (condition) => (condition ? it : it.skip);
const itFailingWhen = (condition) => (condition ? it.failing : it.skip);

const log = (label, value) => {
    console.info(`${label}:\n${JSON.stringify(value, null, 2)}`);
};

const logIntermediate = (intermediate) =>
    log("mensaje intermedio", intermediate);

const parseInteger = (name) => {
    const value = env[name] ?? "";
    if (!/^\d+$/.test(value)) {
        throw new Error(`${name} debe ser un entero positivo, no "${value}"`);
    }

    return Number.parseInt(value, 10);
};

describeHardware(`POS real (${model}) en ${port}`, () => {
    const opened = [];

    const open = async (timeoutMs, posModel = model) => {
        const pos =
            posModel === "integrado"
                ? new Transbank.POSIntegrado()
                : new Transbank.POSAutoservicio();
        opened.push(pos);
        pos.posTimeout = timeoutMs;
        const baudRate = isSet("TBK_POS_BAUD_RATE")
            ? parseInteger("TBK_POS_BAUD_RATE")
            : undefined;
        await pos.connect(port, baudRate);
        return pos;
    };

    afterEach(async () => {
        while (opened.length > 0) {
            const pos = opened.pop();
            if (pos.isConnected()) {
                await pos.disconnect();
            }
        }
    });

    it("lists the serial ports", async () => {
        const ports = await new Transbank.POSIntegrado().listPorts();

        log("puertos", ports);
        expect(Array.isArray(ports)).toBe(true);
    });

    it("receives ACK for poll", async () => {
        const pos = await open(SHORT_TIMEOUT_MS);

        await expect(pos.poll()).resolves.toBe(true);
    });

    itWhen(isAutoservicio)(
        "autoservicio receives ACK for initialization",
        async () => {
            const pos = await open(SHORT_TIMEOUT_MS);

            await expect(pos.initialization()).resolves.toBe(true);
        }
    );

    it("load keys are approved by the POS", async () => {
        const pos = await open(HOST_TIMEOUT_MS);

        const response = await pos.loadKeys();

        log("carga de llaves", response);
        expect(response.success).toBe(true);
        expect(response.commerceCode).not.toBeNull();
        expect(response.terminalId).not.toBeNull();
    });

    it("poll right after load keys receives ACK", async () => {
        const pos = await open(HOST_TIMEOUT_MS);

        await pos.loadKeys();

        await expect(pos.poll()).resolves.toBe(true);
    });

    it("port reopens right after disconnect", async () => {
        const first = await open(SHORT_TIMEOUT_MS);
        await expect(first.poll()).resolves.toBe(true);

        await first.disconnect();

        const second = await open(SHORT_TIMEOUT_MS);
        await expect(second.poll()).resolves.toBe(true);
    });

    itWhen(isAutoservicio)(
        "initialization response is reported by the POS",
        async () => {
            const pos = await open(SHORT_TIMEOUT_MS);

            const response = await pos.initializationResponse();

            log("resultado de la inicialización", response);
            expect(response.functionCode).toBe("1080");
            expect(response.transactionDate).not.toBeNull();
        }
    );

    itWhen(isAutoservicio && isSet("TBK_POS_SALE"))(
        "autoservicio sale is answered by the POS",
        async () => {
            const pos = await open(SALE_TIMEOUT_MS);

            const response = await pos.sale(
                parseInteger("TBK_POS_SALE"),
                "NODE01",
                true,
                true,
                logIntermediate
            );

            log("venta", response);
            expect(response.functionCode).toBe("0210");
        }
    );

    itWhen(isAutoservicio)(
        "autoservicio last sale is answered by the POS",
        async () => {
            const pos = await open(SHORT_TIMEOUT_MS);

            const response = await pos.getLastSale(true);

            log("última venta", response);
            expect(response.functionCode).toBe("0260");
        }
    );

    itWhen(
        isAutoservicio &&
            isSet("TBK_POS_MULTI_CODE_SALE") &&
            isSet("TBK_POS_MULTI_CODE_COMMERCE")
    )("autoservicio multicode sale is answered by the POS", async () => {
        const pos = await open(SALE_TIMEOUT_MS);

        const response = await pos.multicodeSale(
            parseInteger("TBK_POS_MULTI_CODE_SALE"),
            "NODE02",
            parseInteger("TBK_POS_MULTI_CODE_COMMERCE"),
            true,
            true,
            logIntermediate
        );

        log("venta multicódigo", response);
        expect(response.functionCode).toBe("0271");
    });

    itWhen(isAutoservicio && isSet("TBK_POS_CLOSE_BATCH"))(
        "autoservicio close batch is answered by the POS",
        async () => {
            const pos = await open(HOST_TIMEOUT_MS);

            const response = await pos.closeDay(true);

            log("cierre de lote", response);
            expect(response.functionCode).toBe("0510");
        }
    );

    itWhen(isIntegrado && isSet("TBK_POS_SET_NORMAL_MODE"))(
        "integrado receives ACK for set normal mode",
        async () => {
            const pos = await open(SHORT_TIMEOUT_MS);

            await expect(pos.changeToNormalMode()).resolves.toBe(true);
        }
    );

    itWhen(isIntegrado && isSet("TBK_POS_SALE"))(
        "integrado sale is answered by the POS",
        async () => {
            const pos = await open(SALE_TIMEOUT_MS);

            const response = await pos.sale(
                parseInteger("TBK_POS_SALE"),
                env.TBK_POS_TICKET ?? "NODE01",
                true,
                sendVoucher(),
                logIntermediate
            );

            log("venta", response);
            expect(response.functionCode).toBe("0210");
        }
    );

    itWhen(isIntegrado)(
        "integrado last sale is answered by the POS",
        async () => {
            const pos = await open(SHORT_TIMEOUT_MS);

            const response = await pos.getLastSale();

            log("última venta", response);
            expect(response.functionCode).toBe("0260");
        }
    );

    itWhen(
        isIntegrado &&
            isSet("TBK_POS_MULTI_CODE_SALE") &&
            isSet("TBK_POS_MULTI_CODE_COMMERCE")
    )("integrado multicode sale is answered by the POS", async () => {
        const pos = await open(SALE_TIMEOUT_MS);

        const response = await pos.multicodeSale(
            parseInteger("TBK_POS_MULTI_CODE_SALE"),
            env.TBK_POS_TICKET ?? "NODE02",
            parseInteger("TBK_POS_MULTI_CODE_COMMERCE"),
            true,
            sendVoucher(),
            logIntermediate
        );

        log("venta multicódigo", response);
        expect(response.functionCode).toBe("0271");
    });

    itFailingWhen(isIntegrado)(
        "integrado multicode last sale is answered by the POS",
        async () => {
            const pos = await open(SHORT_TIMEOUT_MS);

            const response = await pos.multicodeLastSale(sendVoucher());

            log("última venta multicódigo", response);
            expect(response.functionCode).toBe("0281");
        }
    );

    itWhen(isIntegrado && isSet("TBK_POS_REFUND"))(
        "integrado refund is answered by the POS",
        async () => {
            const pos = await open(SALE_TIMEOUT_MS);

            const response = await pos.refund(env.TBK_POS_REFUND);

            log("anulación", response);
            expect(response.functionCode).toBe("1210");
        }
    );

    itWhen(isIntegrado)(
        "integrado totals are answered by the POS",
        async () => {
            const pos = await open(SHORT_TIMEOUT_MS);

            const response = await pos.getTotals();

            log("totales", response);
            expect(response.functionCode).toBe("0710");
            expect(response.success).toBe(true);
        }
    );

    itWhen(isIntegrado)("integrado details match the totals", async () => {
        const pos = await open(HOST_TIMEOUT_MS);

        const details = await pos.salesDetail(false);
        details.forEach((detail) => log("venta del detalle", detail));
        const totals = await pos.getTotals();

        log("detalle recibido", {
            ventas: details.length,
            totales: totals.txCount
        });
        expect(totals.txCount).toBe(details.length);
    });

    itFailingWhen(isIntegrado)(
        "integrado multicode details match the details",
        async () => {
            const pos = await open(HOST_TIMEOUT_MS);

            const details = await pos.salesDetail(false);
            const multicodeDetails = await pos.multicodeSalesDetail(false);

            expect(multicodeDetails).toHaveLength(details.length);
        }
    );

    itWhen(isIntegrado && isSet("TBK_POS_DETAILS_PRINT"))(
        "integrado details are printed by the POS",
        async () => {
            const pos = await open(HOST_TIMEOUT_MS);

            await expect(pos.salesDetail(true)).resolves.toBe(true);
            await expect(pos.poll()).resolves.toBe(true);
        }
    );

    itFailingWhen(isIntegrado && isSet("TBK_POS_DETAILS_PRINT"))(
        "integrado multicode details are printed by the POS",
        async () => {
            const pos = await open(HOST_TIMEOUT_MS);

            await expect(pos.multicodeSalesDetail(true)).resolves.toBe(true);
            await expect(pos.poll()).resolves.toBe(true);
        }
    );

    itWhen(isIntegrado && isSet("TBK_POS_CLOSE_BATCH"))(
        "integrado close batch is answered by the POS",
        async () => {
            const pos = await open(SALE_TIMEOUT_MS);

            const response = await pos.closeDay();

            log("cierre de lote", response);
            expect(response.functionCode).toBe("0510");
            expect(response.success).toBe(true);
            const totals = await pos.getTotals();
            expect(totals.txCount).toBe(0);
            await expect(pos.salesDetail(false)).resolves.toEqual([]);
        }
    );
});
