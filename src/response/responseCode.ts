import responseMessages from "./messages";

const APPROVED = 0;
const INITIALIZATION_APPROVED = 90;

export type ResponseCode = {
    value: number;
    message: string | null;
    isSuccess: boolean;
};

export const responseCodeOf = (value: number): ResponseCode => ({
    value,
    message: responseMessages[value] ?? null,
    isSuccess: value === APPROVED || value === INITIALIZATION_APPROVED
});
