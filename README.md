# Transbank POS SDK Node.js

SDK Oficial de Transbank para comunicarse con POS Verifone vx520, vx520c, Ingenico 3500 y POS Autoservicio

## Requisitos

- Node.js 24+
- Python 3
- NPM

## Instalación

Para instalar este SDK en tu proyecto, solo debes incluirlo usando npm/yarn.

```bash
npm install transbank-pos-sdk
```

### ¿Cómo se usa?

La documentación oficial está en [Transbank developers](https://www.transbankdevelopers.cl/producto/posintegrado). Una breve introducción:

```javascript
import { PosIntegrado } from "transbank-pos-sdk";

const pos = new PosIntegrado();

const main = async () => {
    const port = await pos.autoconnect();

    if (port === null) {
        console.log("No se encontró ningún POS conectado");

        return;
    }

    try {
        const { responseCode, voucher } = await pos.sale({
            amount: 1500,
            ticket: "ABC123",
            sendVoucher: true
        });

        console.log(responseCode.isSuccess, responseCode.message);
        console.log(voucher?.lines);
    } finally {
        await pos.disconnect();
    }
};

main().catch(console.error);
```

El paquete es un módulo ES: para usar `import`, tu archivo debe ser `.mjs` o tu `package.json` debe tener `"type": "module"`. En un proyecto CommonJS, Node.js 24 también permite `require("transbank-pos-sdk")`. Solo se puede importar la entrada principal, no los archivos de `dist`.

Para un POS Autoservicio usa `PosAutoservicio`. Mientras el puerto está abierto el proceso de Node.js no termina, así que llama a `disconnect()` al final.

El paquete incluye los tipos de TypeScript. Para usarlos:

- Instala también `@types/node` y agrega `"types": ["node"]` a tu `tsconfig.json`.
- Si tu proyecto es CommonJS, usa TypeScript 5.8 o superior con `"module": "nodenext"`.

Jest carga módulos ES solo con `NODE_OPTIONS=--experimental-vm-modules`.

### Opciones

Se entregan al crear el POS y todas son opcionales:

| Opción | Uso | Por defecto |
|---|---|---|
| `baudRate` | velocidad del puerto | 115200 en Integrado y 19200 en Autoservicio |
| `timeoutMs` | espera máxima de la respuesta de un comando; se reinicia con cada mensaje intermedio | 150000 |
| `ackTimeoutMs` | espera del ACK antes de reenviar un comando que se puede repetir | 1000 |
| `ackRetries` | reenvíos de un comando | 3 |
| `logger` | objeto con `debug(texto)` y `trace(texto)` | sin registro |

```javascript
const pos = new PosAutoservicio({
    timeoutMs: 60000,
    logger: { debug: console.log, trace: () => undefined }
});
```

`trace` recibe los bytes enviados y recibidos, que incluyen los datos de las transacciones.

### Conexión

| Método | Resultado |
|---|---|
| `connect(puerto)` | conecta al puerto, por ejemplo `/dev/cu.usbmodem1101` o `COM4`, y comprueba que responde un POS |
| `autoconnect()` | busca en todos los puertos y entrega el primero en que responde un POS, o `null` |
| `disconnect()` | cierra el puerto |
| `connectedPort` | nombre del puerto conectado, o `null` |
| `listPorts()` | función del paquete que lista los puertos del computador |

```javascript
import { listPorts } from "transbank-pos-sdk";

const ports = await listPorts();
await pos.connect(ports[0].path);
```

### Eventos

| Evento | Contenido |
|---|---|
| `connected` | nombre del puerto |
| `disconnected` | el error que cortó la conexión, o `null` si la cerró el SDK |
| `intermediate` | mensaje de avance de una venta, con `responseCode` |

El POS envía mensajes intermedios cuando la venta se pide con `sendStatus: true`:

```javascript
pos.on("intermediate", ({ responseCode }) => {
    console.log(responseCode.value, responseCode.message);
});

await pos.sale({ amount: 1500, ticket: "ABC123", sendStatus: true });
```

### Comandos comunes

| Método | Uso |
|---|---|
| `poll()` | comprueba que el POS responde |
| `loadKeys()` | carga de llaves |
| `sale({ amount, ticket, sendVoucher, sendStatus })` | venta |
| `multiCodeSale({ amount, ticket, commerceProviderCode, sendVoucher, sendStatus })` | venta multicódigo; `commerceProviderCode` es el código del comercio prestador |

- `amount` es un entero entre 50 y 999999999.
- `ticket` es un texto. En Integrado admite hasta 6 caracteres, y exactamente 6 en la venta multicódigo. En Autoservicio admite hasta 20. No admite `|` ni caracteres de control o fuera de Latin-1.
- `commerceProviderCode` es un texto de hasta 12 dígitos y es opcional.
- `sendVoucher` y `sendStatus` son `false` por defecto.

### Comandos de `PosIntegrado`

| Método | Uso |
|---|---|
| `lastSale()` | última venta |
| `multiCodeLastSale({ sendVoucher })` | última venta multicódigo |
| `refund(numeroDeOperacion)` | anula una venta; recibe el `operationNumber` de la venta, un entero entre 1 y 999999 |
| `totals()` | cantidad de transacciones y monto total |
| `details({ printOnPos })` | lista de ventas; con `printOnPos: true` el POS las imprime y la lista llega vacía |
| `multiCodeDetails({ printOnPos })` | la misma lista, con el vuelto y el comercio prestador de cada venta |
| `closeBatch()` | cierre de lote |
| `setNormalMode()` | cambia el POS a modo normal |

Si el POS rechaza el detalle de ventas, la lista llega vacía, igual que cuando no hay ventas. `totals()` informa el código de respuesta.

### Comandos de `PosAutoservicio`

| Método | Uso |
|---|---|
| `lastSale({ sendVoucher })` | última venta |
| `refund()` | anula la última venta |
| `closeBatch({ sendVoucher })` | cierre de lote |
| `initialization()` | inicializa el POS |
| `initializationResponse()` | resultado de la última inicialización |

El POS se reinicia después de `initialization()`. Espera a que termine antes de enviar otro comando: uno enviado mientras tanto puede esperar hasta `timeoutMs`.

### Respuestas

- `responseCode` tiene `value`, `message` e `isSuccess`. Un rechazo del POS no lanza un error: revisa `responseCode.isSuccess`.
- `raw` es la respuesta original del POS.
- Los campos vacíos llegan como `null`.
- `commerceCode`, `commerceProviderCode` y `last4Digits` son textos, para conservar los ceros iniciales.
- Las fechas tienen `raw`, el texto original, e `iso`, que es `null` si la fecha no es válida. `iso` no incluye zona horaria.
- `voucher` es `null` o tiene `raw` y `lines`, con líneas de 40 caracteres. `lines` es `null` si el largo del voucher no lo permite.
- `installmentsCount` e `installmentAmount` son el número y el monto de las cuotas en ambos modelos. `PosAutoservicio` agrega `installmentsType` e `installmentsTypeDescription`.

### Errores

Los errores de una operación extienden `PosError`:

| Error | Causa |
|---|---|
| `InvalidRequestError` | un dato del comando no es válido; `field` indica cuál. No se envió nada al POS |
| `NotConnectedError` | no hay un POS conectado |
| `BusyError` | hay otra operación en curso |
| `RejectedError` | el POS no aceptó el comando |
| `TimeoutError` | el POS no respondió a tiempo |
| `ConnectionError` | el puerto no se pudo abrir o usar, o se perdió la conexión |
| `MalformedResponseError` | la respuesta no tiene un código válido; `raw` la conserva |

Una opción inválida al crear el POS lanza `RangeError`, y `connect()` sin un nombre de puerto rechaza con `TypeError`.

`TimeoutError` y `ConnectionError` tienen `isAcknowledged`, que indica si el POS confirmó que recibió el comando. **`false` no significa que no se cobró:** la confirmación pudo perderse. Después de una venta que termina con uno de estos errores, o con `MalformedResponseError`, consulta la última venta antes de repetirla: `lastSale()`, o `multiCodeLastSale()` para una venta multicódigo en Integrado. El POS entrega la última venta que tenga, que puede ser una anterior: comprueba que el ticket y el monto sean los de la venta que buscas. Para distinguirlas, usa un ticket distinto en cada venta.

Una respuesta que llega después de su `TimeoutError` se pierde, pero si ya hay otro comando del mismo tipo en curso se toma como su respuesta. Comprueba siempre que la respuesta sea la de tu operación:

- **Venta:** compara el `ticket` y el `amount` con los que enviaste.
- **Anulación:** compara el `operationNumber`. En Integrado, con el que enviaste; en Autoservicio, con el de la venta que querías anular.

### Proyecto de ejemplo

El SDK Web de POS integrado está construido en Node.js, usando este SDK por debajo. [Puedes revisar el código acá](https://github.com/TransbankDevelopers/transbank-pos-sdk-web-agent).

## Documentación

Puedes encontrar toda la documentación de cómo usar este SDK en el sitio https://www.transbankdevelopers.cl.

La documentación relevante para usar este SDK es:

- Documentación general sobre los productos y sus diferencias:
  [POSIntegrado](https://www.transbankdevelopers.cl/producto/posintegrado)
- Primeros pasos con [POSIntegrado](https://www.transbankdevelopers.cl/documentacion/posintegrado) [POS Autoservicio](https://www.transbankdevelopers.cl/documentacion/pos-autoservicio#primeros-pasos).
- Referencia detallada sobre [POSIntegrado](https://www.transbankdevelopers.cl/referencia/posintegrado).

# Información para contribuir y desarrollar este SDK

## **Pruebas**

```bash
npm test
```

Corre los tests unitarios y los de cada modelo (`tests/integrado` y `tests/autoservicio`) contra un POS simulado. `npm run test:bundle` corre los de cada modelo contra `dist`, así que requiere `npm run build`.

## **Ejemplo**

```bash
npm run dev
```

Compila el SDK y abre un menú para conectarse a un POS y enviar cada comando. El código está en [examples/index.ts](examples/index.ts).

## **Lint**

```bash
npm run lint
```

ESLint con tipos y Prettier. No admite comentarios `eslint-disable` ni configuración en línea, y falla con cualquier warning. Las líneas en blanco las controla la regla local `eslint-rules/separated-block-statements.cjs`.

El lint también protege la arquitectura con reglas locales:

- **Sin Node.js:** los comandos, los requests, las respuestas, los errores y el protocolo no usan `Buffer` ni `process`.
- **Capas:** cada carpeta de `src` solo puede importar las capas y los paquetes que declara `eslint-rules/layers.cjs`. Un archivo nuevo fuera de esas carpetas se agrega ahí.
- **Tiempo:** el SDK no lee la hora actual, y programa sus esperas con el reloj de la sesión, `src/link/clock.ts`. La única excepción es `src/pos.ts`, que usa un temporizador para relanzar los errores de los listeners.
- **Comentarios:** no se admiten; la intención se explica con nombres.

### Pruebas con un POS real

```bash
TBK_POS_PORT=/dev/cu.usbmodemXXXX TBK_POS_MODEL=integrado npm run test:hardware
```

Sin `TBK_POS_PORT` se omiten todas. Ninguna otra aplicación puede tener abierto el puerto.

| Variable | Uso |
|---|---|
| `TBK_POS_PORT` | ruta del puerto del POS (obligatoria) |
| `TBK_POS_MODEL` | `autoservicio` o `integrado` (obligatoria) |
| `TBK_POS_BAUD_RATE` | velocidad del puerto; por defecto 19200 en Autoservicio y 115200 en Integrado |
| `TBK_POS_SALE` | monto: habilita la venta, que hay que operar con una tarjeta de prueba |
| `TBK_POS_TICKET` | ticket de las ventas (por defecto `NODE01`, y `NODE02` en la multicódigo) |
| `TBK_POS_VOUCHER` | `0` para no pedir el voucher de las ventas |
| `TBK_POS_MULTI_CODE_SALE`, `TBK_POS_MULTI_CODE_COMMERCE` | monto y comercio: habilitan la venta multicódigo |
| `TBK_POS_REFUND` | en Integrado, el número de operación de la venta que se anula; en Autoservicio, cualquier valor anula la última venta |
| `TBK_POS_CLOSE_BATCH` | cualquier valor: ejecuta un cierre de lote real |
| `TBK_POS_SET_NORMAL_MODE` | cualquier valor: deja el POS Integrado en modo normal; corre al final, y después hay que volver a dejarlo en modo integrado a mano |
| `TBK_POS_INITIALIZATION` | cualquier valor: inicializa el POS Autoservicio, que se reinicia |
| `TBK_POS_DETAILS_PRINT` | cualquier valor: imprime el detalle de ventas en el POS Integrado |

Sin las variables opcionales también se cargan llaves en ambos modelos, y los totales de Integrado se imprimen en el POS. Para evitarlo, filtra por nombre con `-t`, por ejemplo `npm run test:hardware -- -t "poll"`.

## **Estándares generales**

- Para los commits nos basamos en las siguientes normas: https://github.com/angular/angular.js/blob/master/DEVELOPERS.md#commits 👀
- Usamos inglés para los nombres de rama y mensajes de commit 💬
- Todas las mezclas a master se hacen mediante Pull Request ⬇️
- Se pueden usar tokens como WIP en el subject de un commit, separando el token con `:`, por ejemplo -> "WIP: this is a useful commit message ✅
- Se asume que una rama de feature que no se encuentra mezclada no esta terminada⚠️
- El nombre de las ramas debe ir en minúsculas y las palabras se deben separar con `-` 🔤
- El nombre de las ramas debe comenzar con alguno de los short lead tokens definidos. Por ejemplo: feat/tokens-configurations 🌿

## **Short lead tokens**

`WIP` = En progreso

`feat` = Nuevos features

`fix` = Corrección de un bug

`docs` = Cambios solo de documentación

`style` = Cambios que no afectan el significado del código (espaciado, formateo de código, comillas faltantes, etc)

`refactor` = Un cambio en el código que no arregla un bug ni agrega una funcionalidad

`perf` = Cambio que mejora el rendimiento

`test` = Agregar test faltantes o los corrige

`chore` = Cambios en el build o herramientas auxiliares y librerías

## **Rules** 📖

1️⃣ - Si no se añaden test en el pull request, se debe añadir un video o gif mostrando que el cambio no afecta el funcionamiento.

2️⃣ - El pull request debe tener 2 o más aprobaciones para poder mezclarse.

3️⃣ - Si un commit revierte un commit anterior deberá comenzar con "revert:" seguido del mensaje del commit anterior.

## **Pull Request**

### Asunto ✉️

- Debe comenzar con el short lead token definido para la rama, seguido de : y una breve descripción del cambio.
- Usar un lenguaje imperativo y en tiempo presente: "change" no "changed" ni "changes".
- No usar mayúscula en el inicio.
- No usar punto al final.

### Descripción 📃

- Usar lenguaje imperativo y en tiempo presente.
- Detallar los cambios que agrega el PR.
- Todo PR debe incluir test, en caso de no contar con test, se debe incluir evidencias de que el cambio no afecta el funcionamiento.
- Se pueden usar gif o videos para complementar la descripción o evidenciar el funcionamiento.

## Generar una nueva versión (con deploy automático a NPM)

Para generar una nueva versión, se debe crear un PR (con un título "Prepare release X.Y.Z" con los valores que correspondan para `X`, `Y` y `Z`). Se debe seguir el estándar semver para determinar si se incrementa el valor de `X` (si hay cambios no retrocompatibles), `Y` (para mejoras retrocompatibles) o `Z` (si sólo hubo correcciones a bugs).

En ese PR deben incluirse los siguientes cambios:

1. Modificar el archivo `CHANGELOG.md` para incluir una nueva entrada (al comienzo) para `X.Y.Z` que explique en español los cambios **de cara al usuario del SDK**.
2. Modificar el archivo `package.json` y modificar la versión

Luego de obtener aprobación del pull request, debe mezclarse a master e inmediatamente generar un release en GitHub con el tag `vX.Y.Z`. En la descripción del release debes poner lo mismo que agregaste al changelog.

Posteriormente, se debe hacer el release en npm. Esto se hace de forma manual usando `npm publish`. Se debe estar logeado `npm login` con la cuenta de TransbankDevelopers
