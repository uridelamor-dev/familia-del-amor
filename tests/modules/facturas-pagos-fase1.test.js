import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cargoPrevisible, datosPagoManual } from '../../src/modules/facturas/pagos-fase1.js';
import { planPagoEmpresa } from '../../src/modules/facturas/pago-empresa.js';

const factura={id:1,tipo:'factura',total:100,fecha:'2026-11-27',vencimiento:'2026-12-15',pagado:0};

test('la previsión incluye domiciliaciones pendientes y exige evidencia para pagar un albarán directamente',()=>{
  assert.ok(cargoPrevisible({...factura,pago_automatico:1}));
  const albaran={...factura,tipo:'albaran'};
  assert.equal(cargoPrevisible(albaran),false);
  assert.ok(cargoPrevisible({...albaran,albaran_pago_directo:true}));
  assert.equal(cargoPrevisible({...albaran,albaran_pago_directo:true,conciliado_con:'800'}),false);
  for(const extra of [{tipo:'ticket'},{pagado:1},{pago_revision:'Periodo por verificar'},{dup_estado:'duda'},{total:-100},{reservada:true}]){
    assert.equal(cargoPrevisible({...factura,...extra}),false);
  }
  assert.equal(cargoPrevisible({...factura,vencimiento:factura.fecha},{modo:'dias',dias:0}),false);
  assert.ok(cargoPrevisible(factura,{modo:'dias',dias:0}));
});

test('los vencimientos de las excepciones SLU no registran un pago',()=>{
  const casos=[['Eurocompte','2026-12-20'],['Virutas Branco','2026-12-20'],['Cerezo','2026-12-31'],
    ['Transgourmet','2026-12-04'],['Gros Mercat','2026-12-04']];
  for(const [proveedor,vencimiento] of casos){
    assert.deepEqual(planPagoEmpresa({...factura,empresa:'Del Amor Uriel SLU',proveedor},[]),{vencimiento,automatico:0});
  }
});

test('registrar un pago exige fecha válida, medio permitido y referencia',()=>{
  const efectivo={medio:'efectivo',fecha:'2026-11-27',justificante:'  Caja 384  '};
  assert.deepEqual(datosPagoManual(efectivo,'2026-11-30'),{medio:'efectivo',fecha:'2026-11-27',justificante:'Caja 384'});
  for(const extra of [{fecha:'2026-12-15'},{fecha:'2026-11-31'},{justificante:' '},{medio:'domiciliado'}]){
    assert.throws(()=>datosPagoManual({...efectivo,...extra},'2026-11-30'),/justificante/);
  }
});
