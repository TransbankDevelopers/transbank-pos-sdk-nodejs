export const MAX_TIMEOUT_MS = 2 ** 31 - 1;

export const assertTimeout = (name: string, timeoutMs: number): void => {
    if (!(timeoutMs >= 1 && timeoutMs <= MAX_TIMEOUT_MS)) {
        throw new RangeError(
            `The ${name} timeout must be between 1 and ${MAX_TIMEOUT_MS} ms.`
        );
    }
};
