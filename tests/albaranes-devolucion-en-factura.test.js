import test from 'node:test';
import assert from 'node:assert/strict';
import { albaranParaFactura, facturaVinculable } from '../src/modules/facturas/albaranes-vinculos.js';
const base = { local: 'A', empresa: 'X', nif: 'B08485005', proveedor: 'SERHS' };
const fac = { ...base, tipo: 'factura', total: 949.32, base_imponible: 838.53 };
const dev = { ...base, tipo: 'albaran', numero_factura: 'CV326/128531', total: -6.28, base_imponible: -5.71 };
test('una devolución se enlaza con la factura del mes solo si la factura la cita', () => {
  assert.equal(albaranParaFactura(fac, dev), false);
  assert.equal(albaranParaFactura({ ...fac, referencias_albaranes: ['CV326/128531'] }, dev), true);
  assert.equal(albaranParaFactura({ ...fac, total: -10, base_imponible: -9 }, { ...dev, total: 20, base_imponible: 18 }), false);
});
test('dos facturas comprobadas y distintas («informativa») se pueden enlazar; una dudosa no', () => {
  assert.equal(facturaVinculable({ ...fac, dup_estado: 'informativa' }), true);
  assert.equal(facturaVinculable({ ...fac, dup_estado: 'duda' }), false);
});
