// Qué se vende: leer la jornada del TPV, guardarla entera y compararla sin engañar.
import { test, describe, before, after, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { conEsquema, disponible, motivoSalto } from "../helpers/pgtmp.js";
import { PRODUCTOS_SCHEMA, crearProductosDiarios } from "../../src/modules/agora/productos-diarios.js";

const A = "La Tapeta - Blanes", B = "La Tapeta - Lloret", C = "Tribeca - Palafolls";
const linea = (n, q, t, h = "10", fam = "Café") => ({ ProductName: n, Quantity: q, TotalAmount: t, CreationDate: `2026-12-20T${h}:05:00`, FamilyName: fam, SaleFormatName: "" });
const fac = (lines, total = lines.reduce((s, l) => s + l.TotalAmount, 0), x = {}) => ({ DocumentType: "BasicInvoice", Date: "2026-12-20T11:00:00", Totals: { GrossAmount: total }, InvoiceItems: [{ Lines: lines, Totals: { GrossAmount: total } }], ...x });

const HAY = await disponible();
describe("ventas por producto", { skip: HAY ? false : motivoSalto() }, () => {
  let db, p, dias, caido, pedidos, T, hora, configs;
  before(async () => {
    db = await conEsquema();
    await db.run(`CREATE TABLE ventas_diarias (local TEXT, dia TEXT, ventas NUMERIC, PRIMARY KEY (local, dia))`);
    for (let i = 0; i < 2; i++) for (const s of PRODUCTOS_SCHEMA.split(";").filter((q) => q.trim())) await db.run(s);
  });
  after(async () => { if (db) await db.fin(); });
  beforeEach(async () => {
    for (const t of ["ventas_diarias", "ventas_producto", "ventas_producto_dias"]) await db.run(`DELETE FROM ${t}`);
    dias = {}; caido = new Set(); pedidos = []; T = Date.now(); hora = 9;
    configs = [{ local: A, host: "https://a.example", token: "t" }, { local: B, host: "https://b.example", token: "t" }, { local: C, host: "https://c.example" }];
    p = crearProductosDiarios({ dbAll: db.all, dbGet: db.get, dbRun: db.run, ahora: () => T, reloj: () => ({ hoy: "2026-12-24", hora }), configs: async () => configs,
      fetchFn: async (u) => {
        const h = new URL(u).hostname[0], d = new URL(u).searchParams.get("business-day"); pedidos.push(h + d);
        if (caido.has(h)) throw new Error("fetch failed");
        return { ok: true, json: async () => ({ Invoices: dias[h + d] || [] }) };
      } });
  });
  const caja = (l, d, v) => db.run(`INSERT INTO ventas_diarias VALUES (?,?,?)`, [l, d, v]);
  const todo = (x = {}) => p.consultar({ locales: [A, B, C], desde: "2026-12-14", hasta: "2026-12-20", modo: "anterior", ...x });

  test("solo días cerrados con venta, del más nuevo al más viejo, y cada uno una vez", async () => {
    for (const d of ["2026-12-20", "2026-12-21", "2026-12-23", "2026-12-24"]) { await caja(A, d, 10); dias["a" + d] = [fac([linea("Café", 1, 10)])]; }
    await p.pasada();
    assert.deepEqual(pedidos, ["a2026-12-23", "a2026-12-21", "a2026-12-20"]);
    await p.pasada(); assert.equal(pedidos.length, 3);
  });
  test("en pleno servicio no se pregunta nada", async () => { await caja(A, "2026-12-20", 10); hora = 14; await p.pasada(); assert.equal(pedidos.length, 0); });
  test("un TPV apagado no estropea al otro, y vuelve a probar a la media hora", async () => {
    await caja(A, "2026-12-20", 10); await caja(B, "2026-12-20", 10); caido.add("a"); dias["b2026-12-20"] = dias["a2026-12-20"] = [fac([linea("Café", 1, 10)])];
    await p.pasada(); caido.clear(); await p.pasada();
    assert.deepEqual(pedidos.filter((x) => x[0] === "a").length, 1);
    T += 31 * 60000; await p.pasada();
    assert.equal((await db.all(`SELECT * FROM ventas_producto_dias`)).length, 2);
  });
  test("hubo caja y el TPV no manda facturas: no se da por un día vacío", async () => {
    await caja(A, "2026-12-20", 500); await p.pasada();
    const r = await todo(); assert.deepEqual([r.locales[0].dias, r.locales[0].leidos], [1, 0]);
  });
  test("releer un día lo sustituye entero, no lo suma", async () => {
    const f = (l) => ({ filas: l, facturas: 1, total: 100, detalle: 100 }), x = (producto, uds) => ({ hora: 10, producto, formato: "", familia: "", uds, centimos: 100 });
    await p.guardar(A, "2026-12-20", f([x("Café", 1), x("Té", 1)]), 1); await p.guardar(A, "2026-12-20", f([x("Café", 3)]), 1);
    const v = await db.all(`SELECT producto, uds::float8 uds FROM ventas_producto`); assert.deepEqual(v, [{ producto: "Café", uds: 3 }]);
  });
  test("compara los mismos locales: el que no tiene los dos periodos queda fuera y se dice", async () => {
    for (const [l, h] of [[A, "a"], [B, "b"]]) { await caja(l, "2026-12-20", 30); dias[h + "2026-12-20"] = [fac([linea(l === A ? "Copa Cerveza" : "Cerveza copa", 3, 30)])]; }
    await caja(A, "2026-12-13", 10); dias["a2026-12-13"] = [fac([linea("Copa Cerveza", 1, 10)])];
    await caja(C, "2026-12-20", 99);
    await p.pasada();
    const r = await todo();
    assert.deepEqual(r.comparables, [A]);
    assert.deepEqual([r.total, r.totalC, r.totalA], [6000, 3000, 1000]);
    assert.equal(r.productos.length, 1);        // el mismo producto con las palabras cambiadas
    const x = r.productos[0]; assert.deepEqual([x.uds, x.udsC, x.udsA, x.c, x.cC, x.cA], [6, 3, 1, 6000, 3000, 1000]);
    assert.deepEqual([r.locales[2].conectado, r.locales[2].leidos, r.locales[2].dias], [false, 0, 1]);
    const d = await p.detalle({ locales: [A, B, C], desde: r.desde, hasta: r.hasta, clave: x.clave });
    assert.equal(d.locales.length, 2); assert.equal(d.semanas.reduce((s, y) => s + y.uds, 0), 7); assert.deepEqual(d.horas, [{ hora: 10, uds: 6 }]);
  });
  test("si solo se pide hoy, se dice; el día de hoy nunca entra a medias", async () => {
    assert.equal((await todo({ desde: "2026-12-24", hasta: "2026-12-24" })).vacio, "hoy");
    assert.equal((await todo({ desde: "2026-12-01", hasta: "2026-12-31" })).hasta, "2026-12-23");
  });
});
