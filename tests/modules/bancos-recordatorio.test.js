import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { extractosQueFaltan, cuentasSinAlta, mensajeExtractos, mesAnterior, diasDeAviso, CUENTAS_ESPERADAS } from "../../src/modules/bancos/recordatorio.js";

const cuentas = [
  { id: 1, empresa: "Uriel Del Amor Ayllón", banco: "Sabadell", ultimos4: "0150" },
  { id: 2, empresa: "Mateu Del Amor Salinas", banco: "BBVA", ultimos4: "2994" },
];

describe("recordatorio de extractos a Silvia", () => {
  test("el día 1 pide el mes anterior, no el que acaba de empezar", () => {
    assert.equal(mesAnterior("2027-01-01"), "2026-12");
    const periodos = [{ cuenta_id: 1, desde: "2026-11-01", hasta: "2026-11-30" }, { cuenta_id: 2, desde: "2026-11-01", hasta: "2026-12-31" }];
    const f = extractosQueFaltan({ cuentas, periodos, hoy: "2027-01-01", inicio: "2026-11-01" });
    assert.equal(f.length, 1);
    assert.equal(f[0].cuenta.id, 1);
    assert.deepEqual(f[0].huecos.map((h) => [h.desde, h.hasta]), [["2026-12-01", "2026-12-31"]]);
  });
  test("también pide huecos más antiguos que sigan abiertos", () => {
    const f = extractosQueFaltan({ cuentas, periodos: [{ cuenta_id: 2, desde: "2026-11-01", hasta: "2026-11-30" }], hoy: "2027-01-01", inicio: "2026-10-01" });
    const mateu = f.find((x) => x.cuenta.id === 2);
    assert.deepEqual(mateu.huecos.map((h) => [h.desde, h.hasta]), [["2026-10-01", "2026-10-31"], ["2026-12-01", "2026-12-31"]]);
  });
  test("las cuentas que faltan dar de alta se piden también", () => {
    const sin = cuentasSinAlta([{ empresa: "Uriel Del Amor Ayllón", banco: "Sabadell" }, { empresa: "Del Amor Uriel SLU", banco: "Caixabank" }]);
    assert.equal(sin.length, CUENTAS_ESPERADAS.length - 2);
    assert.ok(sin.some((e) => e.titular === "Pilar Ayllón Torres" && e.banco === "Santander"));
  });
  test("si no falta nada, no se manda nada", () => {
    assert.equal(mensajeExtractos({ faltan: [], sinAlta: [], mes: "2026-12", base: "x" }), null);
  });
  test("un solo enlace, una línea por cuenta y solo explica lo que no es el mes entero", () => {
    const periodos = [{ cuenta_id: 2, desde: "2026-11-01", hasta: "2026-11-30" }, { cuenta_id: 2, desde: "2026-12-01", hasta: "2026-12-30" }];
    const f = extractosQueFaltan({ cuentas, periodos: [...periodos, { cuenta_id: 1, desde: "2026-11-01", hasta: "2026-11-30" }], hoy: "2027-01-04", inicio: "2026-11-01" });
    const t = mensajeExtractos({ faltan: f, sinAlta: [{ banco: "Santander", corto: "Pili" }], mes: "2026-12", base: "https://x/#bancos/subir?mes=2026-12" });
    assert.match(t, /cerrar \*diciembre de 2026\*/);
    assert.match(t, /\*Uriel Del Amor Ayllón\*\n• Sabadell 0150\n/);
    assert.match(t, /• BBVA 2994\n/);
    assert.match(t, /• Santander de Pili/);
    assert.equal(t.match(/https:/g).length, 1); assert.doesNotMatch(t, /avisa a Uriel/);
  });
  test("un hueco de otro mes se dice por su nombre", () => {
    const f = extractosQueFaltan({ cuentas: [cuentas[1]], periodos: [{ cuenta_id: 2, desde: "2026-11-02", hasta: "2026-11-30" }], hoy: "2027-01-04", inicio: "2026-11-01" });
    assert.match(mensajeExtractos({ faltan: f, sinAlta: [], mes: "2026-12", base: "x" }), /BBVA 2994: noviembre y diciembre/);
  });
  test("se avisa el primer día laborable y se repite cuatro días después", () => {
    assert.deepEqual(diasDeAviso("2027-01", ["2027-01-01", "2027-01-06"]), ["2027-01-04", "2027-01-08"]);
    assert.deepEqual(diasDeAviso("2026-12"), ["2026-12-01", "2026-12-07"]);
  });
});
