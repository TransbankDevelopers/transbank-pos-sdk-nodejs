import { describe, expect, it } from "@jest/globals";
import EventEmitter from "node:events";
import Transbank = require("../../src/index");

describe("package entry point", () => {
    it("exports only the POS classes", () => {
        const exportedNames = Object.keys(Transbank).sort();

        expect(exportedNames).toStrictEqual([
            "POSAutoservicio",
            "POSIntegrado",
            "PosAutoservicio",
            "PosIntegrado"
        ]);
    });

    it("keeps the CommonJS shape used by default imports", () => {
        expect(Reflect.get(Transbank, "__esModule")).toBeUndefined();
        expect(Reflect.get(Transbank, "default")).toBeUndefined();
    });

    it("creates event emitters for both models", () => {
        const integrado = new Transbank.POSIntegrado();
        const autoservicio = new Transbank.POSAutoservicio();

        expect(integrado).toBeInstanceOf(EventEmitter);
        expect(autoservicio).toBeInstanceOf(EventEmitter);
    });

    it("keeps the default baud rate of each model", () => {
        const integrado = new Transbank.POSIntegrado();
        const autoservicio = new Transbank.POSAutoservicio();

        expect(integrado.defaultBaudRate).toBe(115200);
        expect(autoservicio.defaultBaudRate).toBe(19200);
    });
});
