import test from "node:test";
import assert from "node:assert/strict";
import { compararFotoPdf, lineasIguales, origenDoc, queConservar, normNif } from "../../src/modules/facturas/foto-pdf.js";

const base = { local: "La Tapeta - Girona", empresa: "SLU", tipo: "factura", nif: "A08000000", total: "337.23" };
const pdf = { ...base, id: 2, numero_factura: "338689", fecha: "2026-10-27" };
const foto = { ...base, id: 1, numero_factura: "338476", fecha: "2026-10-26" };

test("foto y PDF con el número mal leído: pareja dudosa, no segura", () => {
  const r = compararFotoPdf(pdf, foto);
  assert.equal(r.nivel, "dudosa");
  assert.ok(r.motivos.some((m) => m.startsWith("Número distinto")));
});
test("con todas las líneas iguales es segura aunque el número difiera", () => {
  const l = [{ importe: "100.00" }, { importe: "237.23" }];
  assert.equal(compararFotoPdf(pdf, foto, { lineasPdf: l, lineasFoto: [...l].reverse() }).nivel, "segura");
});
test("mismo número: segura", () => {
  assert.equal(compararFotoPdf(pdf, { ...foto, numero_factura: "338-689" }).nivel, "segura");
});
test("no son pareja si cambia el total, el NIF, el local o pasan más de 7 días", () => {
  assert.equal(compararFotoPdf(pdf, { ...foto, total: "337.24" }), null);
  assert.equal(compararFotoPdf(pdf, { ...foto, nif: "B1" }), null);
  assert.equal(compararFotoPdf(pdf, { ...foto, local: "Blanes" }), null);
  assert.equal(compararFotoPdf(pdf, { ...foto, fecha: "2026-10-10" }), null);
  assert.equal(compararFotoPdf(pdf, { ...foto, tipo: "albaran" }), null);
});
test("líneas: mismas cantidades de líneas e importes", () => {
  assert.equal(lineasIguales([{ importe: 1 }], [{ importe: 1 }, { importe: 2 }]), false);
  assert.equal(lineasIguales([], []), false);
});
test("origen del documento", () => {
  assert.equal(origenDoc("application/pdf"), "pdf");
  assert.equal(origenDoc("image/jpeg"), "foto");
  assert.equal(origenDoc(null, "Email"), "pdf");
  assert.equal(origenDoc(null, "WhatsApp"), null);
  assert.equal(normNif("ES-A08.000.000"), "A08000000");
});
test("se conserva el registro que ya tiene pago o conciliación", () => {
  assert.equal(queConservar({}, {}).conservar, "pdf");
  assert.equal(queConservar({}, { conciliada_banco: true }).conservar, "foto");
  assert.equal(queConservar({}, { pagado: 1, pago_origen: "manual" }).conservar, "foto");
  assert.equal(queConservar({}, { pagado: 1, pago_origen: "migracion_historico" }).conservar, "pdf");
  assert.equal(queConservar({ conciliada_banco: true }, { n_albaranes: 1 }).conservar, null);
});
