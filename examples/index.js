const { rawlist, input, select } = require("@inquirer/prompts");
const { PosAutoservicio, PosIntegrado, listPorts } = require("../dist/index");

const CLOSE_PORT = "closePort";
const EXIT = "exit";

const askYesNo = (message) =>
    select({
        message,
        choices: [
            { name: "Si", value: true },
            { name: "No", value: false }
        ]
    });

const askVoucher = async () => ({
    sendVoucher: await askYesNo("¿Desea incluir el voucher en la respuesta?")
});

const askSale = async () => {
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

const askMultiCodeSale = async () => {
    const commerceProviderCode = await input({
        message: "Ingrese el código del comercio prestador:",
        default: "597029414308"
    });

    return { ...(await askSale()), commerceProviderCode };
};

const askDetails = async () => ({
    printOnPos: await askYesNo("¿Desea imprimir el detalle en el POS?")
});

const askOperationNumber = async () =>
    Number(await input({ message: "Ingrese el número de operación:" }));

const COMMON_OPERATIONS = [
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

const INTEGRADO_OPERATIONS = [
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

const AUTOSERVICIO_OPERATIONS = [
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

const MODELS = {
    integrado: {
        create: (options) => new PosIntegrado(options),
        operations: [...COMMON_OPERATIONS, ...INTEGRADO_OPERATIONS]
    },
    autoservicio: {
        create: (options) => new PosAutoservicio(options),
        operations: [...COMMON_OPERATIONS, ...AUTOSERVICIO_OPERATIONS]
    }
};

const askModel = async () => {
    const model = await select({
        message: "Seleccione el tipo de POS a utilizar:",
        choices: [
            { name: "POS Integrado", value: "integrado" },
            { name: "POS Autoservicio", value: "autoservicio" }
        ]
    });

    return MODELS[model];
};

const autoconnect = async (pos) => {
    const port = await pos.autoconnect();

    if (port === null) {
        console.log("No se encontró ningún POS conectado");
    }
};

const connectToPort = async (pos) => {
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

const CONNECTIONS = {
    autoconnect,
    manual: connectToPort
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

const askOperation = (operations) =>
    rawlist({
        message: "Seleccione una opción:",
        choices: [
            ...operations.map(({ name, run }) => ({ name, value: run })),
            { name: "Cerrar puerto", value: CLOSE_PORT },
            { name: "Salir", value: EXIT }
        ]
    });

const attempt = async (operation) => {
    try {
        const result = await operation();

        if (result !== undefined) {
            console.log(result);
        }
    } catch (error) {
        if (error.name === "ExitPromptError") {
            throw error;
        }

        console.log(`${error.name}: ${error.message}`);
    }
};

const operate = async (pos, operations) => {
    while (pos.connectedPort !== null) {
        const option = await askOperation(operations);

        if (option === EXIT) {
            return EXIT;
        }

        await attempt(() =>
            option === CLOSE_PORT ? pos.disconnect() : option(pos)
        );
    }

    return CLOSE_PORT;
};

const createPos = (create) => {
    const pos = create({
        logger: { debug: console.log, trace: () => undefined }
    });

    pos.on("connected", (port) => {
        console.log(`Conectado a ${port}`);
    });

    pos.on("disconnected", () => {
        console.log("Puerto desconectado");
    });

    pos.on("intermediate", ({ responseCode }) => {
        console.log(`Mensaje del POS: ${responseCode.message}`);
    });

    return pos;
};

const run = async (pos, operations) => {
    let option = await askConnection();

    while (option !== EXIT) {
        const connect = CONNECTIONS[option];
        await attempt(() => connect(pos));
        const result = await operate(pos, operations);
        option = result === EXIT ? EXIT : await askConnection();
    }
};

const main = async () => {
    const { create, operations } = await askModel();
    const pos = createPos(create);

    try {
        await run(pos, operations);
    } finally {
        await pos.disconnect();
    }
};

main().catch((error) => {
    console.error(error);
    process.exitCode = 1;
});
