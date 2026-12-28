export const assertAckRetries = (ackRetries: number): void => {
    if (!Number.isInteger(ackRetries) || ackRetries < 0) {
        throw new RangeError("ackRetries must be a non-negative integer.");
    }
};
