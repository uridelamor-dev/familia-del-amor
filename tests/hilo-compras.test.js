import test from "node:test";
import assert from "node:assert/strict";
import { hiloCompras, pagoDe } from "../src/modules/facturas/hilo-compras.js";

const B = "La Tapeta - Blanes", G = "La Tapeta - Girona", T = "Tribeca - Palafolls", SLU = "Del Amor Uriel SLU", hoy = "2027-01-02";
const locales = [{ local: B, empresa: SLU }, { local: G, empresa: SLU }, { local: T, empresa: "Mateu" }];
let n = 0;
const alb = (x) => ({ id: ++n, tipo: "albaran", local: B, fecha: "2026-11-05", proveedor: "Bon Pa 2003, S.L.", total: 100, ...x });
const fac = (x) => ({ ...alb({ tipo: "factura", fecha: "2026-11-30", vencimiento: "2026-12-15", pagado: 0 }), ...x });
const ver = (documentos, mas = {}) => hiloCompras({ hoy, documentos, locales, extractos: { [SLU]: "2026-12-31" }, ...mas });
const fila = (d, periodo, prov = /bon pa/i) => { const l = d.filas.filter((g) => g.periodo === periodo && prov.test(g.proveedor)); return l.find((g) => g.albaranes) || l[0]; };

