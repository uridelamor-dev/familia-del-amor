// Qué se vende: la parte pura (leer facturas, comparar fechas, juntar nombres) y lo que ve la pantalla.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";
import { leerJornada, claveProducto, nombreProducto, periodoAnterior, tanda, ultimaCerrada, cobertura, nombreFamilia } from "../src/modules/agora/productos-diarios.js";

const L = (n, q, t, x = {}) => ({ ProductName: n, Quantity: q, TotalAmount: t, CreationDate: "2026-12-20T21:10:00", FamilyName: "Tapas", ...x });
const F = (lines, total, x = {}) => ({ DocumentType: "BasicInvoice", Totals: { GrossAmount: total }, InvoiceItems: [{ Lines: lines }], ...x });

test("una devolución resta, venga en positivo o en negativo; lo anulado no cuenta", () => {
  const v = F([L("Braves", 2, 10)], 10);
  for (const d of [F([L("Braves", 1, 5)], 5, { RelatedInvoice: { Number: 1 } }), F([L("Braves", -1, -5)], -5, { DocumentType: "BasicRefund" })]) {
    const r = leerJornada({ Invoices: [v, d, F([L("Braves", 9, 90)], 90, { Canceled: true })] });
    assert.deepEqual([r.facturas, r.total, r.filas[0].uds, r.filas[0].centimos], [1, 500, 1, 500]);
  }
});
test("lo que no suman las líneas queda a la vista, y una respuesta rara no es un día vacío", () => {
  const r = leerJornada([F([L("Café", 1, 1.5)], 1.2)]);
  assert.deepEqual([r.total, r.detalle], [120, 150]);
  assert.equal(leerJornada({ error: "x" }), null);
});
test("la hora es la de la línea; sin hora no se inventa", () => {
  const h = (x) => leerJornada([F([L("Café", 1, 1, x)], 1)]).filas[0].hora;
  assert.equal(h({}), 21); assert.equal(h({ CreationDate: null }), -1); assert.equal(h({ CreationDate: "2026-12-20T20:10:00Z" }), 21);
});
test("junta las mismas palabras en otro orden, y nada más", () => {
  assert.equal(claveProducto("Copa Cervesa"), claveProducto("CERVESA  copa"));
  assert.notEqual(claveProducto("Café con leche"), claveProducto("Cafè amb llet"));
  assert.equal(nombreProducto("Cerveza", "Copa"), "Cerveza · Copa"); assert.equal(nombreProducto("Copa cerveza", "Copa"), "Copa cerveza"); assert.equal(nombreProducto("Café", "Unidad"), "Café");
});
test("con qué se compara", () => {
  const p = (a, b, m) => Object.values(periodoAnterior(a, b, m)).join(" ");
  assert.equal(p("2026-12-01", "2026-12-23", "anterior"), "2026-11-01 2026-11-23");
  assert.equal(p("2026-11-01", "2026-11-30", "anterior"), "2026-10-01 2026-10-31");
  assert.equal(p("2026-03-01", "2026-03-30", "anterior"), "2026-02-01 2026-02-28");
  assert.equal(p("2026-01-01", "2026-01-31", "anterior"), "2025-12-01 2025-12-31");
  assert.equal(p("2026-11-01", "2026-11-30", "ano"), "2025-11-01 2025-11-30");
  assert.equal(p("2026-12-17", "2026-12-23", "anterior"), "2026-12-10 2026-12-16");
  assert.equal(p("2026-12-19", "2026-12-20", "ano"), "2025-12-20 2025-12-21");       // sábado y domingo
});
test("cuándo se lee: de madrugada mucho, en servicio nada", () => {
  assert.deepEqual([3, 10, 14, 21, 0].map(tanda), [8, 3, 0, 0, 0]);
  assert.equal(ultimaCerrada("2026-12-24", 3), "2026-12-22"); assert.equal(ultimaCerrada("2026-12-24", 7), "2026-12-23");
  assert.equal(cobertura(new Set(), new Set()).completo, false);
});
test("en la pantalla: suben, bajan y casi nada salen de lo comparable", () => {
  const nada = () => {}, c = vm.createContext({ document: { addEventListener: nada }, Intl, esc: String, num: String, eur: String, nombreCortoLocal: String, todayStr: () => "2026-12-24", addDaysStr: (d, n) => new Date(Date.parse(d + "T12:00:00Z") + n * 864e5).toISOString().slice(0, 10) });
  vm.runInContext(readFileSync("public/panel/analitica-productos.js", "utf8") + ";this.api={QSV,qsvLista,qsvRango,qsvCambio};", c);
  const { QSV, qsvLista, qsvRango, qsvCambio } = c.api, P = (nombre, uds, udsC, udsA) => ({ nombre, familia: "", uds, c: uds * 100, udsC, cC: udsC * 100, udsA, cA: udsA * 100 });
  const d = { dias: 28, productos: [P("Sube", 50, 40, 10), P("Baja", 20, 20, 30), P("Raro", 3, 3, 3), P("Ya no", 0, 0, 8)] }, n = (v) => [...qsvLista(d, v)].map((x) => x.nombre).join();
  assert.equal(n("suben"), "Sube"); assert.equal(n("bajan"), "Baja,Ya no"); assert.equal(n("poco"), "Raro"); assert.equal(n("mas"), "Sube,Baja,Raro");
  assert.match(qsvCambio(5, 0), /Nuevo/);
  QSV.periodo = "pasado"; assert.deepEqual({ ...qsvRango("2027-01-01") }, { desde: "2026-12-01", hasta: "2026-12-31" });
  QSV.periodo = "mes"; assert.deepEqual({ ...qsvRango("2027-01-01") }, { desde: "2027-01-01", hasta: "2027-01-01" });
});
test("la familia, sin el número del TPV", () => {
  assert.deepEqual(["7# MENÚ", "1#CAFÉ", "TAPAS", "", null].map(nombreFamilia), ["Menú", "Café", "Tapas", "", ""]);
});
test("la variante sale con su nombre, sin repetirlo; un punto de más no parte el producto", () => {
  const n = nombreProducto;
  assert.equal(n("BIKINI", "BIKINI TRUFADO"), "BIKINI TRUFADO");
  assert.equal(n("CAFE C/LECHE SPECIAL", "CAFE C/LECHE AVENA"), "CAFE C/LECHE AVENA");
  assert.equal(n("B. BACO", "B.BACO/FOMATGE"), "B.BACO/FOMATGE");        // con queso es otro bocadillo
  assert.equal(n("CAFE CON LECHE", "CAFE CON LECHE."), "CAFE CON LECHE");
  assert.equal(n("1/2 B.TRUITA FRANCESA", "1/2 B.TRUITA FRANCESA."), "1/2 B.TRUITA FRANCESA");
  assert.equal(n("Vermut", "Verm. Negro"), "Vermut · Verm. Negro"); assert.equal(n("Olives", "Mix"), "Olives · Mix");
});
