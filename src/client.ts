import { answers, isRepeatable, isSalesDetail } from "./commands";
import { exchange } from "./exchange";
import type { ExchangePolicy, ReceivedFrame, Step } from "./exchange";
import type { Session } from "./link";

export type ResponseMessage = {
    text: string;
    raw: Buffer;
};

export type ResponseListeners = {
    onIntermediate: (message: ResponseMessage) => void;
    onSalesDetail: ((message: ResponseMessage) => boolean) | null;
};

const ignore: { type: "ignore" } = { type: "ignore" };

const done = <T>(value: T): Step<T> => ({ type: "done", value });

const messageOf = ({ payload, raw }: ReceivedFrame): ResponseMessage => ({
    text: Buffer.from(payload).toString("latin1"),
    raw: Buffer.from(raw)
});

const optionsOf = (command: string, policy: ExchangePolicy) => ({
    ...policy,
    payload: Buffer.from(command, "latin1"),
    isRepeatable: isRepeatable(command)
});

export const requestAck = (
    session: Session,
    command: string,
    policy: ExchangePolicy
): Promise<true> =>
    exchange<true>(session, optionsOf(command, policy), {
        onAck: () => done(true),
        onFrame: () => ignore,
        onIntermediate: () => undefined
    });

export const requestResponse = (
    session: Session,
    command: string,
    policy: ExchangePolicy,
    listeners: ResponseListeners
): Promise<string> => {
    const { onSalesDetail } = listeners;
    let isAcknowledged = false;

    return exchange<string>(session, optionsOf(command, policy), {
        onAck: () => {
            isAcknowledged = true;

            return ignore;
        },
        onFrame: (frame) => {
            const message = messageOf(frame);
            const isDetail = isSalesDetail(message.text);

            if (
                !answers(command, message.text) ||
                (isDetail && !isAcknowledged)
            ) {
                return ignore;
            }

            const isFinished =
                !isDetail || onSalesDetail === null || onSalesDetail(message);

            return isFinished ? done(message.text) : { type: "continue" };
        },
        onIntermediate: (frame) => {
            listeners.onIntermediate(messageOf(frame));
        }
    });
};
