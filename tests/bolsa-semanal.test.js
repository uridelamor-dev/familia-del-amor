import test from "node:test";
import assert from "node:assert/strict";
import { esperadoSemana, movimientosSemana, avisosPersona, diasDeMinutos, jornadaMediaMin } from "../src/modules/fichajes/bolsa-semanal.js";

const c40 = [{ id: 1, desde: "2026-01-01", hasta: null, horas_semana: 40, dias_semana: 5 }];
const L = "2027-01-04"; // lunes

test("semana normal: tocan las horas del contrato", () => {
  assert.equal(esperadoSemana({ lunes: L, contratos: c40 }), 2400);
});
test("vacaciones de lunes a miércoles: tocan 16 h; semana entera: 0", () => {
  assert.equal(esperadoSemana({ lunes: L, contratos: c40, ausencias: [{ tipo: "vacaciones", desde: L, hasta: "2027-01-06" }] }), 960);
  assert.equal(esperadoSemana({ lunes: L, contratos: c40, ausencias: [{ tipo: "vacaciones", desde: "2027-01-01", hasta: "2027-01-31" }] }), 0);
});
test("un día libre de la bolsa descuenta una jornada media", () => {
  assert.equal(esperadoSemana({ lunes: L, contratos: c40, ausencias: [{ tipo: "compensacion", desde: L, hasta: L }] }), 1920);
});
test("alta a mitad de semana y arranque de la bolsa: parte proporcional", () => {
  assert.equal(esperadoSemana({ lunes: "2026-12-28", contratos: c40, desde: "2027-01-01" }), Math.round(2400 * 3 / 7));
  assert.equal(esperadoSemana({ lunes: L, contratos: c40, alta: "2027-01-08" }), Math.round(2400 * 3 / 7));
});
test("sin contrato no toca nada", () => {
  assert.equal(esperadoSemana({ lunes: L, contratos: [] }), 0);
});
test("el movimiento semanal es idempotente y se recalcula con contra-asiento", () => {
  const a = movimientosSemana({ workerId: 7, local: "X", lunes: L, periodo: "2027-01", planMin: 2700, esperadoMin: 2400 });
  assert.equal(a.insertar.length, 1); assert.equal(a.insertar[0].minutos, 300);
  const ya = [{ id: 50, concepto: "semana", minutos: 300 }];
  assert.equal(movimientosSemana({ workerId: 7, local: "X", lunes: L, periodo: "2027-01", planMin: 2700, esperadoMin: 2400, existentes: ya }).insertar.length, 0);
  const b = movimientosSemana({ workerId: 7, local: "X", lunes: L, periodo: "2027-01", planMin: 2700, esperadoMin: 1920, existentes: ya });
  assert.deepEqual(b.insertar.map((m) => [m.concepto, m.minutos]), [["contra", -300], ["semana", 780]]);
});
test("avisos: +30 h, −15 h y cerca del tope de 80 h pagadas", () => {
  assert.deepEqual(avisosPersona({ saldo: 1800, pagadasAnio: 0 }).map((a) => a.tipo), ["alto"]);
  assert.deepEqual(avisosPersona({ saldo: -900, pagadasAnio: 4000 }).map((a) => a.tipo), ["negativo", "tope"]);
});
test("horas a días con la jornada media", () => {
  assert.equal(jornadaMediaMin(c40[0]), 480);
  assert.equal(diasDeMinutos(21 * 60, 480), 2.6);
  assert.equal(jornadaMediaMin({ horas_semana: 20, dias_semana: 5 }), 240);
});
