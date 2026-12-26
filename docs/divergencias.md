# Divergencias entre el SDK Node.js y el comportamiento esperado

Resultado de la fase 1 de la migración a TypeScript. Los e2e del comportamiento esperado están en `tests/characterization/`. La fase 5 conectó el SDK a la capa de protocolo y corrigió 45 de las 82 divergencias iniciales; quedan 37.

- **Test verde:** un comportamiento que el SDK JS ya cumple, o el valor que devuelve hoy cuando la diferencia es solo de representación.
- **Test `it.failing`:** una regla esperada que el SDK JS no cumple. El test pasa mientras la divergencia exista. Cuando se corrige, el test falla y hay que quitarle `.failing`.
- **Verificación:** en la fase 1 se quitó `.failing` a los 82 tests y los 82 fallaron, cada uno por la regla que documenta.

```bash
npx jest tests/characterization
```

El simulador (`tests/support/posSimulator.ts`) usa tiempos falsos. Cada envío avanza 100 ms.

## Resumen

| Modelo | Spec | Casos | Verdes | `it.failing` | Omitidos |
|---|---|---|---|---|---|
| Autoservicio | core (core + link) | 11 | 10 | 0 | 1 |
| Autoservicio | loadKeys | 12 | 10 | 2 | 0 |
| Autoservicio | initializationResponse | 7 | 6 | 1 | 0 |
| Autoservicio | sale | 17 | 14 | 3 | 0 |
| Autoservicio | lastSale | 8 | 8 | 0 | 0 |
| Autoservicio | multicodeSale | 13 | 10 | 3 | 0 |
| Autoservicio | close | 8 | 7 | 1 | 0 |
| Autoservicio | refund | 2 | 2 | 0 | 0 |
| Autoservicio | retry | 11 | 10 | 1 | 0 |
| Integrado | core | 12 | 11 | 0 | 1 |
| Integrado | loadKeys | 10 | 9 | 1 | 0 |
| Integrado | sale (incluye last sale) | 27 | 22 | 5 | 0 |
| Integrado | multicodeSale (incluye multicode last sale) | 19 | 11 | 6 | 2 |
| Integrado | details | 17 | 6 | 10 | 1 |
| Integrado | refund | 9 | 7 | 1 | 1 |
| Integrado | totals | 10 | 7 | 2 | 1 |
| Integrado | close | 6 | 5 | 1 | 0 |
| **Total** | | **199** | **155** | **37** | **7** |

- En Integrado sale y totals se agregó un test que solo verifica la trama del comando. El resto de esos specs usa la trama que escribe hoy el SDK JS, para que cada test falle solo por su propia regla.
- Los casos omitidos prueban textos de error y nombres de comando de la API nueva, que el SDK JS actual no tiene.

## Comportamiento

Agrupado por regla. Cada fila corresponde a uno o más tests `it.failing`.

### Enlace y protocolo

Corregido en la fase 5: validación del LRC con NACK, tramas cortadas o juntas en una lectura, mensajes `0900` sin ACK, término por código de función, reenvío ante NACK y reenvío de los comandos repetibles cuando falta el ACK.

Una respuesta que llega después del timeout de su comando recibe ACK y se pierde si nadie la espera. Si hay otro comando en curso con el mismo código de función, se toma como su respuesta, salvo en el detalle de ventas, que descarta las tramas anteriores al ACK.

### Tiempos y errores

Corregido en la fase 5: sin ACK, el comando espera hasta su timeout, y si el puerto se cierra falla de inmediato. Al conectar, en cambio, la falta de ACK sí termina el intento, después de los reenvíos.

| Comportamiento esperado | SDK JS | Specs |
|---|---|---|
| Código de respuesta ausente o no numérico → error de respuesta malformada | Resuelve con `responseCode: null` y `success: false` | loadKeys, initializationResponse, close, totals, refund, details |

### Validación de requests

| Comportamiento esperado | SDK JS | Specs |
|---|---|---|
| Monto entre 50 y 999.999.999, validado antes de escribir | No valida: escribe el comando | sale y multicodeSale de ambos modelos |
| Ticket de Autoservicio de máximo 20 caracteres | Escribe un ticket de 21 | autoservicio/sale, multicodeSale |
| Ticket de Integrado: máximo 6 en Sale, exactamente 6 en MultiCodeSale | No valida | integrado/sale, multicodeSale |
| Ticket sin `\|`, `ETX` ni caracteres fuera de Latin-1 | Los escribe y rompe la trama | sale y multicodeSale de ambos modelos |

