import { RuleTester } from "eslint";
import path from "node:path";
import tseslint from "typescript-eslint";
import rule from "../../../eslint-rules/layer-imports.cjs";
import layers from "../../../eslint-rules/layers.cjs";

const ruleTester = new RuleTester({
    languageOptions: { parser: tseslint.parser }
});

const inFile = (file: string, code: string) => ({
    name: `${file}: ${code}`,
    code,
    filename: path.resolve("src", file),
    options: [{ root: path.resolve("src"), layers }]
});

const rejected = (file: string, code: string, messageId: string) => ({
    ...inFile(file, code),
    errors: [{ messageId }]
});

ruleTester.run("layer-imports", rule, {
    valid: [
        inFile("index.ts", 'export { Pos } from "./pos";'),
        inFile("pos.ts", 'import { EventEmitter } from "node:events";'),
        inFile("pos.ts", 'import { Connection } from "./connection";'),
        inFile("connection.ts", 'import { Session } from "./link";'),
        inFile("connection.ts", 'import { create } from "./link/serial";'),
        inFile("integrado/sale.ts", 'import { a } from "./details";'),
        inFile("request/sale.ts", 'import { a } from ".";'),
        inFile("link/index.ts", 'import { Protocol } from "./protocol";'),
        inFile("link/serial.ts", 'import { Session } from ".";'),
        inFile("link/transport/serial.ts", 'import { a } from "serialport";'),
        inFile("client.ts", 'import { exchange } from "./exchange.js";'),
        inFile("errors.ts", "export class PosError extends Error {}")
    ],
    invalid: [
        rejected(
            "link/protocol/index.ts",
            'import { Transport } from "../transport";',
            "forbiddenLayer"
        ),
        rejected(
            "link/transport/index.ts",
            'import type { Output } from "../protocol";',
            "forbiddenLayer"
        ),
        rejected(
            "link/index.ts",
            'import { SerialTransport } from "./transport/serial";',
            "forbiddenLayer"
        ),
        rejected(
            "connection.ts",
            'import { NACK } from "./link/protocol/frame";',
            "forbiddenLayer"
        ),
        rejected(
            "client.ts",
            'import { Connection } from "./connection";',
            "forbiddenLayer"
        ),
        rejected(
            "integrado/sale.ts",
            'import { saleCommand } from "../autoservicio/sale";',
            "forbiddenLayer"
        ),
        rejected(
            "response/index.ts",
            'export * from "../integrado";',
            "forbiddenLayer"
        ),
        rejected(
            "request/index.ts",
            'export { Session } from "../link";',
            "forbiddenLayer"
        ),
        rejected("command/index.ts", 'import a from "..";', "forbiddenLayer"),
        rejected(
            "command/index.ts",
            'const pos = import("../pos");',
            "forbiddenLayer"
        ),
        rejected(
            "command/index.ts",
            'const pos = require("../pos");',
            "forbiddenLayer"
        ),
        rejected(
            "command/index.ts",
            'import pos = require("../pos");',
            "forbiddenLayer"
        ),
        rejected(
            "command/index.ts",
            'type Pos = import("../pos").Pos;',
            "forbiddenLayer"
        ),
        rejected(
            "command/index.ts",
            'type Pos = typeof import("../pos");',
            "forbiddenLayer"
        )
    ]
});

ruleTester.run("layer-imports packages", rule, {
    valid: [],
    invalid: [
        rejected(
            "link/protocol/index.ts",
            'import { Buffer } from "node:buffer";',
            "forbiddenPackage"
        ),
        rejected(
            "connection.ts",
            'import { SerialPort } from "serialport";',
            "forbiddenPackage"
        ),
        rejected(
            "response/index.ts",
            'import fs from "fs";',
            "forbiddenPackage"
        ),
        rejected(
            "link/transport/serial.ts",
            'import { a } from "serialport/dist/a";',
            "forbiddenPackage"
        )
    ]
});

ruleTester.run("layer-imports unknown modules", rule, {
    valid: [],
    invalid: [
        rejected("voucher.ts", "export const a = 1;", "unknownFile"),
        rejected("../tests/a.ts", "export const a = 1;", "unknownFile"),
        rejected("linker/index.ts", "export const a = 1;", "unknownFile"),
        rejected("pos.ts", 'import a from "./voucher";', "unknownModule"),
        rejected("pos.ts", 'import a from "../tests/a";', "unknownModule"),
        rejected("pos.ts", "const a = import(name);", "unknownModule"),
        rejected("pos.ts", "const a = require(name);", "unknownModule")
    ]
});
