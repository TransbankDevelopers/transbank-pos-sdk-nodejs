export class TransportWriteError extends Error {
    constructor(cause: Error) {
        super(cause.message, { cause });
    }
}

export type TransportHandlers = {
    onData: (bytes: Uint8Array) => void;
    onClose: (error: Error | null) => void;
};

export type Transport = {
    open: (handlers: TransportHandlers) => Promise<void>;
    write: (bytes: Uint8Array) => Promise<void>;
    close: () => Promise<void>;
};
