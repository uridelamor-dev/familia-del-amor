import { describe, test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";

const js = readFileSync(new URL("../public/panel/campanas-audiencias.js", import.meta.url), "utf8");
const panel = readFileSync(new URL("../public/panel/app.js", import.meta.url), "utf8");
const ctx = { todayStr: () => "2026-12-24", CAMP: { audiencias: [{ id: 3, nombre: "Lloret <b>" }] }, esc: (s) => String(s).replace(/</g, "&lt;"),
  addDaysStr: (s, n) => { const d = new Date(s + "T00:00:00Z"); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); } };
vm.runInNewContext(js + ";this.f=audFiltros;this.o=audOpciones;this.q=AUD_QUIEN;", ctx);
const f = (...a) => JSON.parse(JSON.stringify(ctx.f(...a)));

describe("audiencias de una campaña", () => {
  test("los plazos se cuentan desde el día en que se usa, no desde el que se guardó", () => {
    assert.deepEqual(f({ quien: "reservo:30" }), { reservo_from: "2026-11-24", reservo_to: "2026-12-24" });
    assert.deepEqual(f({ quien: "reservo:30" }, "2027-03-31"), { reservo_from: "2027-03-01", reservo_to: "2027-03-31" });
    assert.deepEqual(f({ quien: "sinvenir:90", local: "Lloret" }), { local: "Lloret", sin_venir_desde: "2026-09-25" });
    assert.deepEqual(f({ quien: "cumple" }), { cumple_mes: 1 });
  });
  test("las guardadas de antes siguen valiendo tal cual", () => assert.deepEqual(f({ local: "Blanes", genero: "mujer" }), { local: "Blanes", genero: "mujer" }));
  test("cada opción de «Quiénes» filtra algo, salvo «Todos»: si no, saldría a todo el mundo", () => {
    for (const [v] of ctx.q) assert.equal(Object.keys(f({ quien: v })).length > 0, v !== "", v);
  });
  test("el desplegable ofrece todos, las guardadas y crear una nueva", () => {
    const o = ctx.o("3");
    assert.match(o, /Todos los clientes/); assert.match(o, /value="3" selected>Lloret &lt;b>/); assert.match(o, /value="nueva">\+ Crear audiencia nueva/);
  });
  test("lo que pide la audiencia se dice en el resumen antes de enviar", () => assert.match(panel, /for \(const k of \["sin_venir_desde"/));
  test("la confirmación dice a cuántos clientes se envía", () => assert.equal(panel.split("${aCuantos()} por WhatsApp?").length - 1, 2));
  test("la foto se ve en la vista previa y quitarla la quita también del borrador guardado", () => {
    assert.match(panel, /alt="Foto del mensaje"/);
    assert.match(panel, /d\.adjunto_url = campAdjunto \|\| null;/);
  });
  test("un desplegable cuyo texto acaba en «…» no es un «Cargando…»", () =>
    assert.match(readFileSync(new URL("../public/panel/sin-recargar.js", import.meta.url), "utf8"), /esAviso = \(e\) => !e\.closest\("button,select"\)/));
});
