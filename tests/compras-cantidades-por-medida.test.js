import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { readFileSync } from 'node:fs';
import { medidaDeCompra, cantidadesDeCompra, fusionarCantidades, importesDeCompra } from '../src/modules/facturas/cantidades-compra.js';
import { grupoDeSQL } from '../src/modules/facturas/lineas.js';
import { fusionarGrupos } from '../src/modules/facturas/compras-fusion.js';

const server = readFileSync(new URL('../server.js', import.meta.url), 'utf8');
const panel = readFileSync(new URL('../public/panel/app.js', import.meta.url), 'utf8');
const lista = server.slice(server.indexOf('async function comprasDeLocal('), server.indexOf('app.get("/api/facturas/compras"'));
const historico = server.slice(server.indexOf('app.get("/api/facturas/compras/producto"'), server.indexOf('// ── Pagos: qué hay que pagar'));

test('las formas de escribir un envase se cuentan juntas', () => {
  for (const u of ['CAJ', 'cj', 'Cajas', 'caixa', 'caja']) assert.equal(medidaDeCompra(u), 'caja', u);
  for (const u of ['BRL', 'barril']) assert.equal(medidaDeCompra(u), 'barril', u);
  assert.equal(medidaDeCompra('KG'), 'kg');
  assert.equal(medidaDeCompra('U'), 'ud');
  for (const u of ['', null, undefined, 'XXXX', 'SL']) assert.equal(medidaDeCompra(u), null, String(u));
});

test('cada medida se suma con la suya: 24 cajas y 6 botellas nunca son 30', () => {
  const r = cantidadesDeCompra([{ unidad: 'CAJ', cantidad: 20 }, { unidad: 'caja', cantidad: 4 }, { unidad: 'botella', cantidad: 6 }]);
  assert.deepEqual(r.map(m => [m.unidad, m.cantidad]), [['caja', 24], ['botella', 6]]);
});

test('una devolución resta y una cantidad ilegible se cuenta aparte, no vale cero', () => {
  const [m] = cantidadesDeCompra([{ unidad: 'kg', cantidad: 10 }, { unidad: 'kg', cantidad: -2.5 }, { unidad: 'kg', cantidad: null, dudosa: true }]);
  assert.equal(m.cantidad, 7.5); assert.equal(m.veces, 3); assert.equal(m.sinCantidad, 1); assert.equal(m.dudosas, 1);
});

test('lo que no trae medida se enseña al final y sin mezclarse', () => {
  const r = cantidadesDeCompra([{ unidad: null, cantidad: 3 }, { unidad: 'kg', cantidad: 1 }]);
  assert.equal(r[0].unidad, 'kg'); assert.equal(r[1].unidad, null); assert.equal(r[1].cantidad, 3);
});

test('dos locales juntos dan lo mismo que contados de una vez', () => {
  const a = [{ unidad: 'CAJ', cantidad: 2.1 }, { unidad: 'ud', cantidad: 1 }], b = [{ unidad: 'caja', cantidad: 3.2, dudosa: true }];
  assert.deepEqual(fusionarCantidades([cantidadesDeCompra(a), cantidadesDeCompra(b)]), cantidadesDeCompra([...a, ...b]));
  const g = (medidas, importe, alb) => grupoDeSQL({ clave: 'x', veces: medidas.length, unidades: ['caja'], concantidad: 1, conimporte: 1, importe, importealbaranes: alb, medidas, ultima: '2026-12-01' });
  const [f] = fusionarGrupos([[g(a, 10, 4)], [g(b, 5, 0)]]);
  assert.equal(f.cantidades.find(m => m.unidad === 'caja').cantidad, 5.3);
  assert.equal(f.importe, 15); assert.equal(f.importeAlbaranes, 4);
});

test('los euros dicen cuánto está aún en albaranes y qué no trae precio', () => {
  const r = importesDeCompra([{ tipo: 'factura', factura_id: 1, importe: 10.1 }, { tipo: 'albaran', factura_id: 2, importe: 5.05 }, { tipo: 'albaran', factura_id: 2, importe: null }]);
  assert.deepEqual(r, { importe: 15.15, importeAlbaranes: 5.05, albaranes: 1, sinImporte: 1 });
});

test('la lista y el histórico cuentan los mismos documentos', () => {
  assert.match(lista, /condLin\.push\(COMPRA_QUE_CUENTA\)/);
  assert.match(historico, /const cond = \[COMPRA_QUE_CUENTA\]/);
  assert.equal((server.match(/const COMPRA_QUE_CUENTA/g) || []).length, 1);
  const regla = server.slice(server.indexOf('const COMPRA_QUE_CUENTA'), server.indexOf('function facturasWhere'));
  assert.match(regla, /factura_mensual_id IS NULL AND NOT f\.ticket_mensual_pendiente/);
  assert.match(regla, /'duda','duplicado','duplicada'/);
  assert.match(regla, /NOT \$\{ALBARAN_YA_CONTADO\}/);
  assert.match(historico, /localesScope\(req\)/, 'con varios locales el histórico no puede enseñar los demás');
  assert.doesNotMatch(historico, /LIMIT 500/, 'los totales salen de todas las compras, no de las 500 últimas');
});

test('un albarán no se descuenta si su factura no tiene ni una línea', () => {
  const desde = server.indexOf('const ALBARAN_YA_CONTADO');
  assert.match(server.slice(desde, server.indexOf('`;', desde)), /EXISTS \(SELECT 1 FROM factura_lineas fl WHERE fl\.factura_id = ff\.id\)/);
});

test('la pantalla enseña cada medida con su plural', () => {
  const ctx = vm.createContext({ esc: String, num: String, eur2: String });
  vm.runInContext(panel.slice(panel.indexOf('const COMP_PLURAL'), panel.indexOf('function compPrecioCelda(')), ctx);
  const html = ctx.compCantidadCelda({ cantidad: null, veces: 3, cantidades: cantidadesDeCompra([{ unidad: 'BRL', cantidad: 5 }, { unidad: 'caja', cantidad: 1 }, { unidad: 'caja', cantidad: null }]) });
  assert.match(html, /5 <i class="mut"[^>]*>barriles/); assert.match(html, /1 <i class="mut"[^>]*>caja</); assert.match(html, /1 por revisar/);
});
