import sdk = require("transbank-pos-sdk");
import type { PosOptions } from "transbank-pos-sdk";

const options: PosOptions = { timeoutMs: 1000 };
const pos = new sdk.PosIntegrado(options);

const isConnected = (): boolean => pos.connectedPort !== null;

export = isConnected;