### Tramas de comando

| Comando | Esperado | SDK JS |
|---|---|---|
| Integrado Sale | `0200\|monto\|ticket\|\|voucher\|status\|` | sin el `\|` final |
| Integrado Totals | `0700\|` | `0700\|\|` |
| MultiCodeSale sin comercio o con `0` (ambos modelos) | campo vacío | Autoservicio escribe `0` |

Hay que confirmar con la documentación de Transbank y el POS real cuál es la trama correcta antes de cambiarla.

### Comandos faltantes y detalle de ventas

| Comportamiento esperado | SDK JS | Specs |
|---|---|---|
| Integrado `MultiCodeLastSale` (`0280`) | No existe | integrado/multicodeSale (4 tests) |
| Integrado `MultiCodeDetails` (`0290`) | No existe | integrado/details (4 tests) |
| El detalle termina con la primera trama sin autorización y espera 1 s por una segunda | Exige dos tramas vacías seguidas; con una sola cae al `posTimeout` | integrado/details |
| Un segundo detalle ignora las tramas atrasadas del anterior | Las descarta, pero el primer comando no termina con una sola trama vacía | integrado/details |

## Representación de datos

Los tests verifican el valor que devuelve hoy el SDK JS. Estas diferencias se resuelven en la fase 8 (API pública).

### Pérdida de datos con tramas de un POS real (prioritaria)

| Caso | Esperado | SDK JS |
|---|---|---|
| Autoservicio MultiCodeSale sin comercio proveedor (IM30, formato de venta) | Acepta ambos formatos; voucher de 22 líneas | Lee el voucher en la posición del comercio proveedor: `printingField`, `rawVoucher` y `commerceProviderCode` quedan en `null` |
| Autoservicio MultiCodeSale crédito real | Voucher de 26 líneas; cuotas 3, 3, 3334, `CUOTAS SIN INTERES` | Columnas corridas: `printingField: ["03"]`, `installmentsNumber: 3334`, `installmentsAmount: null` |
| `last4Digits` | texto (`"0123"`) | número: pierde los ceros a la izquierda |
| Fecha contable o fecha real inválida (`00-00-00`, `000000`, `abc`) | fecha marcada como inválida, con el texto original | texto sin validar, indistinguible de una fecha válida |
| Voucher de largo no múltiplo de 40 | sin líneas, texto original conservado | `printingField` con la última línea corta |
| Código 91 | `Inicialización Fallida` | `responseMessage: null` (no está en `responseCodes.js`) |

### Forma

| Caso | Esperado | SDK JS |
|---|---|---|
| `commerceCode`, `commerceProviderCode` | texto | número |
| Fechas | fecha validada que combina fecha y hora | `realDate` y `realTime` (o `transactionDate` y `transactionTime`) como textos separados |
| Voucher | `Voucher { raw, lines }` | `rawVoucher` y `printingField` |
| Cuotas | `Installments { kind, count, amount, description }` | cuatro campos planos `installments*` |
| MultiCodeSale de Integrado | `{ sale, change, commerceProviderCode }` | objeto plano |
| Intermedio `0900` | incluye `functionCode` | `{ responseCode, responseMessage, rawResponse }`; el callback recibe además la trama cruda |
| `salesDetail(true)` | lista vacía | `true` |
| Close de Autoservicio sin voucher | sin voucher | `printingField: undefined` si falta el campo, `null` si viene vacío |
| Nombres | `raw`, `operationNumber`, `transactionCount`, `totalAmount`, `installmentsCount` | `rawResponse`, `operationId`, `txCount`, `txTotal`, `installmentsNumber` |
| Texto legible de la respuesta | `Function: 0210`, `Response code:0`, … | no existe |
| Mayúsculas de `responseMessage` | `Debe cargar llaves`, `Transacción cancelada desde el POS`, `Host no responde`, `Inicialización Exitosa` | `Debe Cargar Llaves`, `Transacción Cancelada desde el POS`, `Host no Responde`, `Inicialización exitosa` (y otros: códigos 4, 21, 70) |

## Pruebas con un POS real

`tests/hardware/pos.hardware.ts` tiene 23 tests y se ejecuta con `npm run test:hardware` (ver el README).

- Los tests de comandos que el SDK JS no tiene (`multicodeLastSale`, `multicodeSalesDetail`) quedan `it.failing`.
- El resto se escribió con el comportamiento esperado, sin marcar. Sus resultados contra el POS real completan esta caracterización.
