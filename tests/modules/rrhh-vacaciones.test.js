import { test } from "node:test";
import assert from "node:assert/strict";
import { modalidadDe, diasEnAnio, derechoAnual, contador, costeSolicitud } from "../../src/modules/rrhh/vacaciones.js";

const a = (tipo, desde, hasta, estado = "aprobada") => ({ tipo, desde, hasta, estado });

test("locales cuentan naturales; la oficina (o sin local), laborables", () => {
  assert.equal(modalidadDe({ local: "La Tapeta - Blanes" }), "local");
  assert.equal(modalidadDe({ local: "" }), "oficina");
  assert.equal(modalidadDe({ local: "La Tapeta - Blanes", modalidad: "oficina" }), "oficina");
  // Lunes 4 a domingo 10 de enero de 2027.
  assert.equal(diasEnAnio("2027-01-04", "2027-01-10", 2027, "naturales"), 7);
  assert.equal(diasEnAnio("2027-01-04", "2027-01-10", 2027, "laborables"), 5);
});

test("año completo: 30 + 2 en locales, 22 + 1 en la oficina", () => {
  assert.deepEqual([derechoAnual({ anio: 2027, modalidad: "local" }).vacaciones, derechoAnual({ anio: 2027, modalidad: "local" }).asuntos_propios], [30, 2]);
  assert.deepEqual([derechoAnual({ anio: 2027, modalidad: "oficina" }).vacaciones, derechoAnual({ anio: 2027, modalidad: "oficina" }).asuntos_propios], [22, 1]);
});

test("quien entra el 1 de julio tiene la parte proporcional, redondeada a medio día hacia arriba", () => {
  const d = derechoAnual({ anio: 2027, modalidad: "local", fechaAlta: "2027-07-01" });
  assert.equal(d.proporcional, true);
  assert.equal(d.vacaciones, 15.5);   // 184/365 × 30 = 15,12 → 15,5
  assert.equal(d.asuntos_propios, 1.5);
});

test("contador: disfrutados solo los aprobados; los pendientes aparte", () => {
  const c = contador({ anio: 2027, modalidad: "local", ausencias: [
    a("vacaciones", "2027-08-01", "2027-08-14"), a("vacaciones", "2027-09-01", "2027-09-03", "pendiente"),
    a("vacaciones", "2027-10-01", "2027-10-05", "rechazada"), a("asuntos_propios", "2027-03-15", "2027-03-15") ] });
  assert.equal(c.vacaciones.disfrutados, 14);
  assert.equal(c.vacaciones.pendientes, 3);
  assert.equal(c.vacaciones.quedan, 16);
  assert.equal(c.vacaciones.quedanSiSeAprueba, 13);
  assert.equal(c.asuntos_propios.quedan, 1);
});

test("lo que sobra pasa al año siguiente, y los ajustes de Dirección cuentan", () => {
  const ausencias = [a("vacaciones", "2027-08-01", "2027-08-20")];   // 20 de 30 → sobran 10
  const ajustes = [{ anio: 2027, tipo: "vacaciones", dias: 3, motivo: "traía de 2026" }];
  const c = contador({ anio: 2028, modalidad: "local", ausencias, ajustes });
  assert.equal(c.vacaciones.arrastre, 13);
  assert.equal(c.vacaciones.quedan, 43);
});

test("una solicitud que cruza el año cuenta en cada año lo suyo", () => {
  const c = costeSolicitud({ tipo: "vacaciones", desde: "2027-12-28", hasta: "2028-01-03", modalidad: "local" });
  assert.deepEqual(c.porAnio, { 2027: 4, 2028: 3 });
  const o = contador({ anio: 2028, modalidad: "local", ausencias: [a("vacaciones", "2027-12-28", "2028-01-03")] });
  assert.equal(o.vacaciones.disfrutados, 3);
  assert.equal(o.vacaciones.arrastre, 26);
});

test("antes de 2027 no hay control", () => {
  assert.equal(contador({ anio: 2026, modalidad: "local" }).antesDelControl, true);
});
