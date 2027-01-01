import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { textoDocumentos, envioQueToca, mesAnterior } from "../../src/modules/rrhh/nominas-recordatorio.js";

describe("recordatorio de documentos de nóminas a Nerea", () => {
  test("toca el día 1 y el 5 a partir de las 10:00, y no otro día", () => {
    assert.equal(envioQueToca({ fecha: "2027-01-01", hora: "09:59:00" }), null);
    assert.equal(envioQueToca({ fecha: "2027-01-01", hora: "10:00:05" }), "dia1");
    assert.equal(envioQueToca({ fecha: "2027-01-05", hora: "18:00:00" }), "dia5");
    assert.equal(envioQueToca({ fecha: "2027-01-02", hora: "10:00:00" }), null);
    assert.equal(mesAnterior("2027-01-01"), "2026-12");
  });
  test("el mensaje es corto y lleva al mismo enlace de los lunes", () => {
    assert.equal(textoDocumentos("Nerea", 4), "Nerea, faltan 4 documentos de las nóminas:\nhttps://familiadelamor.org/pendientes/");
    assert.match(textoDocumentos("Nerea", 1), /^Nerea, falta 1 documento de las nóminas:/);
    assert.match(textoDocumentos("Nerea", 2, { segundo: true }), /todavía faltan 2/);
  });
  test("si cae en lunes no recibe dos mensajes: basta el de los lunes", () => {
    const server = readFileSync(new URL("../../server.js", import.meta.url), "utf8");
    const f = server.slice(server.indexOf("async function nominasRecordatorioSiToca"), server.indexOf("// fin recordatorio nóminas"));
    assert.ok(f.indexOf("'con_lunes'") > 0 && f.indexOf("'con_lunes'") < f.indexOf("sendMensajeLibre("));
    assert.match(server, /cuantas: async \(\) => .*nominasDocumentos\(\)/);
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
  const t = textoConfirmacion([{ empresa: "Pilar Ayllón Torres", tipo: "resumen", periodo: "2026-11" }, { empresa: "Del Amor Uriel SLU", tipo: "nominas", periodo: "2026-07" }]);
  assert.equal(t, "✅ Aviso de nóminas enviado a Nerea (falta Pilar Ayllón Torres: resumen por centro de noviembre; Del Amor Uriel SLU: nóminas de julio).");
  const largo = textoConfirmacion(Array.from({ length: 9 }, (_, i) => ({ empresa: "Empresa número " + i, tipo: "nominas", periodo: "2026-11" })));
  assert.ok(largo.length < 240 && /…\)\.$/.test(largo));
});
