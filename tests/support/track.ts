export type TrackedState<T> = {
    settled: boolean;
    value: T | undefined;
    error: unknown;
};

export type Tracked<T> = Promise<T> & { state: TrackedState<T> };

export const track = <T>(promise: Promise<T>): Tracked<T> => {
    const state: TrackedState<T> = {
        settled: false,
        value: undefined,
        error: undefined
    };

    const tracked = promise.then(
        (value) => {
            state.settled = true;
            state.value = value;

            return value;
        },
        (error: unknown) => {
            state.settled = true;
            state.error = error;
            throw error;
        }
    );

    tracked.catch(() => undefined);

    return Object.assign(tracked, { state });
};
