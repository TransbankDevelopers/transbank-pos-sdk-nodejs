import POSIntegradoClass, {
    type SaleDetail as SaleDetailType
} from "./PosIntegrado";
import POSAutoservicioClass from "./PosAutoservicio";
import type {
    IntermediateCallback as IntermediateCallbackType,
    IntermediateResponse as IntermediateResponseType,
    LoadKeysResponse as LoadKeysResponseType,
    PortInfo as PortInfoType
} from "./PosBase";

declare namespace Transbank {
    type POSIntegrado = POSIntegradoClass;
    type POSAutoservicio = POSAutoservicioClass;
    type PortInfo = PortInfoType;
    type IntermediateResponse = IntermediateResponseType;
    type IntermediateCallback = IntermediateCallbackType;
    type LoadKeysResponse = LoadKeysResponseType;
    type SaleDetail = SaleDetailType;
}

const Transbank = {
    POSIntegrado: POSIntegradoClass,
    POSAutoservicio: POSAutoservicioClass
};

export = Transbank;
