import test from 'node:test';
import assert from 'node:assert/strict';
import { tareaDe, unMesDespues, tocaPedir, pista, grupoIgual, proveedorDe, repartirTareas, facturasParaPedir, mensajeFacturas, accionSegura, seRecuerda } from '../../src/modules/bancos/tareas.js';
import { repartoManual } from '../../src/modules/bancos/clasificacion.js';
import { emparejarCuentas } from '../../src/modules/bancos/entre-cuentas.js';
import { reciboConAbonos, faltaEnRecibo } from '../../src/modules/bancos/recibo-abonos.js';

const mov = (concepto, importe, extra = {}) => ({ id: 1, cuenta_id: 1, empresa: 'Del Amor Uriel SLU', fecha: '2026-11-12', concepto, importe, categoria: 'Por revisar', revisado: false, coincidencias: 0, ...extra });

test('un pago a proveedor sin factura va a «facturas»; también los recibos fijos', () => {
  assert.equal(tareaDe(mov('TUPINAMBA SA', -55440)), 'fac');
  assert.equal(tareaDe(mov('FACTOR ENERGIA', -9000, { fijo: 'Factor Energía' })), 'fac');
  assert.equal(tareaDe(mov('COMPRA TARJ. 5540XXXXXXXX1234 CONSUM BLANES', -3600)), 'fac');
});
test('lo que no es una compra nunca sale como «falta la factura»', () => {
  for (const c of ['Ret. efectivo  a debito con tarj. en cajero. aut', 'Transferencia realizada', 'TRANSFERENCIA A LAURA GALINDO', 'Bizum', 'PAGARE NUM 1234567',
    'U12345 / URIEL', 'A COMPTE FACTURES'])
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
  assert.match(mensajeFacturas([{ ...mov('T', -10000), proveedor: 'Tupinamba', fecha: '2026-11-20' }, { ...mov('T', -5000), proveedor: 'Tupinamba' }]), /• Tupinamba, 2 recibos: 12-11 50,00 €; 20-11 100,00 €/);
  assert.equal(t.match(/• /g).length, 40); assert.match(t, /Y 5 más de importes pequeños \(15,00 € en total\)/);
});

