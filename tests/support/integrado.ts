import { PosIntegrado } from "../../src/index";
import { setupModel } from "./model";
import { MODEL } from "./posSimulator";

export const setupIntegrado = () =>
    setupModel((options) => new PosIntegrado(options), MODEL.INTEGRADO);
