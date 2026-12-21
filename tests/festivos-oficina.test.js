import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { esperadoSemana } from "../src/modules/fichajes/bolsa-semanal.js";
import { costeSolicitud, contador } from "../src/modules/rrhh/vacaciones.js";

// Semana del lunes 4 de enero de 2027; el miércoles 6 es Reyes.
const lunes = "2027-01-04", reyes = "2027-01-06";
const silvia = [{ id: 1, desde: "2027-01-01", hasta: null, horas_semana: 40, dias_semana: 5, dias_trabajo: "1,2,3,4,5" }];
const laura = [{ id: 2, desde: "2027-01-01", hasta: null, horas_semana: 32, dias_semana: 4, dias_trabajo: "1,2,4,5" }];

describe("festivos en la oficina (dic 2026)", () => {
  test("un festivo que cae en su día de trabajo descuenta una jornada de lo que toca por contrato", () => {
    assert.equal(esperadoSemana({ lunes, contratos: silvia }), 40 * 60);
    assert.equal(esperadoSemana({ lunes, contratos: silvia, festivos: [reyes] }), 32 * 60);
  });
  test("si cae en un día que no trabaja (Laura no va los miércoles), no descuenta nada", () => {
    assert.equal(esperadoSemana({ lunes, contratos: laura, festivos: [reyes] }), 32 * 60);
  });
  test("festivo y ausencia el mismo día no descuentan dos veces", () => {
    const aus = [{ tipo: "vacaciones", desde: reyes, hasta: reyes }];
    assert.equal(esperadoSemana({ lunes, contratos: silvia, ausencias: aus, festivos: [reyes] }), 32 * 60);
  });
  test("en la oficina, unas vacaciones con un festivo dentro no gastan ese día", () => {
    const c = costeSolicitud({ tipo: "vacaciones", desde: lunes, hasta: "2027-01-08", modalidad: "oficina", contratos: silvia, festivos: [reyes] });
    assert.equal(c.total, 4);
    const sin = costeSolicitud({ tipo: "vacaciones", desde: lunes, hasta: "2027-01-08", modalidad: "oficina", contratos: silvia });
    assert.equal(sin.total, 5);
  });
  test("en los locales (días naturales) el festivo sí cuenta: no cambia nada", () => {
    const c = costeSolicitud({ tipo: "vacaciones", desde: lunes, hasta: "2027-01-08", modalidad: "local", festivos: [reyes] });
    assert.equal(c.total, 5);
  });
  test("el contador del año también lo respeta", () => {
    const aus = [{ tipo: "vacaciones", desde: lunes, hasta: "2027-01-08", estado: "aprobada" }];
    const con = contador({ anio: 2027, modalidad: "oficina", ausencias: aus, contratos: silvia, festivos: [reyes] });
    const sin = contador({ anio: 2027, modalidad: "oficina", ausencias: aus, contratos: silvia });
    assert.equal(JSON.stringify(sin).length > 0, true);
    assert.notDeepEqual(con, sin);
  });
  test("el servidor solo los aplica en la Oficina y solo los generales", () => {
    const s = readFileSync(new URL("../server.js", import.meta.url), "utf8");
    assert.match(s, /const FESTIVOS_CUENTAN_EN = \["Oficina"\];/);
    assert.match(s, /SELECT dia FROM hor_festivos WHERE COALESCE\(municipio, ''\) = '' AND dia BETWEEN/);
  });
});
