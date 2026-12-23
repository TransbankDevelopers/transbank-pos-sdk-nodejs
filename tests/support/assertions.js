const VOUCHER_LINE_WIDTH = 40;

const collectInto = (items) => (item) => items.push(item);

const toResponseCode = (message) => message.responseCode;

const hasVoucherWidth = (line) => line.length === VOUCHER_LINE_WIDTH;

const CREDIT_INSTALLMENTS_VOUCHER_LINES = [
    "PAGO EN CUOTAS",
    "TARJETA DE CREDITO",
    "NUMERO DE CUOTAS",
    "TIPO DE CUOTAS",
    "CUOTAS SIN INTERES"
];

const DEBIT_VOUCHER_LINES = [
    "COMPROBANTE DE VENTA",
    "TARJETA DE DEBITO",
    "TOTAL:",
    "CODIGO DE AUTORIZACION:",
    "GRACIAS POR SU COMPRA"
];

const expectVoucherText = (response, lines) => {
    const text = response.printingField.join("");

    for (const expected of lines) {
        expect(text).toContain(expected);
    }
};

const expectDebitVoucher = (response) => {
    expectVoucherText(response, DEBIT_VOUCHER_LINES);
};

const expectCreditInstallmentsVoucher = (response) => {
    expectVoucherText(response, CREDIT_INSTALLMENTS_VOUCHER_LINES);
    expect(response.installmentsType).toBe(3);
    expect(response.installmentsNumber).toBe(3);
    expect(response.installmentsAmount).toBe(3334);
    expect(response.installmentsTypeDescription).toBe("CUOTAS SIN INTERES");
};

const approvedLoadKeys = (rawResponse, terminalId) => ({
    functionCode: "0810",
    responseCode: 0,
    commerceCode: 597029414300,
    terminalId,
    responseMessage: "Aprobado",
    success: true,
    rawResponse
});

module.exports = {
    collectInto,
    hasVoucherWidth,
    toResponseCode,
    approvedLoadKeys,
    expectDebitVoucher,
    expectCreditInstallmentsVoucher
};
