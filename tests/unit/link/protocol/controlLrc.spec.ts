import { describe, expect, it } from "@jest/globals";
import { Protocol } from "../../../../src/link/protocol/index.js";
import type {
    Output,
    ResponseLrc
} from "../../../../src/link/protocol/index.js";
import {
    ACK,
    ETX,
    NACK,
    STX,
    buildIntegradoResponseFrame,
    buildResponseFrame
} from "../../../support/frames.js";

const BASE = "0210|00|";
const NEXT = "0810|00";
const CONTROL_BYTES = [STX, ETX, ACK, NACK];

type Build = (payload: string) => Buffer;

const models: [string, ResponseLrc, Build][] = [
    ["Autoservicio", "includesStx", buildResponseFrame],
    ["Integrado", "excludesStx", buildIntegradoResponseFrame]
];

const payloadWithLrc = (build: Build, lrc: number): string => {
    const lastLrc = build(`${BASE}@`).at(-1) ?? 0;
    const padding = String.fromCodePoint(0x40 ^ lastLrc ^ lrc ^ 0x20);

    return `${BASE}${padding} `;
};

const cases = models.flatMap(([name, responseLrc, build]) =>
    CONTROL_BYTES.map((lrc) => ({
        name,
        responseLrc,
        build,
        lrc,
        payload: payloadWithLrc(build, lrc)
    }))
);

const describeOutput = (output: Output): string[] => {
    if (output.type === "transmit") {
        return [`${output.purpose} ${output.bytes[0]}`];
    }

    return output.type === "event" && "payload" in output.event
        ? [
              `${output.event.type} ${Buffer.from(output.event.payload).toString()}`
          ]
        : [];
};

const startSale = (responseLrc: ResponseLrc) => {
    const protocol = new Protocol({ ackRetries: 3, responseLrc });
    protocol.send(Buffer.from("0200|1"), { retransmitOnAckTimeout: false });
    Array.from(protocol.receive(Uint8Array.of(ACK)));

    return (bytes: Uint8Array): string[] =>
        Array.from(protocol.receive(bytes)).flatMap(describeOutput);
};

describe.each(cases)(
    "protocol $name frame with LRC $lrc",
    ({ responseLrc, build, lrc, payload }) => {
        const frame = build(payload);
        const both = Buffer.concat([frame, build(NEXT)]);
        const received = [
            `answer ${ACK}`,
            `frame ${payload}`,
            `answer ${ACK}`,
            `frame ${NEXT}`
        ];

        it("uses a payload with that LRC", () => {
            expect(frame.at(-1)).toBe(lrc);
        });

        it("receives it and the next frame with any cut", () => {
            const results = Array.from(both, (_byte, cut) => {
                const receive = startSale(responseLrc);

                return [
                    ...receive(both.subarray(0, cut)),
                    ...receive(both.subarray(cut))
                ];
            });

            expect(results).toStrictEqual(results.map(() => received));
        });

        it("receives it byte by byte", () => {
            const receive = startSale(responseLrc);

            const outputs = Array.from(both).flatMap((byte) =>
                receive(Uint8Array.of(byte))
            );

            expect(outputs).toStrictEqual(received);
        });

        it("receives the resend of a corrupt frame", () => {
            const receive = startSale(responseLrc);
            const corrupt = Buffer.from(frame);
            corrupt[2] = 0x39;

            const rejected = receive(corrupt);
            const accepted = receive(frame);

            expect(rejected).toStrictEqual([`answer ${NACK}`]);
            expect(accepted).toStrictEqual([
                `answer ${ACK}`,
                `frame ${payload}`
            ]);
        });

        it("receives the next frame when its ETX is lost", () => {
            const receive = startSale(responseLrc);
            const withoutEtx = Buffer.concat([
                frame.subarray(0, -2),
                frame.subarray(-1)
            ]);
            receive(withoutEtx);

            const outputs = receive(build(NEXT));

            expect(outputs.slice(-2)).toStrictEqual([
                `answer ${ACK}`,
                `frame ${NEXT}`
            ]);
        });
    }
);
