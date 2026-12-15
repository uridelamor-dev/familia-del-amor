import {identificarNominasIndividuales} from '../../src/modules/rrhh/nominas-banco.js';
import {periodoRemesaSalarial} from '../../src/modules/bancos/clasificacion.js';
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {identificarTransferenciasNomina,destinoTitularGrupo,proponerPagosNomina} from '../../src/modules/rrhh/nominas-banco.js';
import {sugerenciaMovimiento,repartirPorCoste} from '../../src/modules/bancos/clasificacion.js';
import {proponer} from '../../src/modules/facturas/diccionario.js';
import {centrosPorEntregaDocumento} from '../../src/modules/facturas/asignacion.js';
import {proponerCategoriaPorProductos} from '../../src/modules/facturas/categorias.js';
import {registrarGuias} from '../../src/modules/guias.js';
import {textoGuia} from '../../public/panel/guias.js';

test('Sabadell 7391: Nerea no coincide con Uriel y el abono SLU a Uriel va entre empresas',()=>{
 const empresa='Del Amor Uriel SLU',destino='Uriel Del Amor Ayllón';
 const recibos=[{nombre:'DEL AMOR AYLLON, URIEL',nif:'00000000T',liquido:9439}];
 const movimientos=[
  {id:1,empresa,fecha:'2026-12-01',concepto:'TRANSFERENCIA A DEL AMOR URIEL LA CAIXA',importe:-2600000},
  {id:2,empresa,fecha:'2026-10-07',concepto:'TRANSFERENCIA A NEREA DEL AMOR AYLLON',importe:-9439},
  {id:3,empresa,fecha:'2026-10-07',concepto:'TRANSFERENCIA A URIEL DEL AMOR AYLLÓN',importe:-9439},
 ];
 const grupos=[{empresa,periodo:'2026-09',recibos}];
 const detectadas=identificarTransferenciasNomina(grupos,movimientos);
 assert.deepEqual([...detectadas.keys()],['3']);
 assert.equal(destinoTitularGrupo(movimientos[0],[empresa,destino]),destino);
 assert.equal(destinoTitularGrupo(movimientos[1],[empresa,destino]),null);
 const candidatas=movimientos.slice(1).map(m=>({...m,fiscal:'PRUEBA'}));
 assert.deepEqual(proponerPagosNomina({periodo:'2026-09',fiscal:'PRUEBA',recibos},candidatas).map(x=>x.ids),[[3]]);
});

test('la TGSS sugiere mes anterior, el cargo AEAT de enero sugiere el cuarto trimestre y RETA va separado',()=>{
 assert.equal(sugerenciaMovimiento({concepto:'SEGUROS SOCIALES TGSS',importe:-20000,fecha:'2026-12-01'}).periodo,'2026-11');
 assert.equal(sugerenciaMovimiento({concepto:'IMPUESTOS - ABONARES AEAT',importe:-100,fecha:'2027-01-20'}).periodo,'2026-T4');
 assert.equal(sugerenciaMovimiento({concepto:'005 R.E.AUTONOMOS',importe:-100,fecha:'2027-01-20'}).categoria,'Cuotas de autónomos');
 const reparto=repartirPorCoste(-100,[{local:'Blanes',coste:2},{local:'Lloret',coste:1}]);
 assert.deepEqual(Object.fromEntries(reparto.map(r=>[r.local,r.importe])),{Blanes:-67,Lloret:-33});
});

test('productos Damm diferentes no se proponen, incluso con un alias equivocado',()=>{
 for(const [descripcion,nombre] of [
  ['ESTRELLA DAMM 33CL RET C24','Estrella Damm Barril'],
  ['ESTRELLA DAMM 33CL','Estrella Damm 30 l'],
  ['VOLL DAMM 33CL RET C24','Free Damm'],
  ['FREE DAMM TOSTADA 33CL RET C24','Free Damm'],
 ]) assert.equal(proponer(descripcion,[{nombre,formas:[{descripcion}]}]),null);
 assert.ok(proponer('ESTRELLA DAMM 33CL RET C24',[{nombre:'Estrella Damm 330 ml botella'}]));
});

