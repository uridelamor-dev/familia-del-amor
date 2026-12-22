import test from 'node:test';
import assert from 'node:assert/strict';
import { nombresConocidos, identificarProducto, cargarNombresConocidos } from '../src/modules/facturas/nombre-conocido.js';

// facturas.js arrastra dependencias que en local pueden faltar: ahí se salta solo este test.
const facturas = await import('../facturas.js').catch((e) => { if (e.code !== 'ERR_MODULE_NOT_FOUND') throw e; return null; });

const conocidos = nombresConocidos([
  { codigo: 'ED30', clave: 'estrella damm 30l barril', descripcion: 'ESTRELLA DAMM 30L BARRIL', veces: 90 },
  { codigo: 'ED30', clave: 'turia 20l barril', descripcion: 'TURIA 20L BARRIL', veces: 1 },
  { codigo: 'FD13', clave: 'free damm 33cl ret c24', descripcion: 'FREE DAMM 33CL RET C24', veces: 30 },
  { codigo: 'FDT13', clave: 'free damm tostada 33cl ret c24', descripcion: 'FREE DAMM TOSTADA 33CL RET C24', veces: 30 },
  { codigo: 'X1', clave: 'pan', descripcion: 'PAN', veces: 1 }, { codigo: 'X1', clave: 'pan de ajo', descripcion: 'PAN DE AJO', veces: 1 },
  { codigo: 'V9', clave: 'ref:B67210948:V9', descripcion: 'VIEJA', veces: 9 },
]);

test('un nombre mal leído con el código bueno va a la ficha de siempre, y se guarda lo que ponía', () => {
  const r = identificarProducto('ESTRELLA DAMM 24L BARRIL', 'ed30', conocidos);
  assert.deepEqual(r, { descripcion: 'ESTRELLA DAMM 30L BARRIL', clave: 'estrella damm 30l barril', leido: 'ESTRELLA DAMM 24L BARRIL' });
});
test('un nombre que ya existe gana a un código mal leído', () => {
  assert.equal(identificarProducto('FREE DAMM 33CL RET C24', 'FDT13', conocidos).clave, 'free damm 33cl ret c24');
});
test('un código no convierte un producto en otro que no se le parece, ni decide si está repartido', () => {
  assert.equal(identificarProducto('ACEITE OLIVA 5L', 'ED30', conocidos).leido, null);
  assert.equal(identificarProducto('PAN RALLADO', 'X1', conocidos).leido, null);
  assert.equal(identificarProducto('VIEJA COSA', 'V9', conocidos).clave, 'vieja cosa');
});
test('sin nada conocido, la ficha es el nombre', () => {
  assert.equal(identificarProducto('Agua Veri 1,5 L', 'VE32SP', undefined).clave, 'agua veri 1 5 l');
});
test('si la consulta falla no se pierde el detalle', async () => {
  const r = await cargarNombresConocidos(async () => { throw new Error('x'); }, 'B67210948');
  assert.equal(r.claves.size, 0);
});
test('al guardar, la línea entra en la ficha conocida y nunca con clave «ref:»', { skip: !facturas }, async () => {
  const filas = [];
  await facturas.guardarLineas(async (sql, p) => { if (/INSERT INTO factura_lineas/.test(sql)) filas.push(p); }, 1,
    { nif_proveedor: 'B67210948', base_imponible: 35.27, tipo: 'factura',
      lineas: [{ descripcion: 'ESTRELLA DAMM 33L BARRIL', cantidad: 1, unidad: 'barril', precio_unitario: 35.27, importe: 35.27, codigo_proveedor: 'ED30' }] },
    '2026-12-22', { conocidos });
  assert.equal(filas.length, 1);
  assert.equal(filas[0][2], 'ESTRELLA DAMM 30L BARRIL');
  assert.equal(filas[0][12], 'estrella damm 30l barril');
  assert.equal(JSON.parse(filas[0][16]).nombre_leido, 'ESTRELLA DAMM 33L BARRIL');
});
