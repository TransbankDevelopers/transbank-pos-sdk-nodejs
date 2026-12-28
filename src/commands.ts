type CommandInfo = {
    responseCode: string | null;
    isRepeatable: boolean;
};

const SALES_DETAIL_CODE = "0260";
const SALES_DETAIL_RESPONSE_CODE = "0261";

const commands = new Map<string, CommandInfo>([
    ["0070", { responseCode: null, isRepeatable: false }],
    ["0080", { responseCode: "1080", isRepeatable: true }],
    ["0100", { responseCode: null, isRepeatable: true }],
    ["0200", { responseCode: "0210", isRepeatable: false }],
    ["0250", { responseCode: "0260", isRepeatable: true }],
    [
        SALES_DETAIL_CODE,
        { responseCode: SALES_DETAIL_RESPONSE_CODE, isRepeatable: true }
    ],
    ["0270", { responseCode: "0271", isRepeatable: false }],
    ["0300", { responseCode: null, isRepeatable: false }],
    ["0500", { responseCode: "0510", isRepeatable: false }],
    ["0700", { responseCode: "0710", isRepeatable: true }],
    ["0800", { responseCode: "0810", isRepeatable: true }],
    ["1200", { responseCode: "1210", isRepeatable: false }]
]);

const unknownCommand: CommandInfo = { responseCode: null, isRepeatable: false };

const functionCodeOf = (payload: string): string =>
    (payload.split("|")[0] ?? "").trim();

const mayPrintOnPos = (payload: string): boolean =>
    functionCodeOf(payload) === SALES_DETAIL_CODE &&
    payload.split("|")[1] !== "1";

const commandInfoOf = (payload: string): CommandInfo =>
    commands.get(functionCodeOf(payload)) ?? unknownCommand;

export const isRepeatable = (payload: string): boolean =>
    commandInfoOf(payload).isRepeatable && !mayPrintOnPos(payload);

export const answers = (payload: string, response: string): boolean => {
    const { responseCode } = commandInfoOf(payload);

    return responseCode === null || responseCode === functionCodeOf(response);
};

export const isSalesDetail = (response: string): boolean =>
    functionCodeOf(response) === SALES_DETAIL_RESPONSE_CODE;
