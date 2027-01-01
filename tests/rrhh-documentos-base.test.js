import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { planReparto, nombreNomina } from "../src/modules/rrhh/nominas-repartir.js";
import { DOCUMENTOS_BASE } from "../src/modules/rrhh/documentos-base-textos.js";
const lee = (r) => readFileSync(new URL("../" + r, import.meta.url), "utf8");
const A = "12345678Z", B = "X1234567L";
const rec = (nif, archivoId, periodo, pagina = 1) => ({ nif, nombre: "N " + nif, archivoId, pagina, periodo, empresa: "E" });

test("cada recibo va a la única ficha con ese DNI exacto; por nombre, nunca", () => {
  const p = planReparto({ fichas: [{ id: 1, dni: "12345678-z" }, { id: 2, dni: "", nombre: "N " + B }], recibos: [rec(A, 9, "2026-01"), rec(B, 9, "2026-01", 2)] });
  assert.deepEqual(p.nuevos.map((n) => [n.worker_id, n.pagina]), [[1, 1]]);
  assert.equal(p.sinFicha.length, 1);
});
test("quien trabaja en dos locales recibe cada nómina en la ficha de su empresa", () => {
  const dos = [{ id: 1, dni: A, empresa: "X" }, { id: 2, dni: A, empresa: "Y" }], r = (e) => planReparto({ fichas: dos, recibos: [{ ...rec(A, 9, "2026-01"), empresa: e }] }).nuevos.map((n) => n.worker_id);
  assert.deepEqual([r("X"), r("Y"), r("Z")], [[1], [2], []]);
});
test("un DNI en dos fichas no se reparte a ninguna", () => {
  const p = planReparto({ fichas: [{ id: 1, dni: A }, { id: 2, dni: A }], recibos: [rec(A, 9, "2026-01")] });
  assert.equal(p.nuevos.length, 0); assert.match(p.sinFicha[0].motivo, /dos fichas/);
});
test("solo 2026 en adelante, y lo repartido no se repite", () => {
  const p = planReparto({ fichas: [{ id: 1, dni: A }], recibos: [rec(A, 1, "2025-12"), rec(A, 2, "2026-01"), rec(A, 3, "2026-02")], repartidos: new Set(["2:1"]) });
  assert.deepEqual([p.nuevos.map((n) => n.periodo), p.ya], [["2026-02"], 1]);
  assert.equal(nombreNomina("2026-03"), "Nómina Marzo 2026");
});
test("el visto bueno es de Dirección y de Nerea, y nada se reparte solo", () => {
  assert.match(lee("src/modules/rrhh/nominas-panel.js"), /protegido:accion=>protegido\(true,accion,true\)/);
  const s = lee("server.js");
  assert.doesNotMatch(s, /repartoNominas\.repartir|documentos-base\/.*repartir/);
});
test("los textos solo usan huecos que se saben rellenar", () => {
  for (const d of DOCUMENTOS_BASE) for (const [, k] of d.texto.matchAll(/\{(\w+)\}/g)) assert.ok(["empresa", "nif", "local", "nombre", "dni"].includes(k), d.clave + k);
  assert.match(DOCUMENTOS_BASE.find((d) => d.clave === "camaras").texto, /No graban sonido[\s\S]*30 días/);
});

test("el responsable es la empresa que le paga la nómina; sin nómina, la titular de su local", async () => {
  const js = lee("src/modules/rrhh/documentos-base.js"), i = js.indexOf("export function empresaDe"), f = js.slice(i, js.indexOf("\n}\n", i) + 2);
  const empresaDe = new Function(f.replace("export ", "") + ";return empresaDe")();
  const d = { porDni: new Map([[A, "Uriel"]]), porLocal: new Map([["Blanes", "SLU"]]), nifs: new Map([["Uriel", "1"], ["SLU", "2"]]) };
  assert.deepEqual(empresaDe({ dni: "12345678-z", local: "Blanes" }, d), { empresa: "Uriel", nif: "1" });
  assert.deepEqual(empresaDe({ dni: "", local: "Blanes" }, d), { empresa: "SLU", nif: "2" });
  assert.equal(empresaDe({ dni: A, local: "" }, d), null);
  assert.equal(empresaDe({ dni: "", local: "Otro" }, d), null);
});

test("la cuenta archivada con el mismo DNI no bloquea: las nóminas van a la ficha viva", () => {
  const p = planReparto({ fichas: [{ id: 1, dni: A, activo: 0 }, { id: 2, dni: A, activo: 1 }], recibos: [rec(A, 9, "2026-01")] });
  assert.deepEqual(p.nuevos.map((n) => n.worker_id), [2]);
});
