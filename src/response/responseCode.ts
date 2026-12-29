import responseMessages from "./messages";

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
