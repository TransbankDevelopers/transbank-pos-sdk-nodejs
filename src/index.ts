import POSIntegradoClass, {
    type SaleDetail as SaleDetailType
} from "./PosIntegrado";
import POSAutoservicioClass from "./PosAutoservicio";
import { PosAutoservicio as PosAutoservicioV5 } from "./autoservicio";
import { PosIntegrado as PosIntegradoClass } from "./integrado";
import type {
    DebugLogger as DebugLoggerType,
    IntermediateCallback as IntermediateCallbackType,
    IntermediateResponse as IntermediateResponseType,
    LoadKeysResponse as LoadKeysResponseType,
    PortInfo as PortInfoType
} from "./PosBase";

declare namespace Transbank {
    type POSIntegrado = POSIntegradoClass;
    type POSAutoservicio = POSAutoservicioClass;
    type PosIntegrado = PosIntegradoClass;
    type PosAutoservicio = PosAutoservicioV5;
    type PortInfo = PortInfoType;
    type IntermediateResponse = IntermediateResponseType;
    type IntermediateCallback = IntermediateCallbackType;
    type LoadKeysResponse = LoadKeysResponseType;
    type SaleDetail = SaleDetailType;
    type DebugLogger = DebugLoggerType;
}

const Transbank = {
    POSIntegrado: POSIntegradoClass,
    POSAutoservicio: POSAutoservicioClass,
    PosIntegrado: PosIntegradoClass,
    PosAutoservicio: PosAutoservicioV5
};

export = Transbank;
