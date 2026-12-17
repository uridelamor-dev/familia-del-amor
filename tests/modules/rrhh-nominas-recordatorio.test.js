import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { documentosQueFaltan, textoRecordatorio, envioQueToca, mesAnterior } from "../../src/modules/rrhh/nominas-recordatorio.js";

const R = (empresa, periodo, extra = {}) => ({ empresa, periodo, recibos: [{}], resumen: true, avisos: [], ...extra });

describe("recordatorio de documentos de nóminas a Nerea", () => {
  test("toca el día 1 y el 5 a partir de las 10:00, y no otro día", () => {
    assert.equal(envioQueToca({ fecha: "2027-01-01", hora: "09:59:00" }), null);
    assert.equal(envioQueToca({ fecha: "2027-01-01", hora: "10:00:05" }), "dia1");
    assert.equal(envioQueToca({ fecha: "2027-01-05", hora: "18:00:00" }), "dia5");
    assert.equal(envioQueToca({ fecha: "2027-01-02", hora: "10:00:00" }), null);
    assert.equal(mesAnterior("2027-01-01"), "2026-12");
  });
  test("pide las nóminas que no han llegado, el resumen que falta y la liquidación de vacaciones", () => {
    const res = [R("A", "2026-10"), R("B", "2026-10"), R("C", "2026-10"),
      R("B", "2026-11", { resumen: [] }), R("C", "2026-11", { avisos: ["Falta recibo de liquidación de vacaciones · 130,80 €", "otro aviso"] })];
    assert.deepEqual(documentosQueFaltan(res, "2026-11"), [
      { empresa: "A", falta: ["las nóminas (recibos) de noviembre de 2026"] },
      { empresa: "B", falta: ["el resumen de costes por centro de trabajo"] },
      { empresa: "C", falta: ["el recibo de la liquidación de vacaciones (130,80 €)"] },
    ]);
  });
  test("con todo completo no falta nada (y entonces no se manda nada)", () => {
    assert.deepEqual(documentosQueFaltan([R("A", "2026-10"), R("A", "2026-11")], "2026-11"), []);
  });
  test("una empresa que dejó de tener nóminas hace tiempo no se pide", () => {
    assert.deepEqual(documentosQueFaltan([R("A", "2026-06")], "2026-11"), []);
  });
  test("el mensaje dice dónde mandarlo y explica el filtro", () => {
    const t = textoRecordatorio([{ empresa: "A", falta: ["x"] }], "2026-11");
    assert.match(t, /facturas@la-tapeta\.com/);
    assert.match(t, /filtro/);
    assert.match(textoRecordatorio([{ empresa: "A", falta: ["x"] }], "2026-11", { segundo: true }), /todavía faltan/);
  });
  test("se reserva antes de enviar y solo se escribe si falta algo", () => {
    const server = readFileSync(new URL("../../server.js", import.meta.url), "utf8");
    const f = server.slice(server.indexOf("async function nominasRecordatorioSiToca"), server.indexOf("// fin recordatorio nóminas"));
    assert.ok(f.indexOf("'enviando'") < f.indexOf("sendMensajeLibre("));
    assert.match(f, /if \(!faltas\.length\)/);
  });
});

import { textoConfirmacion } from "../../src/modules/rrhh/nominas-recordatorio.js";
test("la confirmación a Uriel cabe en dos líneas y dice lo que falta entre paréntesis", () => {
  const t = textoConfirmacion([{ empresa: "Pilar Ayllón Torres", falta: ["el resumen de costes por centro de trabajo"] },
    { empresa: "Del Amor Uriel SLU", falta: ["el recibo de la liquidación de vacaciones (130,80 €)"] }], "2026-11");
  assert.equal(t, "✅ Aviso de nóminas de noviembre de 2026 enviado a Nerea (falta Pilar Ayllón Torres: resumen por centro; Del Amor Uriel SLU: liquidación de vacaciones 130,80 €).");
  const largo = textoConfirmacion(Array.from({ length: 9 }, (_, i) => ({ empresa: "Empresa número " + i, falta: ["las nóminas (recibos) de x"] })), "2026-11");
  assert.ok(largo.length < 240 && /…\)\.$/.test(largo));
});
