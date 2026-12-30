import { beforeAll, describe, expect, it } from "@jest/globals";
import { execFileSync } from "node:child_process";
import path from "node:path";

const LINT_TIMEOUT_MS = 60_000;
const LAYERS = "local/layer-imports";
const GLOBALS = "no-restricted-globals";
const TIME = "no-restricted-syntax";

const rejected = [
    ["src/link/protocol/frame.ts", 'export * from "../../pos";', LAYERS],
    ["src/client.ts", "export const a = 1; // note", "local/no-comments"],
    ["src/client.ts", "export const a = Date.now();", TIME],
    ["src/link/clock.ts", "export const a = new Date();", TIME],
    ["src/client.ts", "export const a = Date();", TIME],
    ["src/client.ts", "export const a = AbortSignal.timeout(5);", TIME],
    ["src/client.ts", "setTimeout(() => undefined, 5);", GLOBALS],
    ["src/client.ts", "global.setTimeout(() => undefined, 5);", GLOBALS],
    ["src/client.ts", "globalThis.setTimeout(() => undefined, 5);", GLOBALS],
    ["src/client.ts", "export const a = performance.timeOrigin;", GLOBALS],
    ["src/client.ts", "export const a = process.hrtime();", GLOBALS],
    ["src/errors.ts", 'export const a = Buffer.from("a");', GLOBALS],
    ["src/command/index.ts", "export const a = Buffer.alloc(1);", GLOBALS],
    ["src/request/index.ts", "export const a = Buffer.alloc(1);", GLOBALS],
    ["src/response/index.ts", "export const a = Buffer.alloc(1);", GLOBALS],
    [
        "src/link/protocol/frame.ts",
        "export type A = Buffer;",
        "@typescript-eslint/no-restricted-types"
    ]
] as const;

const accepted = [
    ["src/link/clock.ts", "setTimeout(() => undefined, 5);"],
    ["src/pos.ts", "setTimeout(() => undefined, 5);"],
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
