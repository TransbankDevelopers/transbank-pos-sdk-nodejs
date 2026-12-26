import { describe, expect, it } from "@jest/globals";
import { Protocol } from "../../../../src/link/protocol";
import type { Output } from "../../../../src/link/protocol";
import { ACK, buildResponseFrame } from "../../../support/frames";

const SALE = Buffer.from("0200|1000|1|0|0");
const RESPONSE = buildResponseFrame("0210|00");
const INTERMEDIATE = buildResponseFrame("0900|80");
const NOT_REPEATABLE = { retransmitOnAckTimeout: false };

const summaryOf = (output: Output): string => {
    switch (output.type) {
        case "transmit":
            return output.purpose === "command"
                ? "command"
                : `answer ${output.bytes[0]}`;
        case "event":
            return "payload" in output.event
                ? `${output.event.type} ${Buffer.from(output.event.payload).toString()}`
                : output.event.type;
        case "ignored":
        case "armAckTimer":
        case "armFrameTimer":
            return output.type;
    }
};

const startSale = () => {
    const protocol = new Protocol({
        ackRetries: 3,
        responseLrc: "includesStx"
    });
    protocol.send(SALE, NOT_REPEATABLE);

    const receive = (...parts: Uint8Array[]): string[] =>
        Array.from(protocol.receive(Buffer.concat(parts)), summaryOf);

    return { protocol, receive };
};

describe("protocol frame after a truncated one", () => {
    const cuts = Array.from(
        { length: INTERMEDIATE.length - 1 },
        (_value, index) => index + 1
    );

    it.each(cuts)(
        "receives the response after %i bytes of an intermediate",
        (length) => {
            const { receive } = startSale();
            receive(Uint8Array.of(ACK));
            receive(INTERMEDIATE.subarray(0, length));

            const outputs = receive(RESPONSE);

            expect(outputs.slice(-2)).toStrictEqual([
                `answer ${ACK}`,
                "frame 0210|00"
            ]);
        }
    );

    it("receives a frame whose LRC is the STX byte", () => {
        const { receive } = startSale();
        const frame = buildResponseFrame("0210|00|00");

        const outputs = receive(frame, RESPONSE);

        expect(frame.at(-1)).toBe(0x02);
        expect(outputs).toStrictEqual([
            `answer ${ACK}`,
            "frame 0210|00|00",
            `answer ${ACK}`,
            "frame 0210|00"
        ]);
    });
});
