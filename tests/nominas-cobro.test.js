// Si se ha cobrado o no, leído de los conceptos de verdad del banco (importes y nombres inventados).
import test from "node:test";
import assert from "node:assert/strict";
import { leerPago, cobroDelMes } from "../src/modules/rrhh/nominas-cobro.js";
const p = (concepto, fecha, importe = -100) => leerPago({ concepto, fecha, importe });
test("de qué mes es cada pago", () => {
  assert.deepEqual([p("PAG NOMINAS", "2026-11-02").periodo, p("PAG NOMINAS", "2026-11-30").periodo, p("NOMINA octubre KE", "2026-11-03").periodo, p("NOMINA SETEMBRE M", "2026-10-07").periodo, p("NOMINA GLADIS SEP", "2026-10-01").periodo, p("NOMINA DESEMBRE AB", "2027-01-02").periodo, p("A COMPTE NOMINA A", "2026-08-27").periodo],
    ["2026-10", "2026-11", "2026-10", "2026-09", "2026-09", "2026-12", "2026-08"]);
  assert.equal(p("NOMINA GLADIS SEP", "2026-10-01").nombre, "GLADIS"); assert.equal(p("A/C NOMINA OCTUBRE", "2026-10-07").aCuenta, true);
  assert.deepEqual([p("A COMPTE FACTURES", "2026-10-07"), p("RESTO FINIQUITO G", "2026-10-07"), p("PAG NOMINAS", "2026-10-30", 50)], [null, null, null]);
});
const g = (r) => ({ periodo: "2026-10", recibos: r.map(([nombre, liquido], i) => ({ nif: "N" + i, nombre, liquido })) });
let n = 0; const mv = (concepto, fecha, e, cuenta = 1) => ({ id: ++n, cuenta, concepto, fecha, importe: -Math.round(e * 100) });
test("una persona en tres pagos; dos con el mismo importe y el mismo principio de nombre no se adivinan", () => {
  const r = cobroDelMes(g([["RUIZ KEVIN", 146187], ["SOLER ABEL", 146187], ["SOLER ABRIL", 146187]]), [mv("NOMINA OCTUBRE KE", "2026-11-03", 500), mv("NOMINA octubre KE", "2026-11-03", 500), mv("NOMINA OCTUBRE KE", "2026-11-03", 461.87), mv("NOMINA OCTUBRE AB", "2026-11-03", 1461.87), mv("CUOTA", "2026-11-20", 3)]);
  assert.deepEqual([...r.personas], [["N0", "nombre"]]); assert.equal(r.estado, "falta"); assert.equal(r.pagado, 292374);
});
test("el BBVA no dice nombres: por importe, solo si hay tantos pagos como personas", () => {
  const gente = [["A UNO", 145855], ["B DOS", 145855], ["C TRES", 118207]], m = [mv("Transferencia realizada", "2026-11-02", 1458.55), mv("Transferencia realizada", "2026-11-02", 1182.07), mv("Transferencia realizada", "2026-11-02", 999)];
  const r = cobroDelMes(g(gente), m); assert.deepEqual([...r.personas.keys()], ["N2"]); assert.equal(r.pagado, 118207, "la que no casa no se cuenta");
  assert.equal(cobroDelMes(g(gente), [...m, mv("Transferencia realizada", "2026-11-02", 1458.55)]).estado, "cobrada");
});
test("una remesa no dice quién: se compara el conjunto", () => {
  const r = cobroDelMes(g([["A", 200000], ["B", 300000]]), [mv("PAG NOMINAS", "2026-10-30", 5020)]);
  assert.deepEqual([r.estado, r.personas.size, r.pagado, r.debido, r.remesas], ["cuadra", 0, 502000, 500000, 1]);
});
test("si el extracto no llega a esas fechas, no se dice que falte el pago", () => {
  assert.equal(cobroDelMes(g([["A", 200000]]), [mv("LUZ", "2026-10-20", 30)]).estado, "sin_extracto");
  assert.equal(cobroDelMes(g([["A", 200000]]), []).estado, "sin_extracto");
  assert.equal(cobroDelMes(g([["A", 200000]]), [mv("LUZ", "2026-11-20", 30)]).estado, "no_se_ve", "sin ver casi nada, no se dice que falte");
  // La cuenta que paga va por detrás de la otra: manda la que paga.
  assert.equal(cobroDelMes(g([["A", 200000], ["B", 5e5]]), [mv("NOMINA OCTUBRE A", "2026-10-30", 2000), mv("LUZ", "2026-12-20", 30, 2)]).estado, "sin_extracto");
});
test("un recibo de 0 € (permiso) no tiene nada que cobrar", () => assert.equal(cobroDelMes(g([["A", 0]]), []).estado, "cobrada"));
test("nombre incompleto y redondeo de céntimos: con el nombre Y el importe, sí", () => {
  const r = cobroDelMes(g([["GALINDO MARTIN LAURA", 152502], ["PEREZ MARTI SILVIA", 134084], ["PEREZ SOLA ANA", 134084]]), [mv("TRANSFERENCIA A LAURA GALINDO", "2026-10-30", 1525.02), mv("TRANSFERENCIA A SILVIA PEREZ", "2026-10-26", 1000), mv("TRANSFERENCIA A SILVIA PEREZ", "2026-10-28", 340), mv("TRANSFERENCIA A PEREZ", "2026-10-28", 1340.84)]);
  assert.deepEqual([...r.personas], [["N0", "nombre"], ["N1", "nombre"]]);
});
test("Marc es un nombre, salvo en primavera", () => {
  assert.deepEqual([p("NOMINA MARC OCTUBRE", "2026-10-30").nombre, p("NOMINA MARC OCTUBRE", "2026-10-30").periodo], ["MARC", "2026-10"]);
  assert.equal(p("NOMINA MARC ANA", "2026-03-30").periodo, "2026-03");
});
