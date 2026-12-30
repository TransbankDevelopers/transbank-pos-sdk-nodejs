import { describe, expect, it } from "@jest/globals";
import { execFileSync } from "node:child_process";
import path from "node:path";

const EXPORTED_NAMES = [
    "BusyError",
    "ConnectionError",
    "InvalidRequestError",
    "MalformedResponseError",
    "NotConnectedError",
    "PosAutoservicio",
    "PosError",
    "PosIntegrado",
    "RejectedError",
    "TimeoutError",
    "listPorts"
];

const outputOf = (consumer: string): string =>
    execFileSync(
        process.execPath,
        [path.resolve("tests/bundle/consumers", consumer)],
        { encoding: "utf8" }
    ).trim();

const npmPath = (): string => {
    const { npm_execpath: file } = process.env;

    if (file === undefined) {
        throw new Error("Run these tests with npm run test:bundle.");
    }

    return file;
};

describe("published files", () => {
    it("include the entry point with its types", () => {
        const output = execFileSync(
            process.execPath,
            [npmPath(), "pack", "--dry-run", "--json", "--ignore-scripts"],
            { encoding: "utf8" }
        );

        expect(output).toContain('"dist/index.js"');
        expect(output).toContain('"dist/index.d.ts"');
        expect(output).not.toContain('"src/');
    });
});

describe("published package", () => {
    it("is imported from an ES module", () => {
        const names = outputOf("module.mjs").split(",");

        expect(names).toStrictEqual(EXPORTED_NAMES);
    });

    it("is required from a CommonJS module", () => {
        expect(outputOf("commonjs.cjs")).toBe("true");
    });

    it("shares its classes between both formats", () => {
        expect(outputOf("both.mjs")).toBe("true");
    });

    it("hides its internal modules", () => {
        expect(outputOf("internal.mjs")).toBe("ERR_PACKAGE_PATH_NOT_EXPORTED");
    });
});
