import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { ARCHIVO_CTE, archivoCTE } from "../src/modules/messaging/bandeja-historial.js";
import { IDENTIDAD_CTE } from "../src/modules/messaging/contacto-conversacion.js";
// La lista tardaba de 6 a 11 s porque buscaba el último mensaje recorriéndolos todos por cada chat.
const rutas = readFileSync(new URL("../src/modules/messaging/conversaciones.js", import.meta.url), "utf8");
test("cada tabla se lee una vez: nada de buscar por fila entre todos los mensajes", () => {
  assert.doesNotMatch(ARCHIVO_CTE, /LATERAL\s*\(\s*SELECT/); assert.doesNotMatch(IDENTIDAD_CTE, /LATERAL/);
  for (const c of ["ultimo_evento", "internos", "fichas_chat"]) assert.match(ARCHIVO_CTE, new RegExp(`${c} AS MATERIALIZED`));
  for (const c of ["fichas_unicas", "telefonos"]) assert.match(IDENTIDAD_CTE, new RegExp(`${c} AS MATERIALIZED`));
});
test("abrir un chat solo lee los mensajes de ese chat; solo la lista los lee todos", () => {
  assert.equal(archivoCTE("$1").match(/=\$1::text UNION SELECT \$1::text/g).length, 2);
  assert.equal(rutas.match(/\$\{ARCHIVO_CTE\}/g).length, 1);
});
