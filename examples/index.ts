import { input, rawlist, select } from "@inquirer/prompts";
import { PosAutoservicio, PosIntegrado, listPorts } from "transbank-pos-sdk";
import type {
    DetailsOptions,
    MultiCodeSaleRequest,
    PosOptions,
    SaleRequest,
    VoucherOptions
} from "transbank-pos-sdk";

type AnyPos = PosAutoservicio | PosIntegrado;

type Operation<P> = {
    name: string;
    run: (pos: P) => Promise<unknown>;
};

const CLOSE_PORT = "closePort";
const EXIT = "exit";

const askYesNo = (message: string): Promise<boolean> =>
    select({
        message,
        choices: [
            { name: "Si", value: true },
            { name: "No", value: false }
        ]
    });

const askVoucher = async (): Promise<VoucherOptions> => ({
    sendVoucher: await askYesNo("¿Desea incluir el voucher en la respuesta?")
});

const askSale = async (): Promise<SaleRequest> => {
    const amount = await input({
        message: "Ingrese el monto de la venta:",
        default: "1000"
    });

    const ticket = await input({
        message: "Ingrese el ticket de la venta:",
        default: "ABC123"
    });

    const sendStatus = await askYesNo("¿Desea recibir mensajes intermedios?");

    return {
        amount: Number(amount),
        ticket,
        sendStatus,
        ...(await askVoucher())
    };
};

const askMultiCodeSale = async (): Promise<MultiCodeSaleRequest> => {
    const commerceProviderCode = await input({
        message: "Ingrese el código del comercio prestador:",
        default: "597029414308"
    });

    return { ...(await askSale()), commerceProviderCode };
};

const askDetails = async (): Promise<DetailsOptions> => ({
    printOnPos: await askYesNo("¿Desea imprimir el detalle en el POS?")
});

const askOperationNumber = async (): Promise<number> =>
    Number(await input({ message: "Ingrese el número de operación:" }));

const COMMON_OPERATIONS: Operation<AnyPos>[] = [
    { name: "Poll", run: (pos) => pos.poll() },
    { name: "Carga de llaves", run: (pos) => pos.loadKeys() },
    {
        name: "Realizar una venta",
        run: async (pos) => pos.sale(await askSale())
    },
    {
        name: "Realizar una venta multicódigo",
        run: async (pos) => pos.multiCodeSale(await askMultiCodeSale())
    }
];

const INTEGRADO_OPERATIONS: Operation<PosIntegrado>[] = [
    { name: "Obtener la última venta", run: (pos) => pos.lastSale() },
    {
        name: "Obtener la última venta multicódigo",
        run: async (pos) => pos.multiCodeLastSale(await askVoucher())
    },
    {
        name: "Anular una venta",
        run: async (pos) => pos.refund(await askOperationNumber())
    },
    { name: "Obtener totales", run: (pos) => pos.totals() },
    {
        name: "Ver el detalle de ventas",
        run: async (pos) => pos.details(await askDetails())
    },
    {
        name: "Ver el detalle de ventas multicódigo",
        run: async (pos) => pos.multiCodeDetails(await askDetails())
    },
    { name: "Cerrar el lote", run: (pos) => pos.closeBatch() },
    { name: "Cambiar a modo normal", run: (pos) => pos.setNormalMode() }
];

const AUTOSERVICIO_OPERATIONS: Operation<PosAutoservicio>[] = [
    {
        name: "Obtener la última venta",
        run: async (pos) => pos.lastSale(await askVoucher())
    },
    { name: "Anular la última venta", run: (pos) => pos.refund() },
    {
        name: "Cerrar el lote",
        run: async (pos) => pos.closeBatch(await askVoucher())
    },
    { name: "Inicializar el POS", run: (pos) => pos.initialization() },
    {
        name: "Respuesta de inicialización",
        run: (pos) => pos.initializationResponse()
    }
];

const autoconnect = async (pos: AnyPos): Promise<void> => {
    const port = await pos.autoconnect();

    if (port === null) {
        console.log("No se encontró ningún POS conectado");
    }
};

const connectToPort = async (pos: AnyPos): Promise<void> => {
    const ports = await listPorts();

    if (ports.length === 0) {
        console.log("No hay puertos disponibles");

        return;
    }

    const port = await rawlist({
        message: "Seleccione un puerto:",
        choices: ports.map(({ path }) => ({ name: path, value: path }))
    });

    await pos.connect(port);
};

const askConnection = () =>
    rawlist({
        message: "Seleccione una opción:",
        choices: [
            { name: "Auto conectar POS", value: "autoconnect" },
            { name: "Seleccionar puerto manualmente", value: "manual" },
            { name: "Salir", value: EXIT }
        ]
    });

const askOperation = <P>(operations: Operation<P>[]): Promise<string> =>
    rawlist({
        message: "Seleccione una opción:",
        choices: [
            ...operations.map(({ name }) => ({ name, value: name })),
            { name: "Cerrar puerto", value: CLOSE_PORT },
            { name: "Salir", value: EXIT }
        ]
    });

const attempt = async (operation: () => Promise<unknown>): Promise<void> => {
    try {
        const result = await operation();

        if (result !== undefined) {
            console.log(result);
        }
    } catch (error) {
        if (!(error instanceof Error) || error.name === "ExitPromptError") {
            throw error;
        }

        console.log(`${error.name}: ${error.message}`);
    }
};

const operate = async <P extends AnyPos>(
    pos: P,
    operations: Operation<P>[]
): Promise<string> => {
    while (pos.connectedPort !== null) {
        const option = await askOperation(operations);

        if (option === EXIT) {
            return EXIT;
        }

        const operation = operations.find(({ name }) => name === option);
        await attempt(() => operation?.run(pos) ?? pos.disconnect());
    }

    return CLOSE_PORT;
};

const showEvents = (pos: AnyPos): void => {
    pos.on("connected", (port) => {
        console.log(`Conectado a ${port}`);
    });

    pos.on("disconnected", () => {
        console.log("Puerto desconectado");
    });

    pos.on("intermediate", ({ responseCode }) => {
        console.log(`Mensaje del POS: ${responseCode.message ?? ""}`);
    });
};

const run = async <P extends AnyPos>(
    pos: P,
    operations: Operation<P>[]
): Promise<void> => {
    showEvents(pos);
    let option = await askConnection();

    while (option !== EXIT) {
        const connect = option === "manual" ? connectToPort : autoconnect;
        await attempt(() => connect(pos));
        const result = await operate(pos, operations);
        option = result === EXIT ? EXIT : await askConnection();
    }
};

const runUntilExit = async <P extends AnyPos>(
    pos: P,
    operations: Operation<P>[]
): Promise<void> => {
    try {
        await run(pos, operations);
    } finally {
        await pos.disconnect();
    }
};

const OPTIONS: PosOptions = {
    logger: { debug: console.log, trace: () => undefined }
};

const main = async (): Promise<void> => {
    const model = await select({
        message: "Seleccione el tipo de POS a utilizar:",
        choices: [
            { name: "POS Integrado", value: "integrado" },
            { name: "POS Autoservicio", value: "autoservicio" }
        ]
    });

    if (model === "integrado") {
        await runUntilExit(new PosIntegrado(OPTIONS), [
            ...COMMON_OPERATIONS,
            ...INTEGRADO_OPERATIONS
        ]);
    } else {
        await runUntilExit(new PosAutoservicio(OPTIONS), [
            ...COMMON_OPERATIONS,
            ...AUTOSERVICIO_OPERATIONS
        ]);
    }
};

main().catch((error: unknown) => {
    console.error(error);
    process.exitCode = 1;
});
