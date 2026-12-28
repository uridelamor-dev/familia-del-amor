// El personal según lo que se vende (28 dic 2026): la cuenta que decide si a un cuadrante le sobra gente.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
const leer = (f) => readFileSync(new URL("../" + f, import.meta.url), "utf8");
const { hpDia, hpSemana, hpHoras, hpRatos, hpEstado } = new Function(leer("public/panel/horarios-personal.js") + ";return { hpDia, hpSemana, hpHoras, hpRatos, hpEstado };")();
const base = { coste: 14, objetivo: 35, prev: { mediana: 1100, lo: 1000 } };

test("el tanto por ciento se mide sobre la venta sin IVA", () => {
  const d = hpDia({ ...base, min: 25 * 60 });          // 350 € de personal sobre 1.000 € sin IVA
  assert.equal(d.pct, 35); assert.equal(d.estado, "justo"); assert.equal(d.sobran, 0);
});
test("lo que se pasa se dice en horas, que es lo que se puede quitar del cuadrante", () => {
  const d = hpDia({ ...base, min: 30 * 60 });
  assert.equal(d.pct, 42); assert.equal(d.estado, "no"); assert.equal(d.sobran, 300);
  assert.equal(hpEstado(d), "sobran 5 h");
  assert.equal(d.falta, 1320);   // 420 € ÷ 35 % × 1,10
});
test("con el día ya cerrado manda lo vendido, y ahí no hay «justo»", () => {
  const d = hpDia({ ...base, min: 25 * 60, vendido: 2200 });
  assert.equal(d.real, true); assert.equal(d.pct, 18); assert.equal(d.estado, "ok");
});
test("sin gente, sin coste o sin ventas no se inventa nada", () => {
  assert.equal(hpDia({ ...base, min: 0 }), null);
  assert.equal(hpDia({ ...base, min: 600, coste: null }), null);
  assert.equal(hpDia({ ...base, min: 600, prev: { mediana: null } }), null);
  assert.equal(hpSemana([null, null], 35, 14), null);
});
test("la semana cuenta solo los días medidos y dice cuántos son", () => {
  const s = hpSemana([hpDia({ ...base, min: 30 * 60 }), null, hpDia({ ...base, min: 20 * 60 })], 35, 14);
  assert.equal(s.dias, 2); assert.equal(s.pct, 35); assert.equal(s.estado, "ok");
});
test("por horas: se señalan los ratos seguidos con dos o más personas y poca venta", () => {
  const horas = [{ hora: 12, parte: 0.4 }, { hora: 13, parte: 0.5 }, { hora: 16, parte: 0.05 }, { hora: 17, parte: 0.05 }];
  const h = hpHoras({ turnos: [[720, 1080], [720, 1080], [720, 780]], venta: 1100, horas, coste: 14, objetivo: 35 });
  assert.deepEqual(h.map((x) => x.personas), [3, 2, 2, 2, 2, 2]);
  assert.deepEqual(hpRatos(h, 14, 35).map((r) => [r.de, r.a, r.personas]), [[14, 18, 2]]);
  const sola = hpHoras({ turnos: [[720, 1080]], venta: 1100, horas, coste: 14, objetivo: 35 });
  assert.equal(hpRatos(sola, 14, 35).length, 0, "una persona sola siempre hace falta");
});
test("lo ve también el encargado, pero el coste solo lo cambia Dirección, y con ello no se toca el cuadrante", () => {
  const s = leer("server.js"), html = leer("public/panel/index.html");
  assert.match(s, /const FAC_ROLES = \["direccion", "rrhh", "encargado"\]/);
  assert.match(s, /app\.put\("\/api\/horarios\/facturacion", requireAuth\(\["direccion"\]\)/);
  assert.ok(html.indexOf("horarios-personal.js") < html.indexOf("horarios-cuadrante.js"));
  assert.doesNotMatch(leer("public/panel/horarios-personal.js"), /apiSend|fetch\(/);
});
test("el dinero solo sale al pulsar «€ Facturación»: el cuadrante queda limpio para planificar", () => {
  const c = leer("public/panel/horarios-cuadrante.js");
  assert.match(c, /money: false/); assert.match(c, /const hayVentas = \(\) => P\.money &&/); assert.match(c, /if \(!P\.money \|\| P\.facNo\) return;/);
});
