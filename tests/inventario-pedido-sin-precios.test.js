import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const src = readFileSync(new URL("../server.js", import.meta.url), "utf8");
// Se evalúan las tres funciones tal cual están en server.js (sin arrancar el servidor).
const ini = src.indexOf("const CLAVES_PRECIO_PEDIDO");
const fin = src.indexOf("app.get(\"/api/inventario/mensual\"");
const { sinPreciosPedido, sinPreciosPieza } = new Function(src.slice(ini, fin) + "\nreturn { sinPreciosPedido, sinPreciosPieza };")();

test("el encargado no recibe ningún precio del pedido, ni anidado", () => {
  const lineas = [{ nombre: "Tomate", cantidad_final: 4, unidad: "kg", precio_neto: 1.23 }];
  const pieza = { canal: "whatsapp", total: 615, partidas: [{ nombre: "Tomate", cantidad_final: 4, estimado_centimos: 615, total: 615 }] };
  assert.deepEqual(sinPreciosPedido(lineas), [{ nombre: "Tomate", cantidad_final: 4, unidad: "kg" }]);
  const p = sinPreciosPieza(pieza);
  assert.equal(p.oculto, "precios");
  assert.equal(JSON.stringify(p).match(/615|1\.23|total|estimado/), null);
  assert.equal(p.partidas[0].cantidad_final, 4);
});

test("las tres salidas del pedido aplican el filtro al encargado (detalle, PDF y albaranes)", () => {
  assert.match(src, /lineas: enc \? sinPreciosPedido\(lineas\) : lineas, pieza: enc \? sinPreciosPieza\(pieza\) : pieza/);
  assert.match(src, /pdfPedido\(ped,nombre,req\.user\?\.rol==="encargado"\?sinPreciosPieza\(pieza\):pieza\)/);
  assert.match(src, /req\.user\?\.rol === "encargado" \? data\.map\(\(\{total,\.\.\.a\}\)=>a\) : data/);
});

test("borrar proveedor o producto de inventario con historial se bloquea y deja copia", () => {
  assert.match(src, /este proveedor tiene \$\{uso\.sesiones\} recuento/);
  assert.match(src, /ficAuditar\("inv_proveedores", p\.id, "borrar"/);
  assert.match(src, /ficAuditar\("inv_productos", prod\.id, "borrar"/);
});
