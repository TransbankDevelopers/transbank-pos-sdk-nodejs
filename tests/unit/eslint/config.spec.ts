import { beforeAll, describe, expect, it } from "@jest/globals";
import { execFileSync } from "node:child_process";
import path from "node:path";

const LINT_TIMEOUT_MS = 60_000;
const LAYERS = "local/layer-imports";
const GLOBALS = "no-restricted-globals";
const TIME = "no-restricted-syntax";

const CLOCK = "src/link/clock.ts";
const POS = "src/pos.ts";
const POS_DATE = "src/response/posDate.ts";

const rejected = [
    ["src/link/protocol/frame.ts", 'export * from "../../pos";', LAYERS],
    ["src/client.ts", "export const a = 1; // note", "local/no-comments"],
    ["src/client.ts", "export const a = Date.now();", GLOBALS],
    ["src/client.ts", "export const a = Date();", GLOBALS],
    ["src/client.ts", "const D = Date;\nnew D();", GLOBALS],
    ["src/client.ts", "new globalThis.Date();", GLOBALS],
    ["src/client.ts", "new Intl.DateTimeFormat().format();", GLOBALS],
    ["src/client.ts", "AbortSignal.timeout(5);", GLOBALS],
    ["src/client.ts", "globalThis.AbortSignal.timeout(5);", GLOBALS],
    ["src/client.ts", "performance.timeOrigin;", GLOBALS],
    ["src/client.ts", "process.hrtime();", GLOBALS],
    ["src/client.ts", "setTimeout(() => undefined, 5);", GLOBALS],
    ["src/client.ts", "setInterval(() => undefined, 5);", GLOBALS],
    ["src/client.ts", "setImmediate(() => undefined);", GLOBALS],
    ["src/client.ts", "queueMicrotask(() => undefined);", GLOBALS],
    ["src/client.ts", "global.setTimeout(() => undefined, 5);", GLOBALS],
    ["src/client.ts", "const { setTimeout: later } = globalThis;", GLOBALS],
    ["src/link/timeout.ts", "setTimeout(() => undefined, 5);", GLOBALS],
    [CLOCK, "new Date();", GLOBALS],
    [CLOCK, "process.uptime();", GLOBALS],
    [CLOCK, "performance.timeOrigin;", GLOBALS],
    [CLOCK, "setInterval(() => undefined, 5);", GLOBALS],
    [POS, "process.hrtime();", GLOBALS],
    [POS, "queueMicrotask(() => undefined);", GLOBALS],
    [POS_DATE, "Date.now();", TIME],
    [POS_DATE, 'Date["now"]();', TIME],
    [POS_DATE, "const { now } = Date;", TIME],
    [POS_DATE, "const D = Date;", TIME],
    [POS_DATE, "Date();", TIME],
    [POS_DATE, "new Date();", TIME],
    [POS_DATE, "process.hrtime();", GLOBALS],
    [POS_DATE, "Buffer.alloc(1);", GLOBALS],
    ["src/errors.ts", "Buffer.alloc(1);", GLOBALS],
    ["src/errors.ts", "process.hrtime();", GLOBALS],
    ["src/errors.ts", "setTimeout(() => undefined, 5);", GLOBALS],
    ["src/command/index.ts", "Buffer.alloc(1);", GLOBALS],
    ["src/request/index.ts", "Buffer.alloc(1);", GLOBALS],
    ["src/response/index.ts", "Buffer.alloc(1);", GLOBALS],
    ["src/link/protocol/frame.ts", "Buffer.alloc(1);", GLOBALS],
    [
        "src/link/protocol/frame.ts",
        "export type A = Buffer;",
        "@typescript-eslint/no-restricted-types"
    ]
] as const;

const accepted = [
    [CLOCK, "setTimeout(() => undefined, 5);"],
    [POS, "setTimeout(() => undefined, 5);"],
    [POS_DATE, 'export const a = new Date("2026-01-01T00:00:00Z");'],
    ["src/client.ts", "export const a = Buffer.alloc(1);"],
    ["tests/support/track.ts", "export const a = Date.now();"]
] as const;

describe("lint configuration", () => {
    let results: string[] = [];

    beforeAll(() => {
        const snippets = [...rejected, ...accepted].map(([file, code]) => [
            file,
            code
        ]);

        const output = execFileSync(
            process.execPath,
            [
                path.resolve("tests/support/lintSnippets.mjs"),
                JSON.stringify(snippets)
            ],
            { cwd: path.resolve("src"), encoding: "utf8" }
        );

        results = output.split("\n");
    }, LINT_TIMEOUT_MS);

    it("rejects each violation in the source", () => {
        const found = rejected.map(([file, code, rule], index) => [
            file,
            code,
            results[index]?.split(" ").includes(rule)
        ]);

        const expected = rejected.map(([file, code]) => [file, code, true]);

        expect(found).toStrictEqual(expected);
    });

    it("accepts the declared exceptions", () => {
        const found = results.slice(rejected.length);

        expect(found).toStrictEqual(accepted.map(() => ""));
    });
});
