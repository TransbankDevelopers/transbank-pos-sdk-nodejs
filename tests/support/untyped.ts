export const callUntyped = (
    target: object,
    method: string,
    ...args: unknown[]
): unknown => {
    const member: unknown = Reflect.get(target, method);

    if (typeof member !== "function") {
        throw new TypeError(`${method} is not a function`);
    }

    const result: unknown = Reflect.apply(member, target, args);

    return result;
};

export const toRecord = (value: unknown): Record<string, unknown> => {
    if (typeof value !== "object" || value === null) {
        throw new TypeError("The response is not an object");
    }

    return Object.fromEntries(Object.entries(value));
};

export const toRecords = (value: unknown): Record<string, unknown>[] => {
    if (!Array.isArray(value)) {
        throw new TypeError("The response is not a list");
    }

    return value.map(toRecord);
};
