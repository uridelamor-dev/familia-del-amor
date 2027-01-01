// Cómo van las nóminas, de un vistazo: el estado de cada empresa y mes, lo que hay que hacer y lo que se le pide a Nerea.
import test from "node:test";
import assert from "node:assert/strict";
import { cuadroNominas } from "../src/modules/rrhh/nominas-cuadro.js";
const E = ["A", "B"], D = ["12345678Z", "87654321X", "11111111H"];
const g = (empresa, periodo, n = 1, extra = {}) => ({ empresa, periodo, trabajadores: n, recibos: Array.from({ length: n }, (_, i) => ({ nif: D[i] || null, nombre: "P" + i, local: "L" })), resumen: [{}], avisos: [], ...extra });
const todas = (empresa, periodo, n) => Array.from({ length: n }, () => ({ empresa, periodo }));
const de = (r, periodo, empresa) => r.meses.find((m) => m.periodo === periodo).empresas.find((c) => c.empresa === empresa);
const ve = (d) => cuadroNominas({ hoy: "2027-01-12", empresas: E, ...d });

test("un mes sin nóminas entre otros que sí tienen, falta; antes del primero no se espera nada", () => {
  const r = ve({ resultados: [g("A", "2026-10"), g("A", "2026-12"), g("B", "2026-12")], reparto: { nuevos: [], enviadas: [...todas("A", "2026-10", 1), ...todas("A", "2026-12", 1), ...todas("B", "2026-12", 1)] } });
  assert.deepEqual([de(r, "2026-09", "A").estado, de(r, "2026-10", "A").estado, de(r, "2026-11", "A").estado, de(r, "2026-11", "B").estado, de(r, "2026-12", "B").estado], ["nada", "hecho", "falta", "nada", "hecho"]);
  assert.deepEqual(r.documentos.map((d) => d.k), ["A|2026-11|nominas"]);
});
test("el mes en curso no se reclama aunque otro lo tenga ya", () => {
  const r = ve({ resultados: [g("A", "2026-12"), g("B", "2026-12"), g("A", "2027-01")] });
  assert.equal(de(r, "2027-01", "B").estado, "nada"); assert.equal(r.documentos.length, 0);
});
test("cada empresa se para en su paso: confirmar, sin leer, por enviar, incompleta", () => {
  const pend = (id, empresa, periodo, confirmar, recibos = 3) => ({ id, admitePeriodo: confirmar, partes: [{ empresa, periodo, recibos, resumen: false }] });
  const r = ve({ resultados: [g("A", "2026-09", 30), g("A", "2026-10", 30), g("A", "2026-11", 2), g("B", "2026-10"), g("B", "2026-11"), g("B", "2026-12")],
    pendientes: [pend(8, "A", "2026-12", false), pend(9, "B", "2026-12", true, 1)], reparto: { nuevos: todas("B", "2026-11", 1), enviadas: todas("A", "2026-10", 30) } });
  assert.deepEqual([de(r, "2026-12", "A").estado, de(r, "2026-12", "B").estado, de(r, "2026-11", "B").estado, de(r, "2026-11", "A").estado, de(r, "2026-10", "A").estado, de(r, "2026-09", "A").estado], ["leer", "confirmar", "enviar", "pocas", "hecho", "sin_enviar"]);
  // Lo que ya está subido, aunque no se haya sabido leer, no se le vuelve a pedir a Nerea.
  assert.deepEqual(r.documentos.map((d) => d.k), ["A|2026-11|nominas"]);
  assert.deepEqual(r.tareas.map((t) => t.tipo), ["confirmar", "enviar", "faltan", "leer"]);
});
test("el resumen y la liquidación de vacaciones, solo del último mes", () => {
  const sin = { resumen: [] }, v = { avisos: ["Falta recibo de liquidación de vacaciones · 130,80 €", "otro"] };
  const r = ve({ resultados: [g("A", "2026-11", 1, sin), g("B", "2026-11", 1, v), g("A", "2026-12", 1, sin), g("B", "2026-12", 1, v)] });
  assert.deepEqual(r.documentos.map((d) => d.k), ["A|2026-12|resumen", "B|2026-12|vacaciones"]);
  assert.doesNotMatch(JSON.stringify(r), /130,80/, "sin importes: también lo ven Nerea y Silvia");
});
test("quien ficha y no tiene nómina sale solo cuando han llegado las de todas las empresas", () => {
  const j = (empresa, dni, x = {}) => ({ empresa, periodo: "2026-12", worker_id: 1, nombre: "N" + dni, dni, planificados: 5, fichados: 5, porValidar: 1, ...x });
  const jornadas = [j("A", D[0]), j("A", "00000000T"), j("A", null), j("B", D[1], { fichados: 0, porValidar: 0 })];
  const a = ve({ resultados: [g("A", "2026-12", 2), g("B", "2026-11"), g("B", "2026-12")], jornadas }), c = de(a, "2026-12", "A");
  assert.deepEqual(c.hilo, { conHorario: 3, fichan: 3, porValidar: 3, sinNomina: ["N00000000T"], sinDni: ["Nnull"], sinFichar: ["P1"] });
  assert.equal(a.tareas.find((t) => t.tipo === "sin_nomina").n, 1);
  const b = ve({ resultados: [g("A", "2026-12", 2), g("B", "2026-11")], jornadas });
  assert.equal(de(b, "2026-12", "A").hilo.sinNomina, undefined); assert.equal(b.tareas.some((t) => t.tipo === "sin_nomina"), false);
});
test("el banco solo viaja si se pide, y Viva la Pepa sale cuando hay algo suyo", () => {
  const r = [g("A", "2026-12", 2, { recibosCotejados: 1 }), g("Eventos", "2026-07")];
  assert.equal(de(ve({ resultados: r }), "2026-12", "A").cobradas, undefined);
  assert.deepEqual(de(ve({ resultados: r, bancos: true }), "2026-12", "A").cobradas, { vistas: 1, de: 2 });
  assert.equal(de(ve({ resultados: r }), "2026-12", "Eventos"), undefined); assert.equal(de(ve({ resultados: r }), "2026-07", "Eventos").estado, "hecho");
});
