import { afterEach, describe, expect, it } from "@jest/globals";
import { setTimeout as pause } from "node:timers/promises";
import { PosAutoservicio, PosIntegrado, listPorts } from "../../src/index.js";
import type { PosOptions } from "../../src/index.js";

const SHORT_TIMEOUT_MS = 10_000;
const HOST_TIMEOUT_MS = 60_000;
const SALE_TIMEOUT_MS = 150_000;
const RESTART_TIMEOUT_MS = 120_000;
const RECONNECTION_PAUSE_MS = 2000;
const MODELS = ["autoservicio", "integrado"];

type AnyPos = PosAutoservicio | PosIntegrado;

const env = process.env;
const port = env.TBK_POS_PORT ?? "";
const model = (env.TBK_POS_MODEL ?? "").toLowerCase();

if (port !== "" && !MODELS.includes(model)) {
    throw new Error(
        `TBK_POS_MODEL debe ser autoservicio o integrado, no "${env.TBK_POS_MODEL ?? ""}"`
    );
}

const isAutoservicio = model === "autoservicio";
const isIntegrado = model === "integrado";
const isSet = (name: string) => env[name] !== undefined && env[name] !== "";
const isMultiCodeSaleSet =
    isSet("TBK_POS_MULTI_CODE_SALE") && isSet("TBK_POS_MULTI_CODE_COMMERCE");

const runs = {
    autoservicio: isAutoservicio,
    autoservicioInitialization:
        isAutoservicio && isSet("TBK_POS_INITIALIZATION"),
    autoservicioSale: isAutoservicio && isSet("TBK_POS_SALE"),
    autoservicioMultiCodeSale: isAutoservicio && isMultiCodeSaleSet,
    autoservicioRefund: isAutoservicio && isSet("TBK_POS_REFUND"),
    autoservicioCloseBatch: isAutoservicio && isSet("TBK_POS_CLOSE_BATCH"),
    integrado: isIntegrado,
    integradoNormalMode: isIntegrado && isSet("TBK_POS_SET_NORMAL_MODE"),
    integradoSale: isIntegrado && isSet("TBK_POS_SALE"),
    integradoMultiCodeSale: isIntegrado && isMultiCodeSaleSet,
    integradoRefund: isIntegrado && isSet("TBK_POS_REFUND"),
    integradoDetailsPrint: isIntegrado && isSet("TBK_POS_DETAILS_PRINT"),
    integradoCloseBatch: isIntegrado && isSet("TBK_POS_CLOSE_BATCH")
};

const describeHardware = port === "" ? describe.skip : describe;
const itWhen = (condition: boolean) => (condition ? it : it.skip);

const log = (label: string, value: unknown): void => {
    console.info(`${label}:\n${JSON.stringify(value, null, 2)}`);
};

const parseInteger = (name: string) => {
    const value = env[name] ?? "";

    if (!/^\d+$/.test(value)) {
        throw new Error(`${name} debe ser un entero positivo, no "${value}"`);
    }

    return Number.parseInt(value, 10);
};

const optionsOf = (timeoutMs: number): PosOptions => ({
    timeoutMs,
    baudRate: isSet("TBK_POS_BAUD_RATE")
        ? parseInteger("TBK_POS_BAUD_RATE")
        : undefined
});

const ticketOr = (ticket: string): string =>
    isSet("TBK_POS_TICKET") ? (env.TBK_POS_TICKET ?? ticket) : ticket;

const saleRequest = (amountVariable: string, ticket: string) => ({
    amount: parseInteger(amountVariable),
    ticket: ticketOr(ticket),
    sendVoucher: env.TBK_POS_VOUCHER !== "0",
    sendStatus: true
});

const multiCodeSaleRequest = (ticket: string) => ({
    ...saleRequest("TBK_POS_MULTI_CODE_SALE", ticket),
    commerceProviderCode: env.TBK_POS_MULTI_CODE_COMMERCE
});

const opened: AnyPos[] = [];

const connect = async <T extends AnyPos>(pos: T): Promise<T> => {
    opened.push(pos);

    pos.on("intermediate", (message) => {
        log("mensaje intermedio", message);
    });

    await pos.connect(port);

    return pos;
};

