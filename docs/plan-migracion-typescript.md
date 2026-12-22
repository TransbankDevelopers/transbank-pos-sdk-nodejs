# Plan: migración del SDK POS Node.js a TypeScript

Estado: propuesta. Fecha: 2026-12-11. Tarjeta: TBK-175.

## 1. Objetivo

- Migrar el SDK de JavaScript a TypeScript con una arquitectura en tres capas: serial, protocolo *sans-IO* y aplicación.
- Usar los e2e del comportamiento esperado como especificación: primero caracterizan el SDK actual, después guían la reescritura.
- Actualizar a Node.js 24 y a las últimas versiones de las dependencias.
- Aplicar el lint por fases de las tarjetas del Sistema de validación 2.0 (TBK-587, 588, 589, 590, 591, 598 y 615) y las reglas de formato del agente web 2 (`transbank-pos-sdk-web-agent2`).

## 2. Modelo de ramas

```mermaid
flowchart LR
    develop -- "rama base" --> TS["feat/migrate-to-typescript"]
    TS -- "una rama por fase" --> F["test/characterize-*, chore/*, feat/*"]
    F -- "PR revisado por el equipo" --> TS
    develop -. "merge periódico" .-> TS
    TS -- "PR final" --> develop
```

- `feat/migrate-to-typescript` sale de `develop` actualizado (`5789f9d`) y es la rama de integración.
- Cada fase, o cada parte de una fase, va en una rama propia con PR hacia `feat/migrate-to-typescript`.
- `develop` se mezcla en la rama de integración al menos una vez por semana para no acumular conflictos.
- Cuando la rama de integración pasa todos los criterios, un PR final la mezcla en `develop`.
- Ningún PR rompe `npm test` en la rama de integración.

## 3. Estado actual

| Aspecto | SDK Node.js (develop) | Objetivo |
|---|---|---|
| Lenguaje | JavaScript CommonJS, bundle con webpack | TypeScript estricto |
| Node.js | `engines >= 20`, release con Node 20 | `engines >= 24` |
| Capas | `PosBase` mezcla puerto, tramas, ACK y parseo | serial, protocolo *sans-IO*, aplicación |
| Concurrencia | flag `waiting` compartido | un comando a la vez por diseño |
| E2E | 50 tests en 15 suites, `SerialPortMock` con pausas fijas | ~190 tests sobre un simulador sin pausas |
| Lint y formato | Prettier (`tabWidth: 4`), sin ESLint | ESLint con tipos, Prettier y reglas de arquitectura como test |
| CI | solo publicación a npm | lint, typecheck, tests y build en cada PR |
| Consumidores | `transbank-pos-sdk-web-agent2` (`POSIntegrado`) | los mismos |

## 4. Reglas para todas las fases

- **Test primero:** se escribe o porta el test, después la implementación mínima.
- **Un PR por fase o por parte de fase**, revisado por el equipo, chico y con un solo propósito.
- **Sin pausas fijas** en tests: el simulador espera bytes concretos, no `sleep`.
- **Validación en POS real** para cada comando (`TBK_POS_PORT`, `TBK_POS_MODEL`).
- **Salida de cada PR:** `npm run lint`, `npm run typecheck`, `npm test` y `npm run build` en verde.

## 5. Fases

### Fase 0: rama de integración y CI

- **Entrega:** `feat/migrate-to-typescript` en el remoto y un workflow de CI que corre `npm ci`, tests y build en cada PR hacia esa rama y hacia `develop`.
- **Por qué primero:** hoy ningún PR ejecuta tests; sin CI la revisión del equipo no tiene red.
- **Salida:** el PR del workflow muestra los 50 tests actuales en verde.

### Fase 1: caracterización con los e2e del comportamiento esperado

Objetivo: fijar el comportamiento actual del SDK JS antes de tocar el código, usando los casos del comportamiento esperado como lista de verificación.

1. **Simulador.** Un `PosSimulator` sobre `SerialPortMock` con `expectCommand`, `expectAck`, `expectNack`, `sendAck`, `sendNack`, `sendResponse` (LRC por modelo), `sendBytes`, `assertNoMoreWrites`. Reemplaza las esperas con `sleep` de `mockPos.js`.
2. **Fixtures.** Tramas reales de los firmwares IM30 1.13.x, Integrado I25.0A0 e I26.4A1 en `tests/support/fixtures.js`.
3. **Un spec por grupo de comandos** en `tests/characterization/`:

