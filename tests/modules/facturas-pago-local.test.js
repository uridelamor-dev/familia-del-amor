import {test} from 'node:test';
import assert from 'node:assert/strict';
import {PAGO_LOCAL_SCHEMA, ambitosPagoLocal, claveAmbitoPago, leerPagoLocal, validarPagoLocal, pagoLocalPredeterminado, fechaPrevistaPorRegla} from '../../src/modules/facturas/pago-local.js';
import {conEsquema, disponible, motivoSalto} from '../helpers/pgtmp.js';

const kiku={proveedor:'Kiku, S.L.U.',nif:'B17111386',empresa:'Pilar Ayllón Torres',local:'Can Mateu - Tordera',fecha:'2026-11-30'};
test('Kiku distingue el banco de Can Mateu del efectivo de la Botiga',()=>{
 assert.equal(pagoLocalPredeterminado(kiku).forma,'banco');
 assert.equal(pagoLocalPredeterminado(kiku).plazo,'impreso');
 assert.deepEqual(pagoLocalPredeterminado({...kiku,local:"Botiga d'en Mateu - Tordera"}),
  {forma:'efectivo',plazo:'recepcion',origen:'Decisión de dirección 01/12/2026'});
});
test('la forma y el plazo se validan de manera independiente',()=>{
 assert.equal(validarPagoLocal({forma:'transferencia',plazo:'mensual',numero:'20'}).numero,20);
 assert.throws(()=>validarPagoLocal({forma:'recibo',plazo:'mensual',numero:'32'}),/día válido/);
 assert.equal(fechaPrevistaPorRegla({...kiku,fecha:'2027-01-19'},{plazo:'fin_mes_siguiente',forma:'recibo'}),'2027-02-28');
 assert.equal(fechaPrevistaPorRegla(kiku,{plazo:'impreso',forma:'banco'}),null);
});
test('reglas de dirección de la SLU, Oficina y excepciones de proveedor',()=>{
 const slu={...kiku,empresa:'Del Amor Uriel SLU',local:'La Tapeta - Blanes'};
 assert.equal(pagoLocalPredeterminado(slu).forma,'sin_determinar');
 assert.equal(pagoLocalPredeterminado({...slu,proveedor:'Distribuciones Grau',nif:null}).numero,15);
 assert.equal(pagoLocalPredeterminado({...slu,proveedor:'Virutas Branco, SL',nif:null}).numero,20);
 assert.equal(pagoLocalPredeterminado({...slu,proveedor:'Eurocompte Lloret',nif:null}).numero,20);
 assert.equal(pagoLocalPredeterminado({...slu,proveedor:'Aigües',nif:null,categorias:['Suministros']}).plazo,'impreso');
 const trans={...slu,proveedor:'Gros Mercat',nif:null,vencimiento:'2026-11-27',vencimiento_origen:'factura'};
 const regla=pagoLocalPredeterminado(trans);
 assert.equal(regla.plazo,'impreso_mas_habil');
 assert.equal(fechaPrevistaPorRegla(trans,regla),'2026-11-30');
 assert.equal(fechaPrevistaPorRegla({...trans,vencimiento_origen:'proveedor'},regla),null);
 assert.equal(pagoLocalPredeterminado({...trans,empresa:'Uriel Del Amor Ayllon',local:'Oficina'}).plazo,'impreso');
});
test('Cerezo proyecta fin de mes para la SLU y usa la fecha impresa para Pilar',async t=>{
 if(!await disponible())return t.skip(motivoSalto());
 const db=await conEsquema();
 try {
  await db.raw(PAGO_LOCAL_SCHEMA);
  await db.raw(PAGO_LOCAL_SCHEMA);
  const f={...kiku,proveedor:'Cerezo',nif:'B60599461',fecha:'2026-11-17',vencimiento:'2027-01-16'};
  const r=await leerPagoLocal(db.get,f);
  assert.equal(r.origen,'Fecha impresa en la factura');
  assert.equal(fechaPrevistaPorRegla(f,r),null);
  assert.equal(f.vencimiento,'2027-01-16');
  const slu={...f,empresa:'Del Amor Uriel SLU',local:'La Tapeta - Girona'};
  const reglaSlu=await leerPagoLocal(db.get,{...slu,local:'GIRONA'});
  assert.equal(reglaSlu.origen,'Decisión de dirección');
  assert.equal(fechaPrevistaPorRegla(slu,reglaSlu),'2026-12-31');
 }finally{await db.fin();}
});
test('la ficha une alias de locales y muestra reglas de ámbitos ya guardados',()=>{
 const empresa='Del Amor Uriel SLU', pilar='Pilar Ayllón Torres';
 const botiga="Botiga d'en Mateu - Tordera";
 const filas=ambitosPagoLocal([
  {empresa,local:'Blanes',local_contable:'BLANES'},
  {empresa,local:'La Tapeta - Blanes'},
 ],[{empresa:pilar,local:botiga}]);
 assert.equal(filas.filter(f=>f.empresa===empresa&&f.local==='La Tapeta - Blanes').length,1);
 assert.ok(filas.some(f=>f.empresa===pilar&&f.local===botiga));
 assert.ok(filas.some(f=>f.empresa===pilar&&f.local==='*'));
 assert.ok(filas.some(f=>f.local==='Tribeca - Palafolls'));
 assert.equal(claveAmbitoPago('cerezo',empresa,'Lloret'),claveAmbitoPago('cerezo',empresa,'La Tapeta - Lloret'));
});
