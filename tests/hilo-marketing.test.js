import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { enHilo, totales } from "../src/modules/campaigns/hilo-marketing.js";
import { aCentimos } from "../src/routes/hilo-marketing.js";

test("el importe se entiende como se escribe aquí, y lo raro se rechaza", () => {
  for (const [v, c] of [["120", 12000], ["120,50", 12050], ["120.50", 12050], ["1.200,50", 120050], ["1.200", 120000], ["0", 0], [" 15 € ", 1500]]) assert.equal(aCentimos(v), c, v);
  for (const v of ["", null, "-3", "12,345", "abc", "1.2.3", "9999999", "1e3"]) assert.equal(aCentimos(v), null, String(v));
});
const r = { enviados: 100, altas: 7, visitantes: 4, repetidores: 1 };
test("coste por cliente, y en captación la gente son las altas", () => {
  const c = enHilo({ origen: "campana", ref: "4", nombre: "x", fecha: "2026-11-10" }, r, { centimos: 1000 });
  assert.deepEqual([c.enviadas, c.altas, c.vienen, c.porCliente], [100, 7, 4, 250]);
  const k = enHilo({ origen: "captacion", ref: "girona", nombre: "x", fecha: "2026-11-10" }, r, null);
  assert.deepEqual([k.enviadas, k.altas, k.coste, k.porCliente], [null, 100, null, null]);
});
test("cada persona cuenta una vez, y sin todos los costes no hay coste por cliente", () => {
  const filas = [{ id: "a", visitas: 1 }, { id: "a", visitas: 2, capta: true }, { id: "b", visitas: 0, alta_periodo: true }], x = (coste) => ({ coste });
  assert.deepEqual(totales([x(500), x(0)], filas), { coste: 500, sinCoste: 0, personas: 2, altas: 2, vienen: 1, porCliente: 500 });
  assert.deepEqual([totales([x(500), x(null)], filas).porCliente, totales([x(null)], filas).coste], [null, null]);
});
test("apuntar el coste es de quien manda en Marketing", () => {
  const ruta = fs.readFileSync("src/routes/hilo-marketing.js", "utf8"); assert.match(ruta, /app\.put\("\/api\/campanas-hilo\/coste", auth, manda,/);
  assert.match(fs.readFileSync("server.js", "utf8"), /registrarHiloMarketing\(app, \{ auth: requireAuth\(\["direccion", "marketing"\]\), manda: soloMandaMarketing/);
});
test("la cuarta generación: en los tres idiomas y solo con el nombre de pila", () => {
  const app = fs.readFileSync("public/app.js", "utf8"), html = fs.readFileSync("public/nosotros.html", "utf8");
  for (const k of html.match(/data-i18n="(gen4_\w+)"/g).map((x) => x.slice(11, -1))) assert.equal(app.split(`    ${k}: `).length - 1, 3, k);
});
