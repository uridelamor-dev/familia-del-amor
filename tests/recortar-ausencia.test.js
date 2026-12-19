import test from "node:test";
import assert from "node:assert/strict";
import { puedeQuitar, restos } from "../src/modules/horarios/recortar-ausencia.js";

const a = { desde: "2027-01-10", hasta: "2027-01-20", estado: "aprobada" };

test("el encargado puede quitar vacaciones aprobadas que aún no han empezado", () => {
  assert.equal(puedeQuitar({ a, desde: "2027-01-12", hasta: "2027-01-14", hoy: "2027-01-01", esDireccion: false }).ok, true);
});
test("el encargado no puede quitar días que ya han pasado; Dirección sí", () => {
  assert.equal(puedeQuitar({ a, desde: "2027-01-10", hasta: "2027-01-20", hoy: "2027-01-15", esDireccion: false }).ok, false);
  assert.equal(puedeQuitar({ a, desde: "2027-01-15", hasta: "2027-01-20", hoy: "2027-01-15", esDireccion: false }).ok, true);
  assert.equal(puedeQuitar({ a, desde: "2027-01-10", hasta: "2027-01-20", hoy: "2027-02-01", esDireccion: true }).ok, true);
});
test("quitar el centro deja dos trozos; quitar un extremo, uno; quitarlo todo, ninguno", () => {
  assert.deepEqual(restos(a, "2027-01-12", "2027-01-14"), [{ desde: "2027-01-10", hasta: "2027-01-11" }, { desde: "2027-01-15", hasta: "2027-01-20" }]);
  assert.deepEqual(restos(a, "2027-01-15", "2027-01-25"), [{ desde: "2027-01-10", hasta: "2027-01-14" }]);
  assert.deepEqual(restos(a, "2027-01-01", "2027-01-31"), []);
});
