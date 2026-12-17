import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { extractosQueFaltan, cuentasSinAlta, mensajeExtractos, mesAnterior, CUENTAS_ESPERADAS } from "../../src/modules/bancos/recordatorio.js";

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
  test("el mensaje nombra la cuenta, el mes y trae su enlace", () => {
    const f = extractosQueFaltan({ cuentas: [cuentas[0]], periodos: [], hoy: "2027-01-01", inicio: "2026-12-01" });
    const t = mensajeExtractos({ faltan: f, sinAlta: [], mes: "2026-12", base: "https://x/#bancos/subir?mes=2026-12" });
    assert.match(t, /diciembre de 2026/);
    assert.match(t, /Uriel Del Amor Ayllón\* · Sabadell/);
    assert.match(t, /&cuenta=1/);
  });
});
