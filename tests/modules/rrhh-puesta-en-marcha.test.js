import { test } from "node:test";
import assert from "node:assert/strict";
import { evaluarArranque } from "../../src/modules/rrhh/puesta-en-marcha.js";

const persona = (id, extra = {}) => ({ id, nombre: "P" + id, tiene_pin: true, pin_temporal: false, telefono: "600000000", areas: 1, horas: 40, ...extra });

test("sin tablet o sin PIN no se puede fichar", () => {
  const r = evaluarArranque({ local: "L", fecha: "2027-01-01", tablets: 0, personas: [persona(1)], semanas: [{ estado: "publicado" }] });
  assert.equal(r.estado, "no_puede");
  const r2 = evaluarArranque({ local: "L", fecha: "2027-01-01", tablets: 1, personas: [persona(1, { tiene_pin: false })], semanas: [{ estado: "publicado" }] });
  assert.equal(r2.estado, "no_puede");
  assert.deepEqual(r2.pasos.find((p) => p.clave === "pin").faltan, [{ id: 1, nombre: "P1" }]);
});

test("con tablet y PIN se puede fichar aunque falten horas, áreas o cuadrante", () => {
  const r = evaluarArranque({ local: "L", fecha: "2027-01-01", tablets: 1, personas: [persona(1, { horas: null, areas: 0 })], semanas: [] });
  assert.equal(r.estado, "a_medias");
  assert.equal(r.bloquean, 0);
  assert.equal(r.importantes, 3);
});

test("todo completo es listo; el teléfono solo es recomendable", () => {
  const r = evaluarArranque({ local: "L", fecha: "2027-01-01", tablets: 2, personas: [persona(1, { telefono: "" })], semanas: [{ estado: "publicado" }] });
  assert.equal(r.estado, "listo");
  assert.equal(r.pasos.find((p) => p.clave === "telefono").ok, false);
});

test("un local sin nadie en plantilla no puede arrancar", () => {
  const r = evaluarArranque({ local: "Tribeca", fecha: "2027-01-01", tablets: 1, personas: [], semanas: [] });
  assert.equal(r.estado, "no_puede");
  assert.equal(r.pasos[0].clave, "plantilla");
});

test("cuenta los PIN que siguen siendo provisionales", () => {
  const r = evaluarArranque({ local: "L", fecha: "2027-01-01", tablets: 1, personas: [persona(1, { pin_temporal: true }), persona(2)], semanas: [] });
  assert.equal(r.pasos.find((p) => p.clave === "pin").provisionales, 1);
});
