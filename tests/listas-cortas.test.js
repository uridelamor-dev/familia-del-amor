import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
const lee = (f) => readFileSync(new URL("../" + f, import.meta.url), "utf8");
const js = lee("public/panel/listas-cortas.js"), app = lee("public/panel/app.js");
const { lcTrozo, lcSumar, lcMas } = new Function("matchMedia", "document", "num", js + "; return { lcTrozo, lcSumar, lcMas };")(() => ({ matches: true }), { addEventListener() {} }, String);
test("de 20 en 20, y al cambiar los filtros se empieza por arriba", () => {
  const f = [...Array(45).keys()], ver = (filtro) => lcTrozo("x", f, filtro, () => {}).length;
  assert.equal(ver("a"), 20); assert.match(lcMas("x", 45), /Ver más \(25\)/);
  lcSumar("x"); assert.equal(ver("a"), 40); lcSumar("x"); assert.equal(ver("a"), 45); assert.equal(lcMas("x", 45), "");
  assert.equal(ver("b"), 20);
});
test("solo se corta lo que se pinta: envíos, totales y recuentos siguen con todo", () => {
  assert.match(app, /CLI_TOTAL = total/); assert.match(app, /lcInforme\(data, cols, rows, sort/);
  assert.doesNotMatch(js, /REV_DATA\s*=|CLI_TOTAL\s*=|FCATS\s*=/);
  for (const f of ["lcClientes(rows)", "lcResenas(rows)", "lcProveedores(provs)"]) assert.ok(app.includes(f), f);
});
