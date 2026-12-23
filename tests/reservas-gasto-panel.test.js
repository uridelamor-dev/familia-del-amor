// Reservas → Gasto: periodos y qué cuenta en el total.
import test from "node:test";
import assert from "node:assert/strict";
import vm from "node:vm";
import { readFileSync } from "node:fs";
const app = readFileSync(new URL("../public/panel/app.js", import.meta.url), "utf8");
const trozo = (a, b) => app.slice(app.indexOf(a), app.indexOf(b, app.indexOf(a)));
const c = vm.createContext({});
vm.runInContext(trozo("function addDaysStr", "\n") + "\n" + trozo("function resGastoRango", "function resGastoPeriodos"), c);
test("los periodos, también en enero", () => {
  const r = (p, h) => [...c.resGastoRango(p, h)];
  assert.deepEqual(r("mes", "2026-12-24"), ["2026-12-01", "2026-12-24"]);
  assert.deepEqual(r("anterior", "2027-01-05"), ["2026-12-01", "2026-12-31"]);
  assert.deepEqual(r("anterior", "2027-03-31"), ["2027-02-01", "2027-02-28"]);
  assert.deepEqual(r("30", "2026-12-30"), ["2026-12-01", "2026-12-30"]);
  assert.deepEqual(r("año", "2026-12-24"), ["2026-01-01", "2026-12-24"]);
});
test("solo suma lo cobrado de quien vino", () => {
  const f = (estado, importe, personas, estado_sala = "llegada") => ({ personas, estado_sala, cuenta: estado && { estado, importe } });
  const g = c.resGastoDe([f("cobrada", 18690, 11), f("abierta", 900, 2), f("sin_factura", 500, 2), f("cobrada", 100, 1, "no_presentada"), f(null, 0, 4)]);
  assert.deepEqual([g.total, g.pax, g.filas.length, g.reservas], [18690, 11, 1, 4]);
});
