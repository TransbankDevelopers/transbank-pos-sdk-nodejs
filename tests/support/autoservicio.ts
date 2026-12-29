import { PosAutoservicio } from "../../src/index";
import { setupModel } from "./model";
import { MODEL } from "./posSimulator";

export const setupAutoservicio = () =>
    setupModel((options) => new PosAutoservicio(options), MODEL.AUTOSERVICIO);
