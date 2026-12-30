import { PosIntegrado } from "../../src/index.js";
import { setupModel } from "./model.js";
import { MODEL } from "./posSimulator.js";

export const setupIntegrado = () =>
    setupModel((options) => new PosIntegrado(options), MODEL.INTEGRADO);
