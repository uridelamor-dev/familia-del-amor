import test from "node:test";
import assert from "node:assert/strict";
import { derechoAnual, contador, costeSolicitud, leerDiasTrabajo, diasTrabajoEn } from "../../src/modules/rrhh/vacaciones.js";

const L_M_J_V = [{ desde: "2027-01-01", hasta: null, dias_trabajo: "1,2,4,5" }];
const L_V = [{ desde: "2027-01-01", hasta: null, dias_trabajo: "1,2,3,4,5" }];

test("oficina 4 días a la semana: 22 × 4 ÷ 5 = 17,6 → 18", () => {
  assert.equal(derechoAnual({ anio: 2027, modalidad: "oficina", contratos: L_M_J_V }).vacaciones, 18);
});

test("oficina de lunes a viernes (6 u 8 h, da igual): 22", () => {
  assert.equal(derechoAnual({ anio: 2027, modalidad: "oficina", contratos: L_V }).vacaciones, 22);
  assert.equal(derechoAnual({ anio: 2027, modalidad: "oficina", contratos: L_V }).proporcional, false);
  assert.equal(derechoAnual({ anio: 2027, modalidad: "oficina" }).vacaciones, 22);
});

test("locales: 30 naturales aunque trabaje 4 días", () => {
  assert.equal(derechoAnual({ anio: 2027, modalidad: "local", contratos: L_M_J_V }).vacaciones, 30);
});

test("una semana entera de lunes a viernes le gasta solo sus 4 días", () => {
  assert.equal(costeSolicitud({ tipo: "vacaciones", desde: "2027-02-08", hasta: "2027-02-12", modalidad: "oficina", contratos: L_M_J_V }).total, 4);
  assert.equal(costeSolicitud({ tipo: "vacaciones", desde: "2027-02-10", hasta: "2027-02-10", modalidad: "oficina", contratos: L_M_J_V }).total, 0);
  assert.equal(costeSolicitud({ tipo: "vacaciones", desde: "2027-02-08", hasta: "2027-02-12", modalidad: "local", contratos: L_M_J_V }).total, 5);
});

test("cambio de contrato a mitad de año: se prorratea por tramos", () => {
  const cambio = [{ desde: "2027-01-01", hasta: "2027-06-30", dias_trabajo: "1,2,3,4,5" }, { desde: "2027-07-01", hasta: null, dias_trabajo: "1,2,4,5" }];
  const v = derechoAnual({ anio: 2027, modalidad: "oficina", contratos: cambio }).vacaciones;
  assert.ok(v > 18 && v < 22, `salió ${v}`);
});

test("alta a mitad de año con 4 días: proporcional a las dos cosas", () => {
  const v = derechoAnual({ anio: 2027, modalidad: "oficina", fechaAlta: "2027-07-01", contratos: L_M_J_V }).vacaciones;
  assert.equal(v, 9); // 22 × 184/365 × 4/5 = 8,87 → 9
});

test("el contador lo explica: base 22 y los días que trabaja", () => {
  const c = contador({ anio: 2027, modalidad: "oficina", contratos: L_M_J_V });
  assert.equal(c.vacaciones.derecho, 18);
  assert.equal(c.base, 22);
  assert.deepEqual(c.diasTrabajo, [1, 2, 4, 5]);
  assert.equal(contador({ anio: 2027, modalidad: "local" }).diasTrabajo, null);
});

test("leer los días: domingo al final, basura fuera", () => {
  assert.deepEqual(leerDiasTrabajo("0,1,5"), [1, 5, 0]);
  assert.deepEqual(leerDiasTrabajo([2, 2, 9, "x"]), [2]);
  assert.equal(leerDiasTrabajo(""), null);
  assert.deepEqual(diasTrabajoEn([], "2027-03-03"), [1, 2, 3, 4, 5]);
});
