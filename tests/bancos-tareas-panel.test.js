import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { gastos, ingresos } from '../src/modules/bancos/clasificacion.js';
const lee = (f) => readFileSync(new URL('../' + f, import.meta.url), 'utf8');
const pantalla = lee('public/panel/bancos-tareas.js'), bancos = lee('public/panel/bancos.js');

test('cada respuesta de la pantalla es una categoría que el servidor admite, y no falta ninguna de uso normal', () => {
  const trozo = pantalla.slice(pantalla.indexOf('const BT_SALE'), pantalla.indexOf('const btNombre'));
  const { sale, entra } = new Function(trozo + ';return {sale:BT_SALE.map(x=>x[1]),entra:BT_ENTRA.map(x=>x[1])};')();
  const comunes = ['Pago a proveedor', 'Transferencia entre cuentas', 'Otros'];
  for (const c of sale) assert.ok([...gastos, ...comunes].includes(c), c);
  for (const c of entra) assert.ok([...ingresos, ...comunes].includes(c), c);
  assert.deepEqual(gastos.filter((c) => !sale.includes(c)), ['Alquileres sin factura', 'Suministros sin factura'], 'todo lleva factura');
  assert.deepEqual(ingresos.filter((c) => !entra.includes(c)), []);
});
test('Bancos se abre en las tareas y la vista anterior sigue en Ajustes', () => {
  assert.match(lee('public/panel/app.js'), /bancos: loadBancosInicio,/);
  assert.match(bancos, /async function loadBancos\(\)\{\n if\(BANCO\.vista==='tareas'\)return btCargar\(\)/);
  assert.match(bancos, /async function banCargar\(\)\{\n if\(BANCO\.vista==='tareas'\)return btCargar\(\)/);
  assert.match(pantalla, /BANCO\.vista='detalle'/);
});
test('contestar «igual» solo viene marcado cuando el concepto dice qué es', () => {
  assert.match(pantalla, /if\(BT\.igual==null\)BT\.igual=!!m\.parece;/);
});
