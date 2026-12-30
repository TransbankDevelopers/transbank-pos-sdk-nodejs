import { describe, expect, it } from "@jest/globals";
import layers from "../../../eslint-rules/layers.cjs";

const reachableFrom = (name: string, visited = new Set<string>()): string[] => {
    const next = (layers[name]?.uses ?? []).filter(
        (used) => !visited.has(used)
    );

    for (const used of next) {
        visited.add(used);
    }

    for (const used of next) {
        reachableFrom(used, visited);
    }

    return [...visited];
};

const packagesOf = (name: string): string[] => layers[name]?.packages ?? [];

describe("architecture layers", () => {
    it("only uses layers that exist", () => {
        const names = Object.keys(layers);
        const used = Object.values(layers).flatMap(({ uses }) => uses);

        expect(names).toStrictEqual(expect.arrayContaining(used));
    });

    it("has no cycles", () => {
        const cyclic = Object.keys(layers).filter((name) =>
            reachableFrom(name).includes(name)
        );

        expect(cyclic).toStrictEqual([]);
    });

    it.each([
        ["autoservicio", "integrado"],
        ["integrado", "autoservicio"]
    ])("keeps %s apart from %s", (model, other) => {
        expect(reachableFrom(model)).not.toContain(other);
    });

    it.each(["errors", "protocol", "transport"])(
        "keeps %s independent",
        (name) => {
            expect(reachableFrom(name)).toStrictEqual([]);
        }
    );

    it.each([
        ["command", ["response", "errors"]],
        ["request", ["errors"]],
        ["response", ["errors"]],
        ["serialTransport", ["transport"]],
        ["link", ["protocol", "transport"]],
        ["deadline", ["link", "protocol", "transport"]],
        ["exchange", ["deadline", "link", "protocol", "transport"]],
        ["client", ["exchange", "link", "deadline", "protocol", "transport"]]
    ])("only lets %s reach the layers below", (name, expected) => {
        expect(reachableFrom(name)).toStrictEqual(expected);
    });

    it.each([
        [
            "autoservicio",
            ["command", "connection", "pos", "request", "response"]
        ],
        ["integrado", ["command", "connection", "pos", "request", "response"]],
        ["pos", ["command", "connection", "response"]],
        [
            "connection",
            [
                "client",
                "command",
                "errors",
                "exchange",
                "link",
                "publicError",
                "safeLogger",
                "serialLink"
            ]
        ],
        ["publicError", ["errors", "exchange"]],
        ["safeLogger", ["link"]],
        ["serialLink", ["link", "serialTransport"]]
    ])("only lets %s use its declared layers", (name, expected) => {
        expect(layers[name]?.uses).toStrictEqual(expected);
    });

    it("only lets two layers use packages", () => {
        const withPackages = Object.keys(layers)
            .map((name) => [name, packagesOf(name)] as const)
            .filter(([, packages]) => packages.length > 0);

        expect(Object.fromEntries(withPackages)).toStrictEqual({
            pos: ["node:events"],
            serialTransport: ["serialport"]
        });
    });
});
