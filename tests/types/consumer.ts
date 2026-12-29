import { PosError, TimeoutError, listPorts } from "transbank-pos-sdk";
import type {
    AutoservicioSaleResponse,
    IntegradoSaleResponse,
    IntermediateMessage,
    Pos,
    PosEvents,
    PosIntegrado,
    ResponseCode
} from "transbank-pos-sdk";

type Expect<T extends true> = T;

type RequiresArgument<F extends (...args: never[]) => unknown> =
    [] extends Parameters<F> ? false : true;

type IsSame<A, B> = [A] extends [B] ? ([B] extends [A] ? true : false) : false;

type SharedInstallments = "installmentsCount" | "installmentAmount";

export type RefundNeedsOperationNumber = Expect<
    RequiresArgument<PosIntegrado["refund"]>
>;

export type InstallmentsAreShared = Expect<
    IsSame<
        Pick<IntegradoSaleResponse, SharedInstallments>,
        Pick<AutoservicioSaleResponse, SharedInstallments>
    >
>;

export type IntermediateEvent = Expect<
    IsSame<PosEvents["intermediate"], [message: IntermediateMessage]>
>;

const portNames = async (): Promise<string[]> =>
    (await listPorts()).map(({ path }) => path);

const loadKeys = async (pos: Pos): Promise<ResponseCode> => {
    const { responseCode } = await pos.loadKeys();

    return responseCode;
};

const describeError = (error: unknown): string => {
    if (error instanceof TimeoutError) {
        return error.isAcknowledged ? "without response" : "without ACK";
    }

    return error instanceof PosError ? error.message : "unknown";
};

export { portNames, loadKeys, describeError };
