export type Clock = {
    schedule: (callback: () => void, delayMs: number) => () => void;
};

export const systemClock: Clock = {
    schedule: (callback, delayMs) => {
        const timer = setTimeout(callback, delayMs);

        return () => {
            clearTimeout(timer);
        };
    }
};
