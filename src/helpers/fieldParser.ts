const INTEGER_PATTERN = /^-?\d+$/;

export type RawField = string | null | undefined;

export const normalizeEmptyField = (
    value: RawField,
    trim = true
): string | null => {
    if (value === undefined || value === null || value === "") {
        return null;
    }

    if (trim) {
        const trimmedValue = value.trim();

        if (trimmedValue === "") {
            return null;
        }

        return trimmedValue;
    }

    return value;
};

export const parseNumber = (value: RawField): number | null => {
    const parsedValue = normalizeEmptyField(value);

    if (parsedValue === null) {
        return null;
    }

    const normalizedValue = parsedValue.trim();

    if (!INTEGER_PATTERN.test(normalizedValue)) {
        return null;
    }

    return Number.parseInt(normalizedValue, 10);
};

export const hasCommerceCode = (
    code: number | string | null
): code is number | string =>
    code !== null && code !== "" && code !== 0 && !Number.isNaN(code);

export const isMissing = (value: unknown): boolean => value === undefined;
