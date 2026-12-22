import test from 'node:test';
import assert from 'node:assert/strict';
import { tareaDe, unMesDespues, tocaPedir, pista, grupoIgual, proveedorDe, repartirTareas, facturasParaPedir, mensajeFacturas, accionSegura } from '../../src/modules/bancos/tareas.js';

const mov = (concepto, importe, extra = {}) => ({ id: 1, cuenta_id: 1, empresa: 'Del Amor Uriel SLU', fecha: '2026-11-12', concepto, importe, categoria: 'Por revisar', revisado: false, coincidencias: 0, ...extra });

test('un pago a proveedor sin factura va a «facturas»; también los recibos fijos', () => {
  assert.equal(tareaDe(mov('TUPINAMBA SA', -55440)), 'fac');
  assert.equal(tareaDe(mov('FACTOR ENERGIA', -9000, { fijo: 'Factor Energía' })), 'fac');
  assert.equal(tareaDe(mov('COMPRA TARJ. 5540XXXXXXXX1234 CONSUM BLANES', -3600)), 'fac');
});
test('lo que no es una compra nunca sale como «falta la factura»', () => {
  for (const c of ['Ret. efectivo  a debito con tarj. en cajero. aut', 'Transferencia realizada', 'TRANSFERENCIA A LAURA GALINDO', 'Bizum', 'PAGARE NUM 1234567',
    'Embargo automatico juzgados', 'IMPUESTOS AJUNTAMENT DE GIRONA', 'SEGUROS ZURICH SEGUROS', 'U12345 / URIEL', 'A COMPTE FACTURES'])
    assert.equal(tareaDe(mov(c, -100)), 'que', c);
});
test('las pistas solo hablan cuando el concepto lo dice', () => {
  assert.equal(pista(mov('Ret. efectivo a debito', -100)), 'Retirada de efectivo');
  assert.equal(pista(mov('Liquidacion remesa de comercios', 100)), 'Cobros de ventas por TPV o datáfono');
  assert.equal(pista(mov('IMPUESTOS AJUNTAMENT DE GIRONA', -100)), 'Tributos locales');
  assert.equal(pista(mov('ABONO TRANSFERENCIA DE DEL AMOR URIEL SLU', 100)), 'Transferencia entre cuentas');
  assert.equal(pista(mov('Transferencia recibida', 100)), null);
  assert.equal(pista(mov('Transferencia realizada', -100)), null);
});
test('solo se ofrece confirmar lo que se puede guardar entero', () => {
  assert.equal(tareaDe(mov('COMISION DIVISA', -10, { sugerencia: { categoria: 'Comisiones y gastos bancarios' } })), 'ok');
  assert.equal(tareaDe(mov('IMPOSICION EFECTIVO', 100, { sugerencia: { categoria: 'Ingreso de efectivo' } })), 'que', 'falta el local');
  assert.equal(tareaDe(mov('NOMINA OCTUBRE', -100, { revision_nomina: 'x', sugerencia: { categoria: 'Sueldos y nóminas', local: 'La Tapeta - Lloret', periodo: '2026-10' } })), 'ok');
  assert.equal(tareaDe(mov('PAG NOMINAS', -100, { revision_nomina: 'Falta detalle', sugerencia: { categoria: 'Sueldos y nóminas' } })), 'que');
  assert.equal(accionSegura(mov('X', -100), { ids: [4], diferencia: 1 }), null, 'con un céntimo de diferencia decide una persona');
  assert.deepEqual(accionSegura(mov('TRIBUTOS', -100, { sugerencia: { categoria: 'Impuestos y tributos AEAT', modelo: null } })).modelo, 'Pendiente');
});
test('lo hecho, lo preguntado y lo marcado como proveedor', () => {
  assert.equal(tareaDe(mov('X', -1, { factura_id: 3 })), 'hecho');
  assert.equal(tareaDe(mov('X', -1, { revisado: true, categoria: 'Otros' })), 'hecho');
  assert.equal(tareaDe(mov('Transferencia realizada', -1, { revisado: true, categoria: 'Pago a proveedor' })), 'fac');
  assert.equal(tareaDe(mov('X', -1, { pregunta: { autor: 'Silvia' } })), 'uriel');
});
test('la factura se pide al mes justo del recibo, también en meses cortos', () => {
  assert.equal(unMesDespues('2026-11-12'), '2026-12-12');
  assert.equal(unMesDespues('2027-01-31'), '2027-02-28');
  assert.equal(unMesDespues('2026-12-31'), '2027-01-31');
  assert.equal(tocaPedir('2026-11-22', '2026-12-21'), false);
  assert.equal(tocaPedir('2026-11-22', '2026-12-22'), true);
});
test('iguales: mismo concepto y cuenta aunque cambien los números; nunca una entrada con una salida', () => {
  const a = mov('Liquidacion remesa 0001', 100), b = mov('LIQUIDACION REMESA 0002', 300);
  assert.equal(grupoIgual(a), grupoIgual(b));
  assert.notEqual(grupoIgual(a), grupoIgual({ ...b, importe: -300 }));
  assert.notEqual(grupoIgual(a), grupoIgual({ ...b, cuenta_id: 2 }));
});
test('el nombre del proveedor sale del catálogo si es uno solo; si no, del banco', () => {
  const cat = [{ proveedor: 'Fruites i Verdures Santiago, S.L.', nif: 'B55166003' }, { proveedor: 'TUPINAMBA, S.A.', nif: 'A58476961' }];
  assert.equal(proveedorDe(mov('FRUITES VERDURES', -1), cat), proveedorDe(mov('FRUITES I VERDURE', -1), cat));
  assert.equal(proveedorDe(mov('TUPINAMBA SA', -1), cat), 'TUPINAMBA, S.A.');
  assert.equal(proveedorDe(mov('COMPRA TARJ. 5540XXXXXXXX1234 MERCADONA BLANES', -1), cat), 'MERCADONA BLANES');
});
test('el WhatsApp lleva proveedor, día-mes e importe, y no repite lo pedido ni lo que ya tiene candidata', () => {
  const tareas = repartirTareas({ hoy: '2026-12-22', proveedores: [{ proveedor: 'Tupinamba', nif: 'A58476961' }], movimientos: [
    mov('TUPINAMBA SA', -155440, { id: 1 }), mov('TUPINAMBA SA', -100, { id: 2, aviso_factura: { estado: 'reclamada', proveedor: 'Tupinamba' } }),
    mov('TUPINAMBA SA', -200, { id: 3, fecha: '2026-11-30' }), mov('TUPINAMBA SA', -300, { id: 4, coincidencias: 2 }), mov('TUPINAMBA SA', -300, { id: 5, fecha: '2026-10-30' })] });
  const lista = facturasParaPedir(tareas);
  assert.deepEqual(lista.map((m) => m.id), [1]);
  const t = mensajeFacturas(lista);
  assert.match(t, /Nos faltan estas facturas:/);
  assert.match(t, /• Tupinamba, recibo del 12-11, 1\.554,40 €/);
  assert.equal(mensajeFacturas([]), null);
});
test('con muchas, el mensaje lista las de más dinero y resume el resto', () => {
  const lista = Array.from({ length: 45 }, (_, i) => ({ ...mov('P', -(i + 1) * 100), proveedor: 'P' + i }));
  const t = mensajeFacturas(lista);
  assert.equal(t.match(/• /g).length, 40); assert.match(t, /Y 5 más de importes pequeños \(15,00 € en total\)/);
});
