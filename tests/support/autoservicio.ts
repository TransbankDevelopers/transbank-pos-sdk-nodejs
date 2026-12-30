import { PosAutoservicio } from "../../src/index.js";
import { setupModel } from "./model.js";
import { MODEL } from "./posSimulator.js";

export const setupAutoservicio = () =>
    setupModel((options) => new PosAutoservicio(options), MODEL.AUTOSERVICIO);