const openAutoservicio = (timeoutMs: number) =>
    connect(new PosAutoservicio(optionsOf(timeoutMs)));

const openIntegrado = (timeoutMs: number) =>
    connect(new PosIntegrado(optionsOf(timeoutMs)));

const open = (timeoutMs: number): Promise<AnyPos> =>
    isIntegrado ? openIntegrado(timeoutMs) : openAutoservicio(timeoutMs);

const readInitialization = async (pos: PosAutoservicio) => {
    try {
        await pos.connect(port);

        return await pos.initializationResponse();
    } catch (error) {
        log("sin resultado de inicialización", String(error));

        return null;
    }
};

const waitForInitialization = async (
    pos: PosAutoservicio,
    previousDate: string | undefined
) => {
    const limit = Date.now() + RESTART_TIMEOUT_MS;

    while (Date.now() < limit) {
        await pause(RECONNECTION_PAUSE_MS);
        const response = await readInitialization(pos);
        const date = response?.realDate?.raw;

        if (date !== undefined && date !== previousDate) {
            return response;
        }
    }

    throw new Error("El POS no informó una inicialización nueva");
};

afterEach(async () => {
    for (const pos of opened.splice(0).reverse()) {
        await pos.disconnect();
    }
});

describeHardware(`POS real (${model}) en ${port} - common commands`, () => {
    it("lists the serial ports", async () => {
        const ports = await listPorts();

        log("puertos", ports);
        expect(ports.length).toBeGreaterThan(0);
    });

    it("receives ACK for poll", async () => {
        const pos = await open(SHORT_TIMEOUT_MS);

        await expect(pos.poll()).resolves.toBeUndefined();
    });

    it("load keys are approved by the POS", async () => {
        const pos = await open(HOST_TIMEOUT_MS);

        const response = await pos.loadKeys();

        log("carga de llaves", response);
        expect(response.responseCode.isSuccess).toBe(true);
        expect(response.commerceCode).not.toBeNull();
        expect(response.terminalId).not.toBeNull();
        await expect(pos.poll()).resolves.toBeUndefined();
    });

    it("port reopens right after disconnect", async () => {
        const first = await open(SHORT_TIMEOUT_MS);
        await first.disconnect();

        const second = await open(SHORT_TIMEOUT_MS);

        await expect(second.poll()).resolves.toBeUndefined();
    });
});

describeHardware(`POS real (${model}) en ${port} - autoservicio`, () => {
    itWhen(runs.autoservicioInitialization)("initializes the POS", async () => {
        const pos = await openAutoservicio(SHORT_TIMEOUT_MS);
        const previous = await readInitialization(pos);
        await pos.initialization();

        const response = await waitForInitialization(
            pos,
            previous?.realDate?.raw
        );

        log("resultado de la inicialización", response);
        expect(response?.responseCode.isSuccess).toBe(true);
    });

    itWhen(runs.autoservicioSale)("answers a sale", async () => {
        const pos = await openAutoservicio(SALE_TIMEOUT_MS);

        const response = await pos.sale(saleRequest("TBK_POS_SALE", "NODE01"));

        log("venta", response);
        expect(response.functionCode).toBe("0210");
    });

    itWhen(runs.autoservicio)("answers the last sale", async () => {
        const pos = await openAutoservicio(SHORT_TIMEOUT_MS);

        const response = await pos.lastSale({ sendVoucher: true });

        log("última venta", response);
        expect(response.functionCode).toBe("0260");
    });

    itWhen(runs.autoservicioMultiCodeSale)(
        "answers a multicode sale",
        async () => {
            const pos = await openAutoservicio(SALE_TIMEOUT_MS);

            const response = await pos.multiCodeSale(
                multiCodeSaleRequest("NODE02")
            );

            log("venta multicódigo", response);
            expect(response.functionCode).toBe("0271");
        }
    );

    itWhen(runs.autoservicioRefund)("answers a refund", async () => {
        const pos = await openAutoservicio(SALE_TIMEOUT_MS);

        const response = await pos.refund();

        log("anulación", response);
        expect(response.functionCode).toBe("1210");
    });

    itWhen(runs.autoservicioCloseBatch)("answers a close batch", async () => {
        const pos = await openAutoservicio(HOST_TIMEOUT_MS);

        const response = await pos.closeBatch({ sendVoucher: true });

        log("cierre de lote", response);
        expect(response.functionCode).toBe("0510");
    });
});

