import Transbank from "transbank-pos-sdk";

const pos: Transbank.PosAutoservicio = new Transbank.PosAutoservicio();

const sell = async (): Promise<number | null> => {
    const { installments } = await pos.sale({ amount: 1500, ticket: "1" });

    return installments?.count ?? null;
};

const sellMultiCode = async (): Promise<string | null> => {
    const { commerceProviderCode } = await pos.multiCodeSale({
        amount: 1500,
        ticket: "1",
        commerceProviderCode: "597029414303"
    });

    return commerceProviderCode;
};

const closeWithVoucher = async (): Promise<string[]> => {
    const { voucher } = await pos.closeBatch({ sendVoucher: true });

    return voucher?.lines ?? [];
};

const isInitialized = async (): Promise<boolean> => {
    await pos.initialization();
    const { responseCode } = await pos.initializationResponse();

    return responseCode.isSuccess;
};

export { sell, sellMultiCode, closeWithVoucher, isInitialized };
