import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { LECTORES, costeLectura, cupoRespuesta, fallosLectura, lectorActivo, modeloPermitido } from "../src/modules/facturas/modelo-lector.js";

const buena = { tipo: "albaran", nif: "B17016718", numero_factura: "VE26/37784", fecha: "2026-12-28", base_imponible: "75.23", cuota_iva: "15.80", total: "91.03" };
const leida = (x = {}) => ({ tipo: "albaran", nif_proveedor: "B-17016718", numero_factura: "VE26/37784", fecha: "2026-12-28", base_imponible: 75.23, cuota_iva: 15.8, total: 91.03, ...x });

test("una lectura buena no tiene fallos aunque el NIF lleve guion o ES", () => {
  assert.deepEqual(fallosLectura(leida(), buena), []);
  assert.deepEqual(fallosLectura(leida({ nif_proveedor: "ESB17016718" }), buena), []);
});
test("dice en qué campos falla, y en el total no perdona un céntimo", () => {
  assert.deepEqual(fallosLectura(leida({ base_imponible: 70.03, total: 91.04 }), buena), ["base", "total"]);
  assert.deepEqual(fallosLectura(leida({ tipo: "factura", fecha: "2025-12-28", numero_factura: "VE26737784", nif_proveedor: null }), buena), ["tipo", "proveedor", "numero", "fecha"]);
});
test("un albarán sin importes no falla por no traerlos", () =>
  assert.deepEqual(fallosLectura(leida({ base_imponible: null, cuota_iva: null, total: null }), { ...buena, base_imponible: null, cuota_iva: null, total: null }), []));
test("viene apagado, y si la base falla se lee como siempre", async () => {
  assert.equal(await lectorActivo(async () => []), "clasico");
  assert.equal(await lectorActivo(async () => [{ value: "nuevo" }]), "nuevo");
  assert.equal(await lectorActivo(async () => { throw new Error("caída"); }), "clasico");
});
test("el nuevo es más barato en lo normal y solo usa el caro en lo difícil", () => {
  const uso = { input_tokens: 10000, output_tokens: 1000 };
  assert.ok(costeLectura(LECTORES.nuevo.normal, uso) * 9 < costeLectura(LECTORES.clasico.normal, uso));
  assert.notEqual(LECTORES.nuevo.normal, LECTORES.nuevo.dificil);
  assert.equal(modeloPermitido("otro"), null);
  assert.ok(cupoRespuesta(LECTORES.nuevo.normal) > cupoRespuesta(LECTORES.clasico.normal));
});
test("el ensayo no guarda la lectura", () => {
  const t = readFileSync("src/routes/ensayo-lector.js", "utf8");
  assert.equal((t.match(/dbRun\(/g) || []).length, 1);
  assert.match(t, /CLAVE_LECTOR, lector/);
});
