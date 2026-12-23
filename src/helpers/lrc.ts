import { encodeCommand } from "../link/protocol/frame";

export const buildCommandFrame = (payload: string): Buffer =>
    Buffer.from(encodeCommand(Buffer.from(payload, "latin1")));