| Spec | Casos |
|---|---|
| `autoservicio/core.spec.js` | 11 |
| `autoservicio/loadKeys.spec.js` | 12 |
| `autoservicio/initializationResponse.spec.js` | 7 |
| `autoservicio/sale.spec.js` | 17 |
| `autoservicio/lastSale.spec.js` | 8 |
| `autoservicio/multicodeSale.spec.js` | 12 |
| `autoservicio/close.spec.js` | 8 |
| `autoservicio/retry.spec.js` | 11 |
| `integrado/core.spec.js` | 12 |
| `integrado/loadKeys.spec.js` | 10 |
| `integrado/sale.spec.js` | 26 |
| `integrado/multicodeSale.spec.js` | 19 |
| `integrado/refund.spec.js` | 9 |
| `integrado/totals.spec.js` | 9 |
| `integrado/details.spec.js` | 17 |
| `integrado/close.spec.js` | 6 |
| `tests/hardware/pos.hardware.js` (se omite sin `TBK_POS_PORT`) | 23 |

4. **Cómo caracterizar.** Cada caso se adapta a la API JS actual. Si el SDK JS ya cumple, el test queda verde. Si no cumple, el test se escribe con el comportamiento esperado y se marca `it.failing`, y la divergencia se registra en `docs/divergencias.md`. Divergencias esperadas:

| Comportamiento esperado | SDK JS actual (a confirmar con el test) |
|---|---|
| Trama con LRC inválido → NACK y sigue esperando | no valida el LRC de la respuesta |
| `0900` se publica sin ACK, también con LRC inválido | por confirmar |
| Tramas fragmentadas, concatenadas o con bytes antes del `STX` | depende del parser `InterByteTimeout` |
| Correlación por código de función | toma la primera trama |
| Reenvío ante NACK; sin reenvío de Sale/Refund/Init por falta de ACK | sin reenvíos |
| Falta de ACK: reenvía si es repetible y si no espera hasta el timeout del comando | rechaza la promesa al vencer `ackTimeout` |
| Timeout del comando, 150 s por defecto | por confirmar |
| Detalle: termina en la primera trama sin autorización, absorbe la segunda | espera dos vacías seguidas |
| Un comando a la vez | flag `waiting` |
| Puerto cerrado durante un comando → error | por confirmar |

- **Salida:** todos los casos escritos, en verde o como `it.failing` documentado. Sin cambios en `src/`.

### Fase 2: Node.js 24 y dependencias

- `engines.node >= 24`, `.nvmrc` con 24, CI y `release.yml` en Node 24 y con acciones fijadas por SHA, como el agente web 2.
- Actualizar `serialport`, `@serialport/*`, `jest` y el resto a su última versión. Quitar `@babel/runtime` si no se usa y reemplazar `lrc-calculator` por `src/helpers/lrc.js`, una implementación propia del LRC con los mismos bytes de salida.
- Los tests de caracterización protegen el cambio: el resultado debe ser idéntico al de la fase 1.
- **Impacto:** subir `engines` a 24 rompe a consumidores con Node 20 o 22; se publica en la versión mayor de la fase 9.

### Fase 3: TypeScript, lint y formato

- `typescript` y `tsconfig.json` con `strict`, `noUncheckedIndexedAccess`, `exactOptionalPropertyTypes` y `verbatimModuleSyntax`. Build con `tsc` a `dist/` (ESM y CJS si el equipo lo pide) y tipos `.d.ts`. Se elimina webpack.
- Migración de tests a TypeScript.
- **Formato (agente web 2):** `.prettierrc.json` del agente web 2 (`printWidth: 100`, `tabWidth: 2`, `semi`, `trailingComma: none`, comillas dobles) y `eslint-plugin-prettier`. La regla local `separated-block-statements` y `lines-between-class-members` se copian a `eslint-rules/`.
- **Lint del Sistema de validación 2.0.** Como el código es nuevo, las reglas se activan desde el inicio y no por etapas:

| Tarjeta | Qué se aplica en este SDK |
|---|---|
| TBK-587 fase 1 | lint con tipos (`projectService`), promesas, `switch` exhaustivo, `eqeqeq`, `no-console`, `preserve-caught-error`, `noInlineConfig` y las 51 reglas sin observaciones |
| TBK-615 ajuste | sin `no-await-in-loop`, `ban-ts-comment`, `--max-warnings 0`, overrides solo por tipo de archivo |
| TBK-588 fase 2 | sin `any` ni aserciones inseguras en `src`; las tramas del POS se validan al parsear |
| TBK-590 fase 4 | `strict-boolean-expressions`, `no-unnecessary-condition` y `noUncheckedIndexedAccess` |
| TBK-591 fase 5 | tipado seguro en tests, `eslint-plugin-jest` (o `@vitest/eslint-plugin`), `eslint-plugin-unicorn` |
| TBK-589 fase 3 | zonas de capas con `import-x/no-restricted-paths` (fase 7 de este plan) |
| TBK-598 fase 6 | transporte, reloj y logger inyectados; tests sin `jest.mock`, `spyOn` ni fake timers globales |

