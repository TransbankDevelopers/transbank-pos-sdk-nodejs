import type { LinkLogger } from "./link/index.js";

const safely =
    (log: (message: string) => void) =>
    (message: string): void => {
        try {
            log(message);
        } catch {
            return;
        }
    };

export const isolateLogger = (logger: LinkLogger): LinkLogger => ({
    debug: safely((message) => {
        logger.debug(message);
    }),
    trace: safely((message) => {
        logger.trace(message);
    })
});
