import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

// Dic 2026, decisión de Uriel: los trabajadores no eligen su disponibilidad desde Mi app.
test("Mi app no enseña ni carga «Mi disponibilidad»", () => {
  const html = readFileSync(new URL("../public/trabajadores.html", import.meta.url), "utf8");
  const js = readFileSync(new URL("../public/trabajadores.js", import.meta.url), "utf8");
  assert.doesNotMatch(html, /id="dispBloque"|Mi disponibilidad/);
  assert.doesNotMatch(js, /^\s*loadDisponibilidad\(\);/m);
});

test("y el servidor no deja cambiarla desde Mi app", () => {
  const s = readFileSync(new URL("../server.js", import.meta.url), "utf8");
  assert.match(s, /const DISPONIBILIDAD_EN_MI_APP = false;/);
  const i = s.indexOf('app.put("/api/mi-disponibilidad"');
  assert.match(s.slice(i, i + 400), /if \(!DISPONIBILIDAD_EN_MI_APP\) \{\s*\n\s*return res\.status\(403\)/);
  // Y se corta ANTES de pedir conexión a la base: si no, se quedaría una conexión colgada.
  assert.ok(s.indexOf("return res.status(403)", i) < s.indexOf("await pool.connect()", i));
});
