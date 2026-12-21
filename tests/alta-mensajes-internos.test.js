import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
// Dic 2026: a las 23:30 el enlace del alta de Sara Batlle no salió. De 22:00 a 9:00 solo salen los
// mensajes internos (horario-silencio.js), y los del alta no iban marcados. A un trabajador se le
// escribe como equipo: estos mensajes salen a cualquier hora.
test("el enlace de confirmación del alta y el acceso de bienvenida van como internos", () => {
  const conf = readFileSync(new URL("../src/modules/rrhh/confirmacion-alta.js", import.meta.url), "utf8");
  const acc = readFileSync(new URL("../src/modules/rrhh/acceso-bienvenida.js", import.meta.url), "utf8");
  assert.match(conf, /confirmar-alta\.html#\$\{token\}[^`]*`,\{interno:true/);
  assert.match(acc, /\{tipoMensaje:'rrhh_acceso_inicial',interno:true\}/);
});
