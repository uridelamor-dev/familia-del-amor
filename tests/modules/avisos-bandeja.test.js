import {test} from 'node:test';
import assert from 'node:assert/strict';
import {fuentesDeUsuario,seleccionarAvisos} from '../../src/modules/avisos/bandeja.js';
const ahora=Date.parse('2026-10-28T12:00:00Z');
const aviso=(fuente,sev='info',dias=0,extra={})=>({id:fuente,fuente,sev,primera:new Date(ahora-dias*86400000).toISOString(),...extra});
test('Cada rol recibe sus responsabilidades, no todos los módulos que puede consultar',()=>{
 assert.deepEqual(fuentesDeUsuario({rol:'rrhh'}),['rrhh','candidaturas','cambios']);
 assert.deepEqual(fuentesDeUsuario({rol:'contabilidad'}),['facturas','pendientes','precios']);
 assert.deepEqual(fuentesDeUsuario({rol:'marketing'}),['reviews','clientes']);
 assert.deepEqual(fuentesDeUsuario({rol:'encargado'}),['rrhh','cambios','inventario','mantenimiento','whatsapp']);
 assert.deepEqual(fuentesDeUsuario({rol:'trabajador'}),[]);
});
test('Quitar un módulo al usuario también retira sus notificaciones',()=>{
 assert.deepEqual(fuentesDeUsuario({rol:'rrhh',modulos:['horarios']}),['cambios']);
 assert.deepEqual(fuentesDeUsuario({rol:'contabilidad',modulos:['reviews']}),[]);
});
test('RRHH no recibe marketing ni contabilidad aunque sean críticos',()=>{
 const items=['rrhh','facturas','reviews','whatsapp'].map(f=>aviso(f,'crit'));
 assert.deepEqual(seleccionarAvisos(items,{rol:'rrhh'},ahora).map(a=>a.fuente),['rrhh']);
});
test('Los datos que le faltan a una persona son una sola fila, para todos',()=>{
 const items=['telefono','dni','email'].map((campo,i)=>aviso('rrhh','info',14,{id:'rrhh:'+i,worker_id:1,nombre:'Persona',campo}));
 for(const [rol,n] of [['direccion',3],['rrhh',3],['encargado',2]]){
  const l=seleccionarAvisos(items,{rol},ahora);
  assert.equal(l.length,1);assert.equal(l[0].campos.length,n);assert.match(l[0].titulo,new RegExp(n+' datos pendientes'));
 }
});
test('No inventa antigüedad cuando falta una fecha válida',()=>{
 assert.equal(seleccionarAvisos([aviso('facturas','info',0,{primera:'invalida'})],{rol:'direccion'},ahora)[0].dias,0);
});