test('lo que el concepto dice claro pasa a confirmar; con una nota pendiente, no', () => {
  for (const [c, cat] of [['SEGUROS ZURICH SEGUROS', 'Seguros'], ['Embargo automatico juzgados', 'Embargos y multas'], ['IMPUESTOS AJUNTAMENT DE GIRONA', 'Tributos locales'], ['TRANSFERENCIA A URIEL', 'Transferencia entre cuentas']])
    assert.equal(accionSegura(mov(c, -100))?.categoria, cat, c);
  assert.equal(accionSegura(mov('ABONO TRANSFERENCIA DE AMAZON BUSINESS', 100))?.categoria, 'Devoluciones de proveedores');
  assert.equal(accionSegura(mov('DEVOLUCION RECIBO', 100)), null);
  assert.equal(accionSegura(mov('Ingreso en efectivo', 100)), null, 'falta el local');
  assert.equal(tareaDe(mov('SEGUROS ZURICH', -100, { clasificacion_nota: 'Comprobar' })), 'que');
});
test('lo contestado otra vez se propone, nunca se guarda solo; «Transferencia realizada» no se recuerda', () => {
  const m = mov('Ingreso en efectivo', 100), recordadas = new Map([[grupoIgual(m), { categoria: 'Ingreso de efectivo', local: 'Can Mateu - Tordera' }]]);
  const [x] = repartirTareas({ hoy: '2026-12-22', movimientos: [m], recordadas });
  assert.equal(x.tarea, 'ok'); assert.equal(x.accion.local, 'Can Mateu - Tordera'); assert.equal(x.accion.recordada, true);
  assert.equal(seRecuerda(m, 'Ingreso de efectivo'), true);
  assert.equal(seRecuerda(mov('Transferencia realizada', -100), 'Gasto personal o no deducible'), false);
  assert.equal(seRecuerda(mov('SEGUROS ZURICH', -100), 'Otros'), false);
});
test('dónde está la factura: correo, web o ticket; y al WhatsApp solo van las de correo', () => {
  const M = [mov('CONDIS EXPRESS', -320, { id: 1 }), mov('COMPRA TARJ. 55XXXXXX12 REPLIT INC', -2000, { id: 2, fijo: 'Replit' }), mov('TUPINAMBA SA', -155440, { id: 3 }),
    mov('ADEUDO RECIBO AIGUES', -900, { id: 4 }), ...Array.from({ length: 6 }, (_, i) => mov('FRUITES VERDURES', i ? -2500 : -6656, { id: 10 + i }))];
  const t = repartirTareas({ hoy: '2026-12-22', movimientos: M });
  assert.deepEqual(t.slice(0, 4).map((x) => x.clase), ['ticket', 'web', 'factura', 'factura']);
  assert.ok(t.slice(4).every((x) => x.clase === 'ticket'));
  assert.deepEqual(facturasParaPedir(t).map((x) => x.id), [3, 4]);
});
test('dos cargos calcados avisan de posible cobro repetido', () => {
  const t = repartirTareas({ hoy: '2027-01-22', movimientos: [mov('VIRUTAS BRANCO SL', -181500, { id: 1, factura_id: 9 }), mov('VIRUTAS BRANCO SL', -181500, { id: 2 }), mov('VIRUTAS BRANCO SL', -112530, { id: 3 })] });
  assert.deepEqual(t.map((x) => x.repetido || 0), [0, 2, 0]);
  assert.match(mensajeFacturas(facturasParaPedir(t)), /cobrado 2 veces ese día/);
});
test('«Fra. 6902» pregunta de quién es; un fondo de inversión no pide factura', () => {
  const [a, b] = repartirTareas({ hoy: '2026-12-22', movimientos: [mov('FRA. 6902, 6964,', -97740), mov('COMP.LU0996179346', -300000, { id: 2 })] });
  assert.equal(a.tarea, 'que'); assert.equal(a.parece, 'Pago a proveedor');
  assert.equal(b.tarea, 'que'); assert.match(b.pistas[0], /fondo de inversión/);
});

// ── Traspasos entre cuentas de la familia ──
const SLU = 'Del Amor Uriel SLU', URI = 'Uriel Del Amor Ayllón', PIL = 'Pilar Ayllón Torres';
const c = (id, cuenta_id, empresa, concepto, importe, fecha = '2026-11-17') => mov(concepto, importe, { id, cuenta_id, empresa, fecha });
const ids = (ms) => Object.fromEntries([...emparejarCuentas(ms)].map(([k, v]) => [k, v.id]));
test('empareja por importe, día y titular nombrado', () => {
  assert.deepEqual(ids([c(1, 4, SLU, 'A COMPTE FACTURES', -300000), c(2, 1, URI, 'ABONO TRANSFERENCIA DE DEL AMOR URIEL SLU', 300000), c(3, 3, URI, 'U20380594 / URIEL', -300000)]), { 1: 2, 2: 1 });
  assert.deepEqual(ids([c(1, 6, PIL, 'Transferencia realizada', -90000), c(2, 1, URI, 'ABONO TRANSFERENCIA DE MATEO DEL AMOR SALINAS', 90000)]), {}, 'dice que viene de Mateo, no de Pilar');
});
test('sin ningún nombre, con otra fecha o hacia un tercero, no empareja', () => {
  assert.deepEqual(ids([c(1, 4, SLU, 'A COMPTE FACTURES', -300000), c(2, 3, URI, 'TRANSFER INMEDIATA', 300000)]), {});
  assert.deepEqual(ids([c(1, 4, SLU, 'A CTA FRAS', -300000), c(2, 3, URI, 'TRASPASO', 300000, '2026-11-18')]), {});
  assert.deepEqual(ids([c(1, 1, URI, 'TRANSFERENCIA A SILVIA PEREZ', -100000), c(2, 3, URI, 'TRASPASO', 100000)]), {});
});
test('con dos posibles no elige, salvo que todas queden dentro', () => {
  assert.deepEqual(ids([c(1, 4, SLU, 'A CTA FRAS', -50000), c(2, 4, SLU, 'A COMPTE FACTURES', -50000), c(3, 3, URI, 'TRASPASO', 50000)]), {});
  assert.equal(Object.keys(ids([c(1, 4, SLU, 'A CTA FRAS', -50000), c(2, 4, SLU, 'A COMPTE FACTURES', -50000), c(3, 3, URI, 'TRASPASO', 50000), c(4, 1, URI, 'ABONO TRANSFERENCIA DE DEL AMOR URIEL SLU', 50000)])).length, 4);
});

