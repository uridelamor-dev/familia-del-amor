import { test } from "node:test";
import assert from "node:assert/strict";
import { prevision, aFacturar, cubre, validarAjustes, rangoHistoria } from "../../src/modules/horarios/facturacion.js";

const dias = ["2026-12-14", "2026-12-15", "2026-12-16", "2026-12-17", "2026-12-18", "2026-12-19", "2026-12-20"];

test("la previsión usa el mismo día de la semana de semanas anteriores", () => {
  const filas = ["2026-11-23", "2026-11-30", "2026-12-07"].map((dia, i) => ({ local: "A", dia, ventas: 1000 + i * 100 }));
  const p = prevision(filas, dias);
  assert.equal(p[0].muestras, 3);            // lunes
  assert.equal(p[0].mediana, 1100);
  assert.equal(p[1].mediana, null);          // martes sin historia
});

test("los días a cero (cerrado) no hunden la previsión y hacen falta 3 muestras", () => {
  const filas = [{ dia: "2026-11-30", ventas: 0 }, { dia: "2026-12-07", ventas: 900 }, { dia: "2026-11-23", ventas: 1100 }];
  assert.equal(prevision(filas, dias)[0].mediana, null);
});

test("varias barras del mismo centro se suman por día", () => {
  const filas = [];
  for (const dia of ["2026-11-23", "2026-11-30", "2026-12-07"]) filas.push({ local: "B1", dia, ventas: 600 }, { local: "B2", dia, ventas: 400 });
  assert.equal(prevision(filas, dias)[0].mediana, 1000);
});

test("no mira la propia semana ni días futuros", () => {
  const filas = ["2026-11-23", "2026-11-30", "2026-12-07", "2026-12-14", "2026-12-21"].map((dia) => ({ dia, ventas: dia >= "2026-12-14" ? 99999 : 1000 }));
  assert.equal(prevision(filas, dias)[0].mediana, 1000);
});

test("lo que hay que facturar: horas × coste ÷ objetivo", () => {
  assert.equal(aFacturar(8 * 60, 15, 30), 400);
  assert.equal(aFacturar(0, 15, 30), 0);
  assert.equal(aFacturar(480, null, 30), 0);   // sin coste no se inventa nada
});

test("cubre, justo y faltan", () => {
  const prev = { mediana: 1000, lo: 800, hi: 1200 };
  assert.equal(cubre(700, prev).estado, "cubre");
  assert.equal(cubre(900, prev).estado, "justo");
  assert.deepEqual(cubre(1300, prev), { estado: "faltan", faltan: 300 });
  assert.equal(cubre(500, { mediana: null }).estado, "sin_dato");
});

test("ajustes válidos y rango de historia", () => {
  assert.deepEqual(validarAjustes({ coste_hora: "16.5", objetivo_pct: 30 }), { coste_hora: 16.5, objetivo_pct: 30 });
  assert.ok(validarAjustes({ coste_hora: -3, objetivo_pct: 30 }).error);
  assert.ok(validarAjustes({ coste_hora: 15, objetivo_pct: 95 }).error);
  assert.deepEqual(rangoHistoria("2026-12-14"), { desde: "2026-10-19", hasta: "2026-12-13" });
});
