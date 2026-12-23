import { afterEach, describe, expect, it } from "@jest/globals";
import Transbank from "../../src/index";
import { salesOf } from "../support/assertions";
import { callUntyped, toRecord } from "../support/untyped";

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
const isSet = (name: string) => env[name] !== undefined && env[name] !== "";
const multicodeSaleIsSet =
    isSet("TBK_POS_MULTI_CODE_SALE") && isSet("TBK_POS_MULTI_CODE_COMMERCE");

const runs = {
    autoservicio: isAutoservicio,
    autoservicioSale: isAutoservicio && isSet("TBK_POS_SALE"),
    autoservicioMulticodeSale: isAutoservicio && multicodeSaleIsSet,
    autoservicioCloseBatch: isAutoservicio && isSet("TBK_POS_CLOSE_BATCH"),
    integrado: isIntegrado,
    integradoNormalMode: isIntegrado && isSet("TBK_POS_SET_NORMAL_MODE"),
    integradoSale: isIntegrado && isSet("TBK_POS_SALE"),
    integradoMulticodeSale: isIntegrado && multicodeSaleIsSet,
    integradoRefund: isIntegrado && isSet("TBK_POS_REFUND"),
    integradoDetailsPrint: isIntegrado && isSet("TBK_POS_DETAILS_PRINT"),
    integradoCloseBatch: isIntegrado && isSet("TBK_POS_CLOSE_BATCH")
};
const sendVoucher = () => env.TBK_POS_VOUCHER !== "0";

const describeHardware = port ? describe : describe.skip;
const itWhen = (condition: boolean) => (condition ? it : it.skip);

const itFailingWhen = (condition: boolean) =>
    condition ? it.failing : it.skip;

const log = (label: string, value: unknown): void => {
    console.info(`${label}:\n${JSON.stringify(value, null, 2)}`);
};

const logIntermediate = (intermediate: Transbank.IntermediateResponse): void =>
    log("mensaje intermedio", intermediate);

const logDetail = (detail: Transbank.SaleDetail): void =>
    log("venta del detalle", detail);

const parseInteger = (name: string) => {
    const value = env[name] ?? "";

    if (!/^\d+$/.test(value)) {
        throw new Error(`${name} debe ser un entero positivo, no "${value}"`);
    }

    return Number.parseInt(value, 10);
};

type AnyPos = Transbank.POSIntegrado | Transbank.POSAutoservicio;

const opened: AnyPos[] = [];

const baudRate = () =>
    isSet("TBK_POS_BAUD_RATE") ? parseInteger("TBK_POS_BAUD_RATE") : undefined;

const connectPos = async <T extends AnyPos>(
    pos: T,
    timeoutMs: number
): Promise<T> => {
    opened.push(pos);
    pos.posTimeout = timeoutMs;
    await pos.connect(port ?? null, baudRate());

    return pos;
};

const openAutoservicio = (timeoutMs: number) =>
    connectPos(new Transbank.POSAutoservicio(), timeoutMs);

const openIntegrado = (timeoutMs: number) =>
    connectPos(new Transbank.POSIntegrado(), timeoutMs);

const open = (timeoutMs: number): Promise<AnyPos> =>
    isIntegrado ? openIntegrado(timeoutMs) : openAutoservicio(timeoutMs);

const closeOpened = async () => {
    for (const pos of opened.splice(0).reverse()) {
        if (pos.isConnected()) {
            await pos.disconnect();
        }
    }
};

afterEach(closeOpened);

