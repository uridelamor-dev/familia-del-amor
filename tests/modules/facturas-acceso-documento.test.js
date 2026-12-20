import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import {ALBARAN_VINCULADO_SQL} from '../../src/modules/facturas/fecha-listado.js';
import {puedeLocal} from '../../src/modules/usuarios/locales.js';
import {barras as barrasDelCentro,ambitoDeRuta} from '../../src/modules/locales/centros.js';
import {puedeAccederComprasGrupo} from '../../src/modules/usuarios/contabilidad-global.js';
const s=readFileSync(new URL('../../server.js',import.meta.url),'utf8');
const code=s.slice(s.indexOf('function puedeAccederLocal('),s.indexOf('// Auth endpoints',s.indexOf('function puedeAccederLocal(')));
const access=vm.runInNewContext(code+';puedeAccederLocal',{puedeLocal,barrasDelCentro,ambitoDeRuta});
// La comprobación de una factura: acceso de grupo de Compras, o el local del documento.
const accesoFactura=vm.runInNewContext(code+';puedeAccederFactura',{puedeLocal,barrasDelCentro,ambitoDeRuta,puedeAccederComprasGrupo,AMBITO_EVENTOS:'__eventos__',contabilidadGlobal:()=>false});
test('documento de un segundo local autorizado es accesible sin seleccionar ese local',()=>{
 const req={user:{rol:'contabilidad',local:'Oficina',locales:['Oficina','La Tapeta - Girona']},path:'/api/facturas/documento/1'};
 assert.equal(access(req,'La Tapeta - Girona'),true);
 assert.equal(access(req,'La Tapeta - Lloret'),false);
});
test('consulta, guardado y líneas comprueban permisos y no el filtro del listado',()=>{
 for(const [route,check] of [['app.patch("/api/facturas/:id",','puedeAccederFactura(req,antes.local)'],['app.get("/api/facturas/documento/:id",','puedeAccederFactura(req,row.local)'],['app.get("/api/facturas/:id/lineas",','puedeAccederLocal(req, f.local)']]){
  const start=s.indexOf(route);assert.ok(start>=0);
  // El permiso tiene que mirarse ANTES de la primera escritura, sea cual sea el largo de la ruta
  // (el PATCH ha crecido con validaciones que van delante, y eso está bien: no escriben).
  const cuerpo=s.slice(start,s.indexOf('\n});',start));
  const permiso=cuerpo.indexOf(check);
  assert.ok(permiso>=0,route);
  const escritura=cuerpo.search(/dbRun\(|client\.query\(|\bq\(/);
  assert.ok(escritura<0||permiso<escritura,`${route}: escribe antes de comprobar el permiso`);
 }
});

test('una factura marcada «somos nosotros» se puede abrir para corregir desde su aviso',async()=>{
 const factura={id:42,local:'La Tapeta - Girona',proveedor:'Nuestra sociedad',revisar:JSON.stringify(['Somos nosotros, no un proveedor'])};
 const start=s.indexOf('app.get("/api/facturas/documento/:id",');
 const end=s.indexOf('\n});',start)+4;
 let handler;
 const cuadre=s.slice(s.indexOf('async function actualizarCuadreVisibleTickets('),s.indexOf('app.get("/api/facturas",'));
 vm.runInNewContext(cuadre+s.slice(start,end),{
  app:{get:(ruta,auth,fn)=>{handler=fn;}},requireAuth:()=>()=>{},
  ALBARAN_VINCULADO_SQL, dbGet:async()=>({...factura}),puedeAccederLocal:access,puedeAccederFactura:accesoFactura,
  estadoPago:()=> 'pendiente',instanteMadrid:()=>({fecha:'2026-11-04'}),revisarFacturas:(filas)=>filas
 });
 let status=200,body;
 await handler({params:{id:42},path:'/api/facturas/documento/42',user:{rol:'contabilidad',local:'Oficina',locales:['Oficina','La Tapeta - Girona']}},
  {status(n){status=n;return this;},json(j){body=j;}},e=>{throw e;});
 assert.equal(status,200);
 assert.equal(body.data.id,42);
 assert.equal(body.data.revisar,factura.revisar);
});