// ── Recibos con abonos (casos reales de Transgourmet, noviembre de 2026) ──
const tg = (id, fecha, total, vencimiento, x = {}) => ({ id, fecha, total, vencimiento, tipo: 'factura', empresa: SLU, proveedor: 'Transgourmet Ibérica, S.A.U.', nif: 'A17022443', pagado: 0, ...x });
const rec = (fecha, importe) => mov('TRANSGOURMET IBER', importe, { fecha });
const NOV = [tg(754, '2026-11-10', 17.26, '2026-11-17'), tg(750, '2026-11-10', 53.18, '2026-11-17'), tg(802, '2026-11-12', 478.77, '2026-11-19'), tg(648, '2026-11-13', -13.4, '2026-11-20'),
  tg(687, '2026-11-16', 443.74, '2026-11-23'), tg(684, '2026-11-16', 16.5, '2026-11-23'), tg(1019, '2026-11-17', -13.52, '2026-11-24'), tg(1018, '2026-11-19', 171.73, '2026-11-26'),
  tg(634, '2026-11-19', 100.66, '2026-11-26'), tg(614, '2026-11-19', -5.64, '2026-11-26'), tg(615, '2026-11-20', -21.27, '2026-11-27')];
test('el recibo que descuenta abonos cuadra al céntimo o no se propone', () => {
  assert.deepEqual(reciboConAbonos(rec('2026-11-20', -46537), NOV).ids, [648, 802]);
  assert.deepEqual(reciboConAbonos(rec('2026-11-24', -44672), NOV).ids, [684, 687, 1019]);
  assert.deepEqual(reciboConAbonos(rec('2026-11-27', -24548), NOV).ids, [614, 615, 634, 1018]);
  assert.equal(reciboConAbonos(rec('2026-11-24', -44673), NOV), null);
  assert.equal(reciboConAbonos(rec('2026-11-24', -44672), NOV.map((f) => f.id === 1019 ? { ...f, pagado: 1, pago_origen: 'banco' } : f)), null);
  assert.equal(reciboConAbonos(rec('2026-11-20', -46537), [...NOV, tg(9, '2026-11-13', -13.4, '2026-11-20')]), null, 'dos combinaciones: decide una persona');
});
test('dice cuánto falta cuando tenemos parte del recibo', () => {
  assert.deepEqual(faltaEnRecibo(rec('2026-11-18', -32921), NOV), { facturas: 2, tenemos: 7044, falta: 25877 });
  assert.equal(faltaEnRecibo(rec('2026-11-10', -1000), NOV), null);
});

test('de varios locales: suma al céntimo, o se anotan sin repartir; nunca se inventa', () => {
  const B = 'La Tapeta - Blanes', L = 'La Tapeta - Lloret';
  assert.deepEqual(repartoManual(1440000, [{ local: B, importe: 900000 }, { local: L, importe: 540000 }]).reparto, [{ local: B, importe: 900000 }, { local: L, importe: 540000 }]);
  assert.deepEqual(repartoManual(-300, [{ local: B, importe: 100 }, { local: L, importe: 200 }]).reparto.map((p) => p.importe), [-100, -200]);
  assert.match(repartoManual(300, [{ local: B, importe: 100 }, { local: L, importe: 199 }]).error, /no suman/);
  assert.match(repartoManual(300, [{ local: B, importe: 100 }, { local: L }]).error, /cuánto/);
  assert.match(repartoManual(300, [{ local: B, importe: 300 }]).error, /dos locales/);
  assert.match(repartoManual(300, [{ local: B }, { local: B }]).error, /Revisa/);
  assert.deepEqual(repartoManual(300, [{ local: B }, { local: L }]), { reparto: null, nota: `Varios locales, sin desglosar: ${B}, ${L}` });
});
