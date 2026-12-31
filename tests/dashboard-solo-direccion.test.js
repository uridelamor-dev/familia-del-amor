// «Los encargados no deben ver nunca el dashboard» (Uriel, 31 dic 2026).
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { modulosEfectivos, moduloDeRuta } from "../src/modules/usuarios/permisos.js";
const lee = (p) => fs.readFileSync(new URL("../" + p, import.meta.url), "utf8"), s = lee("server.js"), a = lee("public/panel/app.js");
test("solo Dirección tiene el Dashboard, aunque a otro se le marcara a mano", () => {
  for (const rol of ["encargado", "contabilidad", "marketing", "rrhh", "trabajador"]) { assert.ok(!modulosEfectivos(rol, null).includes("dashboard")); assert.ok(!modulosEfectivos(rol, ["dashboard", "reservas"]).includes("dashboard")); }
  assert.ok(modulosEfectivos("direccion", null).includes("dashboard"));
});
test("y sus datos tampoco se dan por la API", () => {
  for (const r of ["", "/hoy", "/periodo"]) assert.ok(s.includes(`app.get("/api/dashboard${r}", requireAuth(["direccion"])`), r);
  assert.equal(moduloDeRuta("/api/dashboard/lo-que-sea"), "dashboard");
  assert.match(a, /\["dashboard", "Dashboard", "dash", \["direccion"\]\]/);
});
test("cambiar el PIN lo cambia en todas las fichas de esa persona", () => {
  assert.equal(s.match(/WHERE id = ANY\(\?\)`,\s*\[await bcrypt\.hash\([^\n]+ficMismaPersona\(/g).length, 2);
});
