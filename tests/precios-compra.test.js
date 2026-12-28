import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { alMes, mirarPrecios, formato, lineaFiable } from "../src/modules/facturas/precios-compra.js";
import { conEsquema, disponible, motivoSalto } from "./helpers/pgtmp.js";
import { crearPreciosCompra, PRECIOS_COMPRA_SCHEMA } from "../src/routes/precios-compra.js";

const hoy = "2026-12-28"; let n = 0;
const c = (fecha, precio, mas = {}) => { n++; const x = { linea_id: n, factura_id: n, clave: "barril", nombre: "Barril", proveedor: "Damm", local: "Blanes", unidad: "barril", cantidad: 10, ...mas }; return { fecha, precio, importe: precio * x.cantidad, ...x }; };
const antes = (precio, mas) => ["2026-10-05", "2026-10-20", "2026-11-05", "2026-11-20"].map((f) => c(f, precio, mas));
const mirar = (l, o = {}) => mirarPrecios(l, { hoy, ...o });

test("una subida sale con lo que cuesta al mes, y una sola compra vale si antes no se movía", () => {
  const r = mirar([...antes(35.27), c("2026-12-15", 36.40)]);
  assert.equal(r.subidas.length, 1);
  const p = r.subidas[0].productos[0];
  assert.deepEqual([p.antes, p.ahora, p.pct, p.desde], [35.27, 36.4, 3.2, "2026-12-15"]);
  assert.ok(r.subidas[0].alMes > 15 && r.subidas[0].alMes < 25, String(r.subidas[0].alMes)); // octubre y noviembre, 20 barriles cada uno × 1,13 €
});
test("lo que se compra al mes sale de meses enteros: la factura de fin de septiembre no cuenta en octubre", () => {
  const l = [["2026-09-30", 60], ["2026-10-10", 20], ["2026-10-31", 12], ["2026-11-20", 46], ["2026-12-10", 31]].map(([fecha, cantidad]) => ({ fecha, cantidad }));
  assert.equal(alMes(l, hoy), 39);                       // (32 + 46) / 2
  assert.equal(alMes(l.slice(3), hoy), 46);              // empezó en noviembre
  assert.equal(alMes(l.slice(4), hoy), 31);              // empezó este mes: no se estira
});
test("no se inventa una subida: precio que va y viene, pocas compras, poca diferencia o de hace mucho", () => {
  assert.equal(mirar([c("2026-11-01", 2), c("2026-11-08", 3), c("2026-11-15", 2), c("2026-11-22", 3), c("2026-12-01", 3)]).subidas.length, 0);
  assert.equal(mirar([c("2026-11-01", 2), c("2026-12-01", 3)]).subidas.length, 0);
  assert.equal(mirar([...antes(100), c("2026-12-15", 102)]).subidas.length, 0);
  assert.equal(mirar([c("2026-06-01", 10), c("2026-06-10", 10), c("2026-06-20", 10), c("2026-07-01", 12), c("2026-12-01", 12)]).subidas.length, 0);
  assert.equal(mirar([c("2026-11-01", 1.4), c("2026-11-08", 1.45), c("2026-11-15", 1.5), c("2026-12-01", 1.8)]).subidas.length, 0, "la fruta de un día suelto no es una subida");
});
test("un salto enorme se aparta como posible lectura mala, sin sumar", () => {
  const r = mirar([...antes(4.6), c("2026-12-15", 10.95), c("2026-12-18", 10.95)]);
  assert.equal(r.subidas.length, 0); assert.equal(r.raras.length, 1);
});
test("solo cuentan líneas que cuadran: cantidad × precio = importe, sin dudas y que sean mercancía", () => {
  assert.equal(lineaFiable(c("2026-12-01", 5)), true);
  assert.equal(lineaFiable({ ...c("2026-12-01", 5), importe: 12 }), false);
  assert.equal(lineaFiable({ ...c("2026-12-01", 5), dudosa: true }), false);
  assert.equal(lineaFiable({ ...c("2026-12-01", 5), nombre: "PORTES" }), false);
  assert.equal(lineaFiable({ ...c("2026-12-01", 5), fecha: null }), false);
  // En un ticket el precio leído lleva IVA y el que se compara, no: el cuadre se mira con el leído.
  assert.equal(lineaFiable({ ...c("2026-12-01", 10), precio_leido: 11, importe: 110 }), true);
});
test("cajas y unidades no se mezclan", () => {
  assert.equal(mirar([...antes(1.2, { unidad: "ud" }), c("2026-12-10", 28, { unidad: "caja" }), c("2026-12-15", 28, { unidad: "caja" })]).subidas.length + mirar([...antes(1.2, { unidad: "ud" }), c("2026-12-15", 28, { unidad: "caja" })]).raras.length, 0);
});
test("ya hablado: se calla hasta que vuelve a subir", () => {
  const l = [...antes(35), c("2026-12-10", 37)], id = mirar(l).subidas[0].productos[0].id;
  assert.equal(mirar(l, { vistos: new Map([[id, 37]]) }).subidas.length, 0);
  assert.equal(mirar([...l, c("2026-12-20", 39), c("2026-12-22", 39)], { vistos: new Map([[id, 37]]) }).subidas.length, 1);
});
test("el aviso propio de un producto manda sobre el 3 % de la casa", () => {
  assert.equal(mirar([...antes(100), c("2026-12-15", 106)], { umbrales: new Map([["barril", 10]]) }).subidas.length, 0);
});
test("entre locales, solo si los dos precios han convivido", () => {
  const L = (precio) => ["2026-10-01", "2026-11-01", "2026-12-10"].map((f) => c(f, precio, { local: "Lloret" }));
  const r = mirar([...["2026-10-02", "2026-11-02", "2026-12-12"].map((f) => c(f, 2.1)), ...L(2.5)]);
  assert.equal(r.locales.length, 1); assert.equal(r.locales[0].barato.local, "Blanes"); assert.equal(r.locales[0].caros[0].local, "Lloret");
  // Blanes ya ha comprado con la subida y Lloret todavía no: Lloret no paga menos.
  assert.equal(mirar([...antes(22), c("2026-12-16", 24), c("2026-12-18", 24), ...["2026-11-10", "2026-12-01"].map((f) => c(f, 22, { local: "Lloret" }))]).locales.length, 0);
});
test("entre proveedores: el que no ha comprado desde la subida queda por confirmar", () => {
  const nova = (f) => c(f, 35.27, { proveedor: "Nova" });
  const r = mirar([...antes(35.27), c("2026-12-15", 36.4), nova("2026-11-20"), nova("2026-12-07")]);
  assert.equal(r.proveedores.length, 1); assert.equal(r.proveedores[0].barato.proveedor, "Nova"); assert.equal(r.proveedores[0].sinConfirmar, true);
});
test("dos nombres distintos se preguntan; no se comparan hasta que alguien dice que sí", () => {
  const l = [c("2026-12-10", 24, { clave: "voll ddi", nombre: "VOLL DAMM 33CL RET C24", unidad: "caja" }), c("2026-12-09", 22, { clave: "voll nova", nombre: "1/3 VOLL DAMM", unidad: "caja", proveedor: "Nova" }),
    c("2026-12-09", 25, { clave: "voll 50", nombre: "VOLL DAMM 50CL", unidad: "caja", proveedor: "Nova" })];
  const r = mirar(l); assert.equal(r.proveedores.length, 0);
  assert.deepEqual(r.dudas.map((d) => [d.a.clave, d.b.clave]), [["voll nova", "voll ddi"]]); // el de 50 cl no es el de 33
  const si = mirar(l, { parejas: [{ a: "voll ddi", b: "voll nova", igual: true }] });
  assert.equal(si.dudas.length, 0); assert.equal(si.proveedores[0].barato.proveedor, "Nova");
  const no = mirar(l, { parejas: [{ a: "voll ddi", b: "voll nova", igual: false }] });
  assert.equal(no.dudas.length + no.proveedores.length, 0);
});
test("el formato se lee del nombre", () => {
  assert.deepEqual(formato("VERI 1/3 S/R 35u."), { medida: 33, cuantos: 35 });
  assert.deepEqual(formato("Agua Veri 1/3  35ud"), { medida: 33, cuantos: 35 });
  assert.deepEqual(formato("AGUA VERI 50CL RET C20"), { medida: 50, cuantos: 20 });
  assert.equal(formato("Agua Veri 1.5l").medida, formato("VERI 1.5 S/R 12u.").medida);
});
test("solo Dirección y quien lleva la contabilidad de todos los locales", () => {
  const s = readFileSync("server.js", "utf8");
  assert.match(s, /registrarPreciosCompra\(app, \{ auth: \[requireAuth\(\["direccion", "contabilidad"\]\), soloMandaContabilidad\]/);
  assert.match(s, /precios:mandaEnContabilidad\(req\.user\)\?/);
  const m = readFileSync("src/routes/precios-compra.js", "utf8");
  assert.doesNotMatch(m, /UPDATE factura|DELETE|INSERT INTO (factura|producto)/i, "solo lee las facturas");
});
test("con base de datos: lee las facturas, avisa en la campana y guarda lo hablado", async (t) => {
  if (!await disponible()) return t.skip(motivoSalto()); const db = await conEsquema();
  try {
    await db.raw(`CREATE TABLE facturas(id INT PRIMARY KEY,fecha TEXT,proveedor TEXT,local TEXT,lineas_iva_incluido BOOLEAN,base_imponible NUMERIC,cuota_iva NUMERIC);
      CREATE TABLE factura_lineas(id INT PRIMARY KEY,factura_id INT,clave TEXT,descripcion TEXT,unidad TEXT,cantidad NUMERIC,precio_unitario NUMERIC,importe NUMERIC,dudosa BOOLEAN,catalogo JSONB);
      CREATE TABLE producto_alias(clave TEXT,producto_id INT,descartado BOOLEAN); CREATE TABLE productos_canonicos(id INT,nombre TEXT); CREATE TABLE facturas_umbral_producto(clave TEXT,margen NUMERIC);` + PRECIOS_COMPRA_SCHEMA);
    let i = 0; for (const [f, p] of [["2026-10-05", 35], ["2026-10-20", 35], ["2026-11-05", 35], ["2026-12-15", 40]]) { i++;
      await db.raw("INSERT INTO facturas VALUES($1,$2,'Damm','Blanes',false,0,0)", [i, f]); await db.raw("INSERT INTO factura_lineas VALUES($1,$1,'barril','Barril','barril',30,$2::numeric,$2::numeric*30,false,NULL)", [i, p]); }
    const precios = crearPreciosCompra({ dbAll: async (s, p) => (await db.raw(s, p)).rows, hoy: () => hoy });
    const [a] = await precios.avisos(); assert.equal(a.id, "precios:Damm"); assert.equal(a.sev, "imp"); assert.match(a.detalle, /€ más al mes/);
    const p = (await precios.ver()).subidas[0].productos[0];
    await db.raw("INSERT INTO compras_precios_vistos(clave,proveedor,precio) VALUES($1,'Damm',$2)", [p.id, p.ahora]);
    precios.olvidar(); assert.equal((await precios.avisos()).length, 0);
  } finally { await db.fin(); }
});
