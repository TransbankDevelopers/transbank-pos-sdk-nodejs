import Transbank from "../../src/index";
import { setupModel } from "./model";
import { MODEL } from "./posSimulator";

export type PosIntegrado = Transbank.PosIntegrado;

export const setupIntegrado = () =>
    setupModel(
        (options) => new Transbank.PosIntegrado(options),
        MODEL.INTEGRADO
    );
