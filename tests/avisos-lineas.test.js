import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
// La campana: una línea por tema, «Hoy» solo lo que corre, y a Dirección solo lo grave.
const leer = (f) => readFileSync(new URL(`../public/panel/${f}`, import.meta.url), "utf8");
const lineas = new Function(`${leer("avisos.js")};return lineasAvisos;`)();
const n = (k, x) => Array.from({ length: k }, (_, i) => ({ id: x.fuente + i, sev: "imp", dias: 0, titulo: "x", view: "v", ...x }));
const quien = { contabilidad: "Silvia", rrhh: "Nerea", marketing: "Laura" };
const reales = [...n(221, { fuente: "facturas", dias: 61 }), ...n(6, { fuente: "facturas", duplicado: true, dias: 9 }), ...n(136, { fuente: "pendientes", dias: 131 }), ...n(50, { fuente: "rrhh", dias: 61 }),
  ...n(21, { fuente: "candidaturas", sev: "info", dias: 122 }), ...n(15, { fuente: "mantenimiento", dias: 9 }), ...n(40, { fuente: "clientes", dias: 4 }), ...n(12, { fuente: "clientes", dias: 0 })];

test("487 papeles son unas pocas líneas, y para Dirección hoy solo corre lo grave", () => {
  const l = lineas(reales, "direccion", { quien });
  assert.deepEqual(l.filter((x) => x.hoy).map((x) => x.titulo), ["40 clientes esperan desde ayer o antes"]);
  assert.match(l[0].detalle, /^Laura · desde hace 4 días$/);
  assert.equal(l.length, 8);
  assert.equal(l.reduce((s, x) => s + x.avisos.length, 0), reales.length, "ningún aviso se pierde al juntar");
  assert.match(l.find((x) => /^221 /.test(x.titulo)).detalle, /^Silvia/);
});
test("a quien lo lleva le sale hoy lo suyo; los montones, cuando pueda", () => {
  const silvia = lineas(reales.filter((a) => ["facturas", "pendientes"].includes(a.fuente)), "contabilidad", { quien });
  assert.deepEqual(silvia.filter((x) => x.hoy).map((x) => x.titulo), ["6 facturas que pueden estar repetidas"]);
  assert.deepEqual(silvia.filter((x) => !x.hoy).map((x) => x.titulo).sort(), ["136 documentos sin empresa ni local", "221 facturas por revisar"]);
  const laura = lineas([...n(1, { fuente: "clientes", queja: true, sev: "crit" }), ...n(3, { fuente: "clientes" })], "marketing");
  assert.deepEqual(laura.map((x) => [x.titulo, x.hoy, x.crit]), [["1 queja de una visita", true, true], ["3 clientes esperan respuesta", true, false]]);
});
test("Dirección: queja de más de un día, avería de dos semanas y reseña mala de tres días", () => {
  const h = (x) => lineas(n(1, x), "direccion", { quien })[0].hoy;
  assert.deepEqual([h({ fuente: "clientes", queja: true, dias: 0 }), h({ fuente: "clientes", queja: true, dias: 1 })], [false, true]);
  assert.deepEqual([h({ fuente: "mantenimiento", dias: 13 }), h({ fuente: "mantenimiento", dias: 14 }), h({ fuente: "mantenimiento", sev: "crit" })], [false, true, true]);
  assert.deepEqual([h({ fuente: "reviews", dias: 3 }), h({ fuente: "reviews", sev: "info", dias: 60 })], [true, false]);
});
test("WhatsApp caído va primero y en su línea; el montón solo avisa si crece", () => {
  const l = lineas([...reales, ...n(1, { fuente: "whatsapp", sev: "crit", titulo: "WhatsApp está desconectado" })], "direccion", { quien, crece: { ahora: 363, antes: 320 } });
  assert.equal(l[0].titulo, "WhatsApp está desconectado"); assert.ok(l.some((x) => x.hoy && /crecen: 363, 43 más/.test(x.titulo)));
  for (const crece of [{ ahora: 363, antes: 380 }, { ahora: 363, antes: 358 }, { ahora: 363, antes: 0 }, null]) assert.ok(!lineas(reales, "direccion", { quien, crece }).some((x) => /crecen/.test(x.titulo)));
  assert.ok(!lineas(reales, "contabilidad", { crece: { ahora: 363, antes: 320 } }).some((x) => /crecen/.test(x.titulo)));
});
test("el número rojo cuenta las líneas de hoy, no los papeles", () => {
  assert.match(leer("app.js"), /avisosDeHoy\(\) \? `<span class="n">\$\{avisosDeHoy\(\)\}/);
  assert.doesNotMatch(leer("app.js"), /class="n">\$\{AVISOS_RR\.length\}/);
});
