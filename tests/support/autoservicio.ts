import Transbank from "../../src/index";
import { setupModel } from "./model";
import { MODEL } from "./posSimulator";

export type PosAutoservicio = Transbank.PosAutoservicio;

export const setupAutoservicio = () =>
    setupModel(
        (options) => new Transbank.PosAutoservicio(options),
        MODEL.AUTOSERVICIO
    );
