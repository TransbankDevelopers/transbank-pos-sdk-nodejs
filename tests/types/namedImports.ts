import { POSAutoservicio, POSIntegrado } from "transbank-pos-sdk";
import type { LoadKeysResponse } from "transbank-pos-sdk";

const integrado: POSIntegrado = new POSIntegrado();
const autoservicio: POSAutoservicio = new POSAutoservicio();

const readKeys = async (): Promise<LoadKeysResponse> => autoservicio.loadKeys();

export { integrado, readKeys };
