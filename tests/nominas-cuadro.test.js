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
const j = (empresa, dni, x = {}) => ({ empresa, periodo: "2026-12", worker_id: 1, nombre: "N" + dni, local: "L", dni, planificados: 5, fichados: 5, porValidar: 0, ...x });
const fichas = D.map((dni, i) => ({ id: i + 10, nombre: "F" + i, local: "L", dni, activo: 1 }));
const mes = (r, p = "2026-12") => r.meses.find((m) => m.periodo === p), dice = (r, p) => Object.fromEntries(mes(r, p).personas.map((x) => [x.nombre, [x.estado, x.paso, x.dice]]));
const con = (g, i) => { Object.assign(g.recibos[i], { archivoId: 7, pagina: i + 1 }); return g; };
test("quien ficha y no tiene nómina sale solo cuando han llegado las de todas las empresas", () => {
  const jornadas = [j("A", D[0], { porValidar: 1 }), j("A", "00000000T"), j("A", null, { worker_id: 5 })];
  const a = ve({ resultados: [g("A", "2026-12", 2), g("B", "2026-11"), g("B", "2026-12")], jornadas, fichas });
  assert.deepEqual(dice(a).N00000000T, ["mal", 2, "Ha fichado y no tiene nómina"]);
  assert.deepEqual(dice(a).Nnull, ["mal", 2, "Su ficha no tiene DNI: no se puede buscar su nómina"]);
  assert.ok(a.tareas.find((t) => t.tipo === "personas").n >= 2);
  const b = ve({ resultados: [g("A", "2026-12", 2), g("B", "2026-11")], jornadas, fichas });
  assert.deepEqual(dice(b).N00000000T, ["espera", 2, "Su nómina aún no ha llegado"]);
});
test("el hilo de una persona se para en lo primero que hay que arreglar, y acaba en «Completo»", () => {
  const A = con(con(con(g("A", "2026-12", 3), 0), 1), 2), rep = (...n) => n.map((i) => ({ empresa: "A", periodo: "2026-12", archivo: "7", pagina: i + 1 }));
  const cobros = new Map([["A|2026-12", { estado: "falta", personas: new Map([[D[0], "nombre"]]), remesas: 0 }]]);
  const r = cuadroNominas({ hoy: "2027-01-12", empresas: ["A"], resultados: [A], fichas: fichas.slice(0, 2), reparto: { nuevos: rep(1), enviadas: rep(0) }, cobros, jornadas: D.map((d) => j("A", d)) });
  assert.deepEqual(dice(r), { P2: ["mal", 3, "No se le puede enviar: no hay una ficha activa con su DNI"], F1: ["aviso", 3, "Por enviar"], F0: ["bien", 5, "Completo"] });
  assert.deepEqual(mes(r).pasos, { horario: 3, fichado: 3, porValidar: 0, nomina: 3, enviada: 1, cobrada: 1, pendientes: 2 });
});
test("quien trabaja en un local y cobra de otra sociedad es una sola línea", () => {
  const r = ve({ resultados: [con(g("A", "2026-12"), 0), g("B", "2026-12", 0)], jornadas: [j("B", D[0])], fichas });
  assert.deepEqual(mes(r).personas.map((x) => [x.nombre, x.empresa, x.fichado]), [["F0", "A", 5]]);
});
test("se avisa de quien tenía nómina y ya no, salvo que esté de baja", () => {
  const sin = (f) => ve({ resultados: [g("A", "2026-11", 2), g("A", "2026-12", 1)], fichas: f });
  assert.equal(dice(sin(fichas)).F1[2], "El mes pasado tenía nómina y este no");
  assert.equal(dice(sin(fichas.map((f) => ({ ...f, fecha_baja: "2026-12-10" })))).F1, undefined);
});
test("antes de enviar se avisa de quien cobra muy distinto, del que empieza y del recibo en blanco, sin decir cuánto", () => {
  const con3 = (p, v) => { const x = g("A", p, v.length); x.recibos = v.map((l, i) => ({ ...x.recibos[i], liquido: l, archivoId: 9, pagina: i + 1, ...(l === 0 ? { enBlanco: true } : {}) })); return x; };
  const r = ve({ resultados: [con3("2026-10", [100000, 100000]), con3("2026-11", [100000, 100000]), con3("2026-12", [125000, 0, 90000])], fichas, reparto: { enviadas: [], nuevos: [1, 2, 3].map((pagina) => ({ empresa: "A", periodo: "2026-12", archivo: 9, pagina })) } });
  assert.deepEqual(r.avisos, { "9:1": "sube", "9:2": "blanco", "9:3": "primera" });
  assert.doesNotMatch(JSON.stringify(mes(r).personas), /125000|90000/);
});
test("sin bancos no viaja nada del banco, y Viva la Pepa sale cuando hay algo suyo", () => {
  const r = [g("A", "2026-12", 2), g("Eventos", "2026-07")];
  assert.equal(de(ve({ resultados: r }), "2026-12", "A").cobro, undefined);
  assert.equal(de(ve({ resultados: r }), "2026-12", "Eventos"), undefined); assert.equal(de(ve({ resultados: r }), "2026-07", "Eventos").estado, "hecho");
});