describeHardware(`POS real (${model}) en ${port} - integrado sales`, () => {
    itWhen(runs.integradoSale)("answers a sale", async () => {
        const pos = await openIntegrado(SALE_TIMEOUT_MS);

        const response = await pos.sale(saleRequest("TBK_POS_SALE", "NODE01"));

        log("venta", response);
        expect(response.functionCode).toBe("0210");
    });

    itWhen(runs.integrado)("answers the last sale", async () => {
        const pos = await openIntegrado(SHORT_TIMEOUT_MS);

        const response = await pos.lastSale();

        log("última venta", response);
        expect(response.functionCode).toBe("0260");
    });

    itWhen(runs.integradoMultiCodeSale)(
        "answers a multicode sale",
        async () => {
            const pos = await openIntegrado(SALE_TIMEOUT_MS);

            const response = await pos.multiCodeSale(
                multiCodeSaleRequest("NODE02")
            );

            log("venta multicódigo", response);
            expect(response.functionCode).toBe("0271");
        }
    );

    itWhen(runs.integrado)("answers the last multicode sale", async () => {
        const pos = await openIntegrado(SHORT_TIMEOUT_MS);

        const response = await pos.multiCodeLastSale({ sendVoucher: true });

        log("última venta multicódigo", response);
        expect(response.functionCode).toBe("0281");
    });
});

describeHardware(`POS real (${model}) en ${port} - integrado reports`, () => {
    itWhen(runs.integradoRefund)("answers a refund", async () => {
        const pos = await openIntegrado(SALE_TIMEOUT_MS);

        const response = await pos.refund(parseInteger("TBK_POS_REFUND"));

        log("anulación", response);
        expect(response.functionCode).toBe("1210");
    });

    itWhen(runs.integrado)("details match the totals", async () => {
        const pos = await openIntegrado(HOST_TIMEOUT_MS);

        const totals = await pos.totals();
        const details = await pos.details();
        const multiCodeDetails = await pos.multiCodeDetails();

        log("totales", totals);
        log("detalle", details);
        log("detalle multicódigo", multiCodeDetails);
        expect(totals.responseCode.isSuccess).toBe(true);
        expect(details).toHaveLength(totals.transactionCount ?? 0);
        expect(multiCodeDetails).toHaveLength(details.length);
    });

    itWhen(runs.integradoDetailsPrint)("prints the details", async () => {
        const pos = await openIntegrado(HOST_TIMEOUT_MS);

        await expect(pos.details({ printOnPos: true })).resolves.toHaveLength(
            0
        );
        await expect(pos.poll()).resolves.toBeUndefined();
    });

    itWhen(runs.integradoDetailsPrint)(
        "prints the multicode details",
        async () => {
            const pos = await openIntegrado(HOST_TIMEOUT_MS);

            await expect(
                pos.multiCodeDetails({ printOnPos: true })
            ).resolves.toHaveLength(0);
            await expect(pos.poll()).resolves.toBeUndefined();
        }
    );

    itWhen(runs.integradoCloseBatch)("closes the batch", async () => {
        const pos = await openIntegrado(SALE_TIMEOUT_MS);

        const response = await pos.closeBatch();

        log("cierre de lote", response);
        expect(response.responseCode.isSuccess).toBe(true);
        await expect(pos.totals()).resolves.toHaveProperty(
            "transactionCount",
            0
        );
        await expect(pos.details()).resolves.toHaveLength(0);
    });
});

describeHardware(`POS real (${model}) en ${port} - normal mode`, () => {
    itWhen(runs.integradoNormalMode)(
        "receives ACK for set normal mode",
        async () => {
            const pos = await openIntegrado(SHORT_TIMEOUT_MS);

            await expect(pos.setNormalMode()).resolves.toBeUndefined();
        }
    );
});
