import Transbank from "transbank-pos-sdk";

type Expect<T extends true> = T;

type RequiresArgument<F extends (...args: never[]) => unknown> =
    [] extends Parameters<F> ? false : true;

const integrado: Transbank.POSIntegrado = new Transbank.POSIntegrado();
const autoservicio: Transbank.POSAutoservicio = new Transbank.POSAutoservicio();

const printPort = (port: Transbank.PortInfo): string => port.path;

const readKeys = async (): Promise<Transbank.LoadKeysResponse> =>
    integrado.loadKeys();

const messages: (string | null)[] = [];

const onIntermediate: Transbank.IntermediateCallback = (
    response: Transbank.IntermediateResponse
) => {
    messages.push(response.responseMessage);
};

const detailTotal = (details: Transbank.SaleDetail[]): number =>
    details.reduce((total, detail) => total + (detail.amount ?? 0), 0);

const lastSaleText = (): Promise<string> => integrado.send("0250|");

const silentLogger: Transbank.DebugLogger = { log: () => undefined };
integrado.logger = silentLogger;

export type RefundNeedsOperationId = Expect<
    RequiresArgument<Transbank.POSIntegrado["refund"]>
>;

export {
    autoservicio,
    printPort,
    readKeys,
    onIntermediate,
    detailTotal,
    lastSaleText
};