test('el pedido por y los productos impresos solo generan propuestas si hay evidencia',()=>{
 assert.deepEqual(centrosPorEntregaDocumento({pedido_por:'La Tapeta (Lloret)',nombre_receptor:'LA TAPETA (BLANES)'}),['La Tapeta - Lloret']);
 assert.deepEqual(centrosPorEntregaDocumento({pedido_por:'La Cooperativa'}),['La Tapeta - Blanes']);
 assert.deepEqual(centrosPorEntregaDocumento({direccion_fiscal:'Tordera'}),[]);
 assert.equal(proponerCategoriaPorProductos([{descripcion:'Huevos frescos',documentos:3}]).subcategoria,'Huevos');
 assert.equal(proponerCategoriaPorProductos([{descripcion:'Jamón ibérico',documentos:2}]).categoria,'Embutidos y quesos');
});

test('Guías filtra en servidor antes de devolver contenido y escapa el HTML del editor',async()=>{
 const rutas=new Map(),res={setHeader(){},json(v){this.valor=v;}};
 registrarGuias({get:(p,a,h)=>rutas.set(p,h),put(){}},{auth(){},db:{all:async()=>[]},puedeLeer:(_u,id)=>id==='bancos'});
 await rutas.get('/api/guias')({user:{rol:'contabilidad'}},res,error=>{throw error;});
 assert.deepEqual(res.valor.data.map(g=>g.id),['inicio','bancos']);
 assert.equal(res.valor.editable,false);
 const salida=textoGuia('1. **Paso**\n\n<script>texto</script>',s=>s.replaceAll('<','&lt;').replaceAll('>','&gt;'));
 assert.match(salida,/<ol start="1"><li><strong>Paso<\/strong><\/li><\/ol>/);
 assert.doesNotMatch(salida,/<script>/);
});

test('Guías conserva las revisiones previas y no pisa una edición concurrente',async t=>{
 const {disponible,conEsquema,motivoSalto}=await import('../helpers/pgtmp.js');
 if(!await disponible())return t.skip(motivoSalto());
 const {GUIAS_SCHEMA}=await import('../../src/modules/guias.js');
 const db=await conEsquema();
 try{
  await db.raw(GUIAS_SCHEMA);
  await db.raw(GUIAS_SCHEMA);
  const rutas=new Map();
  registrarGuias({get:(p,a,h)=>rutas.set('GET '+p,h),put:(p,a,h)=>rutas.set('PUT '+p,h)},
   {auth(){},db,transaccion:async fn=>{await db.raw('BEGIN');try{const dato=await fn(db);await db.raw('COMMIT');return dato;}catch(e){await db.raw('ROLLBACK');throw e;}},puedeLeer:()=>true});
  async function call(m,p,user,body){
   const res={code:200,status(n){this.code=n;return this;},setHeader(){},json(v){this.valor=v;}};
   await rutas.get(m+' '+p)({user,params:{id:'bancos'},body},res,error=>{throw error;});
   return res;
  }
  const autor={rol:'direccion',username:'prueba'};
  assert.equal((await call('PUT','/api/guias/:id',{rol:'contabilidad'},{version:0,texto:'Uno'})).code,403);
  assert.equal((await call('PUT','/api/guias/:id',autor,{version:0,texto:'Uno'})).valor.data.version,1);
  assert.equal((await call('PUT','/api/guias/:id',autor,{version:0,texto:'Pisa'})).code,409);
  assert.equal((await call('PUT','/api/guias/:id',autor,{version:1,texto:'Dos'})).valor.data.version,2);
  const historial=(await call('GET','/api/guias/:id/versiones',autor)).valor.data;
  assert.deepEqual(historial.map(h=>h.version),[2,1,0]);
  assert.equal(historial[1].texto,'Uno');
 }finally{await db.fin();}
});

test('El pago individual se coteja por nombre, importe acumulado y mes, separado de las remesas',()=>{
 const base={fecha:'2026-11-03',empresa:'SLU',concepto:'NOMINA OCTUBRE EX'};
 const grupo={empresa:'SLU',periodo:'2026-10',recibos:[
  {nombre:'Exemple Pérez',local:'La Tapeta - Lloret',liquido:146187},
  {nombre:'Exmuestra García',local:'La Tapeta - Girona',liquido:159999},
 ]};
 const pagos=[50000,50000,46187].map((importe,id)=>({...base,importe:-importe,id}));
 const asignadas=identificarNominasIndividuales([grupo],pagos);
 assert.equal(asignadas.size,3);
 assert.equal(asignadas.get('0').local,'La Tapeta - Lloret');
 assert.equal(identificarNominasIndividuales([grupo],pagos.slice(0,2)).size,0);
 assert.equal(periodoRemesaSalarial({...base,fecha:'2026-11-30',concepto:'PAG NOMINAS',importe:-834451}),'2026-11');
 assert.equal(periodoRemesaSalarial(pagos[0]),null);
});
