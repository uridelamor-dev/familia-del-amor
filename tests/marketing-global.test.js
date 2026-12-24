// «Laura tiene que tener acceso total a marketing […] y en todos los locales» (Uriel, 24-12-2026).
import test from "node:test";
import assert from "node:assert/strict";
import vm from "node:vm";
import { readFileSync } from "node:fs";
import { mandaEnMarketing } from "../src/modules/usuarios/marketing-global.js";
import { LOCALES } from "../src/modules/facturas/local-canonico.js";
import { permite } from "../src/modules/tienda/servicio.js";
const server = readFileSync(new URL("../server.js", import.meta.url), "utf8"), app = readFileSync(new URL("../public/panel/app.js", import.meta.url), "utf8");
const laura = { id: 55, rol: "marketing", local: "Oficina", locales: [...LOCALES] };
test("manda Dirección y quien lleva el marketing de todos los locales; nadie más", () => {
  assert.equal(mandaEnMarketing({ rol: "direccion" }), true);
  assert.equal(mandaEnMarketing(laura), true);
  for (const u of [null, { rol: "marketing", local: "Oficina" }, { ...laura, locales: LOCALES.slice(1), local: LOCALES[1] }, { ...laura, rol: "encargado" }, { ...laura, rol: "contabilidad" }]) assert.equal(mandaEnMarketing(u), false);
});
test("el panel aplica la misma regla", () => {
  const f = (n) => { const i = app.indexOf("function " + n + "("); return app.slice(i, app.indexOf("\n}", i) + 2); };
  for (const u of [laura, { rol: "direccion" }, { rol: "marketing", local: "Oficina", locales: ["Oficina"] }, { rol: "encargado", locales: LOCALES }]) {
    const c = vm.createContext({ USER: u, LOCALES }); vm.runInContext(f("misLocales") + f("mandaMktFE"), c);
    assert.equal(c.mandaMktFE(), mandaEnMarketing(u));
  }
});
test("en la Tienda lo puede todo menos la cuenta bancaria", () => {
  const s = { config: { marketingActive: false, permissions: {} } };
  for (const cap of ["consultar", "catalogo", "pedidos", "pagos", "descuentos", "exportar", "activar"]) assert.equal(permite(s, laura, cap), true, cap);
  assert.equal(permite(s, laura, "banco"), false);
});
test("toda ruta que deja pasar a marketing donde antes era Dirección lleva su segundo candado", () => {
  assert.ok((server.match(/, ?soloMandaMarketing/g) || []).length >= 24);
  for (const r of ["/api/fidelizacion/integracion", "/api/fidelizacion/miembro"]) assert.ok(server.includes(`app.get("${r}", requireAuth(["direccion"])`), r);
  assert.match(server, /const WALLET_ROLES = \["direccion"\]/);
});