- **Salida:** `npm run lint` y `npm run typecheck` en verde sobre el código y los tests migrados.

### Fase 4: capa de protocolo *sans-IO*

- `src/link/protocol/frame.ts`: trama de comando (a partir de `src/helpers/lrc.js`) y LRC de respuesta por modelo.
- `src/link/protocol/decoder.ts`: máquina de estados `Idle → Payload → Lrc`, descarte sobre 64 KiB.
- `src/link/protocol/index.ts`: ACK/NACK automáticos, `0900`, reenvíos y temporizador del ACK pedido como acción.
- Sin `serialport`, `node:` ni timers. Tests unitarios y de propiedades (`fast-check`, dependencia nueva).

### Fase 5: capa serial y sesión

- `src/link/transport`: dueña del puerto, lectura continua y escritura a demanda. Único módulo que importa `serialport`. Interfaz `Transport` para inyectar un dúplex en tests.
- `src/link/index.ts`: sesión que une protocolo y transporte y publica eventos (`EventEmitter` tipado o `EventTarget`).
- Diagnóstico por niveles, con un logger inyectable y silencioso por defecto.

### Fase 6: capa de aplicación por comando

- `client` (políticas de espera), `request` (monto y ticket), `response` (campos por posición, `ResponseCode`, `Voucher`, `Installments`, fechas), `intermediates` (eventos).
- Un PR por comando o grupo, en este orden: Autoservicio (Poll e Initialization, LoadKeys, InitializationResponse, Sale, LastSale, MultiCodeSale, Close) y luego Integrado (Poll, SetNormalMode y LoadKeys, Sale y LastSale, MultiCode, Refund, Totals, Details, Close).
- Cada PR quita el `it.failing` de los casos que corrige y actualiza `docs/divergencias.md`.
- Cada comando se valida en el POS real antes de cerrar su PR.

### Fase 7: arquitectura como regla

- `import-x/no-restricted-paths` (TBK-589): `protocol` no importa `transport`, `serialport` ni `node:`; `transport` no conoce `protocol`; `response` no depende de un modelo; los modelos solo exportan `Pos`, requests y responses.
- Test de arquitectura, incluido "sin comentarios de línea".
- `no-restricted-properties` para `setTimeout` como pausa fija fuera de la sesión, y `Date.now` en protocolo y respuestas.

### Fase 8: API pública y compatibilidad

- API nueva con tipos, idiomática de TypeScript.
- Decisión pendiente (sección 6): mantener o no la API v4 (`POSIntegrado`, `POSAutoservicio`, callbacks, eventos actuales) como fachada sobre la nueva.
- Verificar el agente web 2 contra la versión nueva antes del PR final.

### Fase 9: documentación y cierre

- README: instalación, transpilar, lint, tests, Prettier y POS real (criterios de TBK-175). `docs/architecture.md` y `docs/api.md`.
- `CHANGELOG.md`, versión `5.0.0` y guía de migración desde v4.
- PR final de `feat/migrate-to-typescript` a `develop`.

## 6. Decisiones pendientes

| Decisión | Opciones | Bloquea |
|---|---|---|
| API pública | A: API nueva tipada y fachada v4 compatible. B: solo API nueva, versión mayor con guía de migración. C: misma API v4 con tipos | fase 6 en adelante |
| Comportamientos esperados que cambian el SDK JS (NACK, reenvíos, correlación, detalle) | adoptarlos todos o solo los que no cambian resultados para el consumidor | fase 6 |
| Runner de tests | Jest 30 (actual) o Vitest (agente web 2) | fase 3 |
| Formato del módulo | solo CJS, solo ESM o ambos | fase 3 |
| Dependencias nuevas | `typescript-eslint`, `eslint-plugin-prettier`, `eslint-plugin-import-x`, `eslint-plugin-jest`, `eslint-plugin-unicorn`, `fast-check` | fases 3, 4 y 7; requieren aprobación del equipo |
| Ancho de indentación | 4 espacios (`.prettierrc` actual) o 2 (agente web 2) | fase 3; este plan propone 2 |

## 7. Criterios de cierre (TBK-175)

- Compila en TypeScript sin errores.
- Serial, protocolo, parseo y negocio separados y probados de forma independiente.
- E2E de Autoservicio e Integrado sin `it.failing` pendientes o con cada excepción aprobada.
- Eventos para datos del puerto y mensajes intermedios.
- Lint sin errores ni warnings, Prettier configurado, README actualizado.
- Comandos validados en un POS real de cada modelo.
