import { createRequire } from "node:module";
import { PosError } from "transbank-pos-sdk";

const required = createRequire(import.meta.url)("transbank-pos-sdk");

console.log(required.PosError === PosError);