test("albarán sin factura: falta, está por unir o aún se espera", () => {
  assert.equal(fila(ver([alb()]), "2026-11").pedir, 1);
  // La factura está (con otro nombre comercial, pero el mismo NIF): falta unirlo.
  assert.equal(fila(ver([alb({ nif: "B-12345678" }), fac({ nif: "ESB12345678", proveedor: "BON PA" })]), "2026-11").unir, 1);
  // Salen en la misma fila aunque el nombre no sea igual; y nuestro propio NIF, mal leído como del proveedor, no junta a nadie.
  assert.equal(ver([alb({ nif: "B12345678" }), fac({ nif: "B12345678", proveedor: "BON PA" })]).filas.length, 1);
  assert.equal(ver([alb({ nif: "B70799135" }), fac({ nif: "B70799135", proveedor: "Otro" })]).filas.length, 2);
  // Cada local tiene la suya: la de Girona no vale para Blanes. Mirando solo Blanes no sale lo de Girona.
  const solo = ver([alb(), fac({ local: G })], { ver: [B] }); assert.deepEqual([solo.filas.length, solo.filas[0].pedir], [1, 1]);
  // La factura de noviembre no es la de los albaranes de octubre; la de primeros de mes, sí.
  assert.equal(fila(ver([alb({ fecha: "2026-10-20" }), fac()]), "2026-10").pedir, 1);
  assert.equal(fila(ver([alb({ fecha: "2026-10-20" }), fac({ fecha: "2026-11-02" })]), "2026-10").unir, 1);
  // Una factura anterior a la entrega tampoco.
  assert.equal(fila(ver([alb({ fecha: "2026-11-20" }), fac({ fecha: "2026-11-10" })]), "2026-11").pedir, 1);
  // El mes acaba de cerrar: la factura llega a primeros.
  const dic = [alb({ fecha: "2026-12-20" })]; assert.equal(fila(ver(dic), "2026-12").espera, 1);
  assert.equal(fila(ver(dic, { hoy: "2027-01-11" }), "2026-12").pedir, 1);
});
test("lo ya unido no se pide, también si la factura quedó fuera de la lectura", () => {
  const f = fac({ id: 900, pagado: 1 }), d = ver([alb({ conciliado_con: "900" }), f]);
  assert.deepEqual([fila(d, "2026-11").unidos, fila(d, "2026-11").estado, fila(d, "2026-11").dice], [1, "bien", "Todo pagado"]);
  assert.equal(fila(ver([alb({ conciliado_con: "77", vinculado: true })]), "2026-11").pedir, 0);
  assert.equal(fila(ver([alb({ conciliado_con: "77", vinculado: false })]), "2026-11").pedir, 1);   // vínculo a una factura que ya no está
  assert.equal(fila(ver([alb({ factura_mensual_id: 5 })]), "2026-11").unidos, 1);
});
test("un pago solo «no se ve» si el extracto ya pasa de su fecha", () => {
  const f = { total: 10, vencimiento: "2026-12-15", pagado: 0 };
  assert.equal(pagoDe(f, { hoy, extracto: "2026-12-31" }), "falta");
  assert.equal(pagoDe(f, { hoy, extracto: "2026-12-17" }), "extracto");   // por debajo de los 3 días de margen
  assert.equal(pagoDe(f, { hoy, extracto: undefined }), "falta");
  assert.equal(pagoDe({ ...f, pagado: 1 }, { hoy }), "pagada");
  assert.equal(pagoDe({ ...f, vencimiento: "2027-01-02" }, { hoy }), "toca");
  assert.equal(pagoDe({ ...f, vencimiento: null }, { hoy }), "sin_fecha");
  assert.equal(pagoDe({ ...f, total: -5 }, { hoy }), "abono");
});
test("los pedidos de prueba no cuentan y el que no llega se reclama", () => {
  const p = (x) => ({ id: 1, local: B, proveedor: "Bon Pa 2003", estado: "APPROVED", creado_en: "2026-12-20T10:00:00Z", entrega_deseada: "2026-12-22", ...x });
  const d = ver([], { pedidos: [p(), p({ prueba: true }), p({ estado: "CANCELLED" }), p({ estado: "DRAFT" }), p({ estado: "RECEIVED" })] });
  assert.deepEqual([fila(d, "2026-12").pedidos, fila(d, "2026-12").pedidosTarde], [2, 1]);
  assert.equal(d.tareas[0].tipo, "pedido");
  assert.equal(ver([], { pedidos: [p({ entrega_deseada: "2027-01-01" })] }).tareas.length, 0);
});
test("resumen del mes, tareas de todos los meses y quien deja de traer albarán", () => {
  const d = ver([alb(), alb({ proveedor: "Tupinamba, S.A.", local: G }), alb({ fecha: "2026-10-03" }), fac({ proveedor: "Agua", pagado: 1 })], { recuentos: [{ local: B, dia: "2026-11-29" }] });
  const nov = d.meses.find((m) => m.periodo === "2026-11");
  assert.deepEqual([nov.pasos.inventario, nov.pasos.albaran, nov.pasos.factura, nov.pasos.pagada, nov.proveedoresPedir], [1, 2, 1, 1, 2]);
  assert.deepEqual(nov.locales.map((l) => l.local), [B, G]);
  const t = d.tareas.find((x) => x.tipo === "pedir"); assert.deepEqual([t.n, t.docs, t.importe, t.meses], [2, 3, 30000, ["2026-11", "2026-10"]]);
  assert.equal(d.ultimo, "2026-12");
  const s = ver([alb({ fecha: "2026-10-03", conciliado_con: "800" }), fac({ id: 800, fecha: "2026-10-31", pagado: 1 }), fac({ pagado: 1 })]);
  assert.deepEqual([fila(s, "2026-11").sinAlbaran, fila(s, "2026-10").sinAlbaran], [1, 0]);
});
test("una factura en Pendientes de revisión no se pide otra vez", () => {
  const rec = (x) => ({ local: B, tipo: "factura", proveedor: "BON PA 2003 SL", fecha: "2026-11-30", ...x }), f = (x) => fila(ver([alb()], { recepciones: [rec(x)] }), "2026-11");
  assert.deepEqual([f().revisar, f().pedir, f().estado], [1, 0, "aviso"]);
  for (const x of [{ tipo: "albaran" }, { local: G }, { proveedor: "Otro" }, { proveedor: null }, { fecha: "2026-12-31" }]) assert.equal(f(x).pedir, 1, JSON.stringify(x));
  assert.deepEqual(ver([alb()], { recepciones: [rec(), rec({ local: G })], ver: [B] }).tareas[0], { tipo: "revision", n: 1, meses: [] });
});
