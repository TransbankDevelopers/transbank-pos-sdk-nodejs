import { exchange } from "./exchange";
import type { ExchangePolicy, ReceivedFrame, Step } from "./exchange";
import type { Session } from "./link";

export type ResponseMessage = {
    text: string;
    raw: Buffer;
};

export type AckMessage = {
    payload: string;
    isRepeatable: boolean;
};

export type RequestMessage = AckMessage & {
    responseCode: string | null;
};

export type DetailsMessage = AckMessage & {
    responseCode: string;
    hasSale: (raw: string) => boolean;
};

export type ResponseListeners = {
    onIntermediate?: (message: ResponseMessage) => void;
    onSalesDetail?: ((message: ResponseMessage) => boolean) | null;
};

const SALES_DETAIL_RESPONSE_CODE = "0261";

const SECOND_END_WINDOW_MS = 1000;

const ignore: { type: "ignore" } = { type: "ignore" };

const done = <T>(value: T): Step<T> => ({ type: "done", value });

export const textOf = (payload: Uint8Array): string =>
    Buffer.from(payload).toString("latin1");

const messageOf = ({ payload, raw }: ReceivedFrame): ResponseMessage => ({
    text: textOf(payload),
    raw: Buffer.from(raw)
});

const functionCodeOf = (text: string): string =>
    (text.split("|")[0] ?? "").trim();

const optionsOf = (
    { payload, isRepeatable }: AckMessage,
    policy: ExchangePolicy
) => ({
    ...policy,
    payload: Buffer.from(payload, "latin1"),
    isRepeatable
});

export const requestAck = (
    session: Session,
    command: AckMessage,
    policy: ExchangePolicy
): Promise<true> =>
    exchange<true>(session, optionsOf(command, policy), {
        onAck: () => done(true),
        onFrame: () => ignore,
        onIntermediate: () => undefined
    });

export const requestResponse = (
    session: Session,
    command: RequestMessage,
    policy: ExchangePolicy,
    listeners: ResponseListeners = {}
): Promise<string> => {
    const { responseCode } = command;
    const { onSalesDetail = null } = listeners;
    let isAcknowledged = false;

    return exchange<string>(session, optionsOf(command, policy), {
        onAck: () => {
            isAcknowledged = true;

            return ignore;
        },
        onFrame: (frame) => {
            const message = messageOf(frame);
            const functionCode = functionCodeOf(message.text);
            const isDetail = functionCode === SALES_DETAIL_RESPONSE_CODE;

            if (
                (responseCode !== null && responseCode !== functionCode) ||
                (isDetail && !isAcknowledged)
            ) {
                return ignore;
            }

            const isFinished =
                !isDetail || onSalesDetail === null || onSalesDetail(message);

            return isFinished ? done(message.text) : { type: "continue" };
        },
        onIntermediate: (frame) => {
            listeners.onIntermediate?.(messageOf(frame));
        }
    });
};

export const requestDetails = (
    session: Session,
    command: DetailsMessage,
    policy: ExchangePolicy
): Promise<string[]> => {
    const details: string[] = [];
    let isAcknowledged = false;
    let hasEnded = false;

    const settle: Step<string[]> = {
        type: "settle",
        value: details,
        afterMs: SECOND_END_WINDOW_MS
    };

    const receive = (raw: string): Step<string[]> => {
        if (command.hasSale(raw)) {
            if (details.includes(raw)) {
                return ignore;
            }

            details.push(raw);

            return hasEnded ? settle : { type: "continue" };
        }

        if (hasEnded) {
            return done(details);
        }

        hasEnded = true;

        return settle;
    };

    return exchange<string[]>(session, optionsOf(command, policy), {
        onAck: () => {
            isAcknowledged = true;

            return ignore;
        },
        onFrame: ({ payload }) => {
            const raw = textOf(payload);

            return isAcknowledged &&
                functionCodeOf(raw) === command.responseCode
                ? receive(raw)
                : ignore;
        },
        onIntermediate: () => undefined
    });
};
