import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

// «Quién hace qué» daba 500: la consulta del equipo pasaba el nombre del local a `local = ANY(?)`,
// que espera una lista. El resto de consultas de plantilla usan personasDe(local).
test("las capacidades piden el equipo con personasDe(local), no con el nombre suelto", () => {
  const src = readFileSync(new URL("../server.js", import.meta.url), "utf8");
  const ini = src.indexOf('app.get("/api/horarios/capacidades"');
  const tramo = src.slice(ini, src.indexOf("app.put(\"/api/horarios/capacidades", ini));
  assert.ok(ini > 0);
  assert.doesNotMatch(tramo, /ORDER BY nombre`, \[local\]\)/);
  assert.match(tramo, /ORDER BY nombre`, \[personasDe\(local\)\]\)/);
});
