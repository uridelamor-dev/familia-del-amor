import {test} from 'node:test';
import assert from 'node:assert/strict';
import {pagoPorEmpresa,planPagoEmpresa} from '../../src/modules/facturas/pago-empresa.js';
import {estadoPago} from '../../src/modules/facturas/vencimiento.js';
import {claveProveedor} from '../../src/modules/facturas/categorias.js';
const f={id:1,empresa:'Del Amor Uriel SLU',proveedor:'Proveedor ejemplo',tipo:'factura',fecha:'2026-09-01',pagado:0};
test('el vencimiento del original prevalece: Bellod no vence un mes antes',()=>{
 const bellod={...f,fecha:'2026-09-30',vencimiento:'2026-11-15',vencimiento_origen:'factura'};
 assert.equal(planPagoEmpresa(bellod,[],'2026-11-06').vencimiento,'2026-11-15');
 assert.equal(planPagoEmpresa(bellod,[]).automatico,0);
 assert.equal(planPagoEmpresa({...bellod,pago_origen:'manual',pagado:1},[],'2026-11-06'),null);
 assert.equal(planPagoEmpresa({...bellod,vencimiento:'2026-02-31'},[],'2026-11-06').vencimiento,'2026-10-15');
});
test('todo septiembre vence el 15 octubre y diciembre pasa al año siguiente',()=>{
 for(const fecha of ['2026-09-01','2026-09-30'])assert.equal(planPagoEmpresa({...f,fecha},[],'2026-10-06').vencimiento,'2026-10-15');
 assert.equal(planPagoEmpresa({...f,fecha:'2026-12-31'},[],'2027-01-01').vencimiento,'2027-01-15');
});
test('vencer o tener domiciliación conserva el estado pendiente hasta que se registre el pago',()=>{
 const dov={...f,vencimiento:'2026-10-15',pago_automatico:1};
 assert.deepEqual(planPagoEmpresa(f,[]),{vencimiento:'2026-10-15',automatico:0});
 assert.match(estadoPago(dov,'2026-10-15').texto,/Domiciliación prevista/);
 assert.equal(estadoPago(dov,'2026-10-16').estado,'vencida');
 assert.equal(estadoPago({...dov,pagado:1},'2026-10-16').texto,'Pagada');
});
test('Mateu y Pilar al contado, sin confundir Uriel persona física',()=>{
 for(const empresa of ['Mateu Del Amor Salinas','Pilar Ayllón Torres']){
 const p=planPagoEmpresa({...f,empresa},[],'2026-10-06');assert.equal(p.vencimiento,f.fecha);assert.equal(p.automatico,0);
 }
 assert.equal(pagoPorEmpresa('Uriel Del Amor Ayllón'),null);
});
test('excepciones del proveedor y pagos manuales tienen prioridad',()=>{
 for(const empresa of ['',f.empresa])assert.deepEqual(planPagoEmpresa(f,[{prov_clave:claveProveedor(f.proveedor),empresa,modo:'dias',dias:7,domiciliado:1}]),{vencimiento:'2026-09-08',automatico:1});
 assert.ok(planPagoEmpresa(f,[{prov_clave:claveProveedor(f.proveedor),empresa:'Otra sociedad'}],'2026-10-06'));
 for(const extra of [{pagado:1},{pago_origen:'manual'},{tipo:'albaran'},{dup_estado:'duda'},{fecha:'2026-02-31'},{fecha:null}])assert.equal(planPagoEmpresa({...f,...extra},[],'2026-10-06'),null);
});
test('inicio de mes: llegada y fecha del 1 al 5 se asignan al mes anterior',()=>{
 for(let dia=1;dia<=5;dia++){
  const p=planPagoEmpresa({...f,fecha:`2026-10-0${dia}`,creado_en:`2026-10-0${dia}T10:00:00Z`},[],'2026-10-06');
  assert.equal(p.vencimiento,'2026-10-15');
 }
 assert.equal(planPagoEmpresa({...f,fecha:'2027-01-03',creado_en:'2027-01-04'},[],'2027-01-05').vencimiento,'2027-01-15');
});
test('fecha anterior, recepción tardía y periodo explícito no se confunden',()=>{
 const casos=[
  [{fecha:'2026-09-30',creado_en:'2026-10-04'},'2026-10-15'],
  [{fecha:'2026-10-03',creado_en:'2026-10-06'},'2026-11-15'],
  [{fecha:'2026-10-06',creado_en:'2026-10-06'},'2026-11-15'],
  [{fecha:'2026-10-03',creado_en:'2026-10-03',periodo_facturado:'2026-10'},'2026-11-15'],
  [{fecha:'2026-10-09',creado_en:'2026-10-09',periodo_facturado:'2026-09',periodo_origen:'manual'},'2026-10-15'],
  [{fecha:'2026-10-03'},'2026-11-15'],
 ];
 for(const [datos,vence] of casos)assert.equal(planPagoEmpresa({...f,...datos},[],'2026-10-06').vencimiento,vence);
});
test('la regla de inicio de mes no cambia el pago al contado ni excepciones',()=>{
 const datos={...f,fecha:'2026-10-03',creado_en:'2026-10-04'};
 assert.equal(planPagoEmpresa({...datos,empresa:'Pilar Ayllón'},[],'2026-10-06').vencimiento,'2026-10-03');
 assert.equal(planPagoEmpresa(datos,[{prov_clave:claveProveedor(f.proveedor),empresa:f.empresa,modo:'dias',dias:7}]).vencimiento,'2026-10-10');
});
