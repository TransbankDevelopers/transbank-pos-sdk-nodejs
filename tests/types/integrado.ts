import Transbank from "transbank-pos-sdk";

const readTimeout = (): number | undefined => undefined;

const pos: Transbank.PosIntegrado = new Transbank.PosIntegrado({
    timeoutMs: readTimeout(),
    logger: { debug: () => undefined, trace: () => undefined }
});

const texts: string[] = [];

pos.on("connected", (port) => {
    texts.push(port);
});

pos.on("disconnected", (error) => {
    texts.push(error?.message ?? "");
});

pos.on("intermediate", ({ responseCode }) => {
    texts.push(responseCode.message ?? "");
});

const sell = async (): Promise<string | null> => {
    const { responseCode, voucher, realDate } = await pos.sale({
        amount: 1500,
        ticket: "ABC123",
        sendStatus: true
    });

    texts.push(...(voucher?.lines ?? []));

    return responseCode.isSuccess ? (realDate?.iso ?? null) : null;
};

const sellMultiCode = async (): Promise<number | null> => {
    const { change } = await pos.multiCodeSale({
        amount: 1500,
        ticket: "ABC123",
        commerceProviderCode: "597029414303"
    });

    return change;
};

const detailTotal = async (): Promise<number> => {
    const details = await pos.details();

    return details.reduce((total, { amount }) => total + (amount ?? 0), 0);
};

export { sell, sellMultiCode, detailTotal };
