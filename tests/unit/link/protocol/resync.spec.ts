import { describe, expect, it } from "@jest/globals";
import { Protocol } from "../../../../src/link/protocol/index.js";
import type { Output } from "../../../../src/link/protocol/index.js";
import { ACK, NACK, buildResponseFrame } from "../../../support/frames.js";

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

describe("protocol several control bytes in one read", () => {
    it("does not repeat a sale when an ACK follows the NACK", () => {
        const { receive } = startSale();

        const outputs = receive(Uint8Array.of(NACK, ACK));

        expect(outputs).toStrictEqual(["ack"]);
    });

    it("repeats a sale once for several NACK", () => {
        const { receive } = startSale();

        const outputs = receive(Uint8Array.of(NACK, NACK, NACK, NACK));

        expect(outputs).toStrictEqual(["command", "armAckTimer"]);
    });

    it("repeats a sale for each read with a NACK until the retries end", () => {
        const { receive } = startSale();
        const nack = Uint8Array.of(NACK);
        const repeated = ["command", "armAckTimer"];

        expect(receive(nack)).toStrictEqual(repeated);
        expect(receive(nack)).toStrictEqual(repeated);
        expect(receive(nack)).toStrictEqual(repeated);
        expect(receive(nack)).toStrictEqual(["unacknowledged"]);
    });
});