describeHardware(`POS real (${model}) en ${port} - common commands`, () => {
    it("lists the serial ports", async () => {
        const ports = await new Transbank.POSIntegrado().listPorts();

        log("puertos", ports);
        expect(Array.isArray(ports)).toBe(true);
    });

    it("receives ACK for poll", async () => {
        const pos = await open(SHORT_TIMEOUT_MS);

        await expect(pos.poll()).resolves.toBe(true);
    });

    itWhen(runs.autoservicio)(
        "autoservicio receives ACK for initialization",
        async () => {
            const pos = await openAutoservicio(SHORT_TIMEOUT_MS);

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
});

describeHardware(`POS real (${model}) en ${port} - autoservicio`, () => {
    itWhen(runs.autoservicio)(
        "initialization response is reported by the POS",
        async () => {
            const pos = await openAutoservicio(SHORT_TIMEOUT_MS);

            const response = await pos.initializationResponse();

            log("resultado de la inicialización", response);
            expect(response.functionCode).toBe("1080");
            expect(response.transactionDate).not.toBeNull();
        }
    );

    itWhen(runs.autoservicioSale)(
        "autoservicio sale is answered by the POS",
        async () => {
            const pos = await openAutoservicio(SALE_TIMEOUT_MS);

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

    itWhen(runs.autoservicio)(
        "autoservicio last sale is answered by the POS",
        async () => {
            const pos = await openAutoservicio(SHORT_TIMEOUT_MS);

            const response = await pos.getLastSale(true);

            log("última venta", response);
            expect(response.functionCode).toBe("0260");
        }
    );

    itWhen(runs.autoservicioMulticodeSale)(
        "autoservicio multicode sale is answered by the POS",
        async () => {
            const pos = await openAutoservicio(SALE_TIMEOUT_MS);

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
        }
    );

    itWhen(runs.autoservicioCloseBatch)(
        "autoservicio close batch is answered by the POS",
        async () => {
            const pos = await openAutoservicio(HOST_TIMEOUT_MS);

            const response = await pos.closeDay(true);

            log("cierre de lote", response);
            expect(response.functionCode).toBe("0510");
        }
    );
});

describeHardware(`POS real (${model}) en ${port} - integrado sales`, () => {
    itWhen(runs.integradoNormalMode)(
        "integrado receives ACK for set normal mode",
        async () => {
            const pos = await openIntegrado(SHORT_TIMEOUT_MS);

            await expect(pos.changeToNormalMode()).resolves.toBe(true);
        }
    );

    itWhen(runs.integradoSale)(
        "integrado sale is answered by the POS",
        async () => {
            const pos = await openIntegrado(SALE_TIMEOUT_MS);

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

    itWhen(runs.integrado)(
        "integrado last sale is answered by the POS",
        async () => {
            const pos = await openIntegrado(SHORT_TIMEOUT_MS);

            const response = await pos.getLastSale();

            log("última venta", response);
            expect(response.functionCode).toBe("0260");
        }
    );

    itWhen(runs.integradoMulticodeSale)(
        "integrado multicode sale is answered by the POS",
        async () => {
            const pos = await openIntegrado(SALE_TIMEOUT_MS);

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
        }
    );

    itFailingWhen(runs.integrado)(
        "integrado multicode last sale is answered by the POS",
        async () => {
            const pos = await openIntegrado(SHORT_TIMEOUT_MS);

            const response = toRecord(
                await callUntyped(pos, "multicodeLastSale", sendVoucher())
            );

            log("última venta multicódigo", response);
            expect(response.functionCode).toBe("0281");
        }
    );
});

describeHardware(`POS real (${model}) en ${port} - integrado reports`, () => {
    itWhen(runs.integradoRefund)(
        "integrado refund is answered by the POS",
        async () => {
            const pos = await openIntegrado(SALE_TIMEOUT_MS);

            const response = await pos.refund(env.TBK_POS_REFUND ?? "");

            log("anulación", response);
            expect(response.functionCode).toBe("1210");
        }
    );

    itWhen(runs.integrado)(
        "integrado totals are answered by the POS",
        async () => {
            const pos = await openIntegrado(SHORT_TIMEOUT_MS);

            const response = await pos.getTotals();

            log("totales", response);
            expect(response.functionCode).toBe("0710");
            expect(response.success).toBe(true);
        }
    );

    itWhen(runs.integrado)("integrado details match the totals", async () => {
        const pos = await openIntegrado(HOST_TIMEOUT_MS);

        const details = salesOf(await pos.salesDetail(false));
        details.forEach(logDetail);
        const totals = await pos.getTotals();

        log("detalle recibido", {
            ventas: details.length,
            totales: totals.txCount
        });
        expect(totals.txCount).toBe(details.length);
    });

    itFailingWhen(runs.integrado)(
        "integrado multicode details match the details",
        async () => {
            const pos = await openIntegrado(HOST_TIMEOUT_MS);

            const details = salesOf(await pos.salesDetail(false));
            const multicodeDetails = await callUntyped(
                pos,
                "multicodeSalesDetail",
                false
            );

            expect(multicodeDetails).toHaveLength(details.length);
        }
    );

    itWhen(runs.integradoDetailsPrint)(
        "integrado details are printed by the POS",
        async () => {
            const pos = await openIntegrado(HOST_TIMEOUT_MS);

            await expect(pos.salesDetail(true)).resolves.toBe(true);
            await expect(pos.poll()).resolves.toBe(true);
        }
    );

    itFailingWhen(runs.integradoDetailsPrint)(
        "integrado multicode details are printed by the POS",
        async () => {
            const pos = await openIntegrado(HOST_TIMEOUT_MS);

            await expect(
                callUntyped(pos, "multicodeSalesDetail", true)
            ).resolves.toBe(true);
            await expect(pos.poll()).resolves.toBe(true);
        }
    );

    itWhen(runs.integradoCloseBatch)(
        "integrado close batch is answered by the POS",
        async () => {
            const pos = await openIntegrado(SALE_TIMEOUT_MS);

            const response = await pos.closeDay();

            log("cierre de lote", response);
            expect(response.functionCode).toBe("0510");
            expect(response.success).toBe(true);
            const totals = await pos.getTotals();
            expect(totals.txCount).toBe(0);
            await expect(pos.salesDetail(false)).resolves.toStrictEqual([]);
        }
    );
});
