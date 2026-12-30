import responseMessages from "./messages.js";

const APPROVED = 0;

export type ResponseCode = {
    value: number;
    message: string | null;
    isSuccess: boolean;
};

export const responseCodeOf = (
    value: number,
    successValue = APPROVED
): ResponseCode => ({
    value,
    message: responseMessages[value] ?? null,
    isSuccess: value === successValue
});
