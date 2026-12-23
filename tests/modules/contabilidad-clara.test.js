import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
import crypto from 'node:crypto';
import {proponerLocalCompra,validarReglasLocal} from '../../src/modules/facturas/reglas-local-compra.js';
import {ivaAlRegistrar} from '../../src/modules/facturas/iva.js';
import {datosRevision} from '../../src/modules/facturas/validacion-lectura.js';
import {tipoPorTitulo} from '../../src/modules/facturas/tipo-documento.js';
import {TICKETS_MENSUALES_SCHEMA, admiteTickets, esMesTickets, proveedorAgrupaTickets, ticketDeFactura} from '../../src/modules/facturas/tickets-mensuales.js';
import {compararBases,diferenciaAlbaranesRelevante,facturaVinculable,planificarReferenciasHistoricas} from '../../src/modules/facturas/albaranes-vinculos.js';
import {CAMBIOS_TOTAL_SCHEMA,CAMBIOS_TOTAL_20261204,REINCLUIR_OTROS_20261204} from '../../src/modules/facturas/cambios-total.js';
import {conEsquema,disponible,motivoSalto} from '../helpers/pgtmp.js';

test('la dirección de entrega propone local solo si pertenece al titular',()=>{
 const local=(nif_receptor,direccion_entrega)=>proponerLocalCompra({nif_receptor,direccion_entrega}).local;
 assert.equal(local('B70799135','Carrer de la Muralla, 28, Blanes'),'La Tapeta - Blanes');
 assert.equal(local('B70799135','Av. Sant Francesc 7'),'La Tapeta - Girona');
 assert.equal(local('46535781L','Camí Ral 6, Tordera'),'La Tapa Ibérica - Tordera');
 assert.equal(local('46533801V','Camí Ral 8, Tordera'),"Botiga d'en Mateu - Tordera");
 assert.equal(local('46533801V','Camí Ral 6, Tordera'),null);
 assert.equal(local('77620565G',null),'Oficina');
 assert.throws(()=>validarReglasLocal([['B70799135','Camí Ral 6','Tribeca - Palafolls']]));
 assert.equal(proponerLocalCompra({nif_receptor:'B70799135',direccion_entrega:'Carrer Nou 25'},
  validarReglasLocal([['B70799135','Nou 25','La Tapeta - Girona']])).local,'La Tapeta - Girona');
});
test('el desglose de dos IVA y el seguro sin IVA se guardan desde el registro',()=>{
 const f={tipo:'factura',base_imponible:100,cuota_iva:15.5,total:115.5};
 const partes=[{tipo:10,base:50,cuota:5},{tipo:21,base:50,cuota:10.5}];
 const [raw,estado]=ivaAlRegistrar(f,partes);
 assert.equal(estado,'ok');assert.deepEqual(JSON.parse(raw),partes);
 const seguro=datosRevision({tipo:'factura',base_imponible:100,cuota_iva:0,porcentaje_iva:0,otros_cargos:8,total:108},{iva_desglose:[{tipo:0,base:100,cuota:0}]});
 assert.deepEqual(JSON.parse(ivaAlRegistrar(seguro,seguro.iva_desglose)[0]),[{tipo:0,base:100,cuota:0}]);
});
test('un abono explícito queda firmado y una factura simplificada se reconoce como ticket',()=>{
 const d=datosRevision({tipo:'factura'},{tipo:'abono',base_imponible:60,cuota_iva:12.60,total:72.60,iva_desglose:[{tipo:21,base:60,cuota:12.60}]});
 assert.equal(d.tipo,'factura');assert.equal(d.total,-72.6);assert.equal(d.iva_desglose[0].cuota,-12.6);
 assert.equal(tipoPorTitulo({tipo:'factura',titulo_documento:'Factura simplificada'}),'ticket');
 assert.equal(tipoPorTitulo({tipo:'factura',titulo_documento:'Abono'}),'abono');
});
test('PostgreSQL: el historial registra retiros y correcciones sin contar entregas ni vínculos',async t=>{
 if(!await disponible()){t.skip(motivoSalto());return;}
 const db=await conEsquema();
 try {
  await db.raw(`CREATE TABLE facturas(id integer PRIMARY KEY,tipo text,dup_estado text,total numeric,fecha text,local text,empresa text,
   proveedor text,numero_factura text,conciliado_con text);`);
  await db.raw(TICKETS_MENSUALES_SCHEMA);
  await db.raw(CAMBIOS_TOTAL_SCHEMA);
  await db.raw(CAMBIOS_TOTAL_SCHEMA);
  await db.raw(`INSERT INTO facturas VALUES
   (1,'factura',NULL,121,'2026-12-01','Girona','SLU','Proveedor','A',NULL),
   (2,'albaran',NULL,121,'2026-12-01','Girona','SLU','Proveedor','B',NULL);
   UPDATE facturas SET conciliado_con='1' WHERE id=2;
   UPDATE facturas SET conciliado_con='[2]' WHERE id=1;
   UPDATE facturas SET total=122 WHERE id=1;
   DELETE FROM facturas WHERE id=1;`);
  const cambios=await db.all('SELECT motivo,importe_antes,importe_despues FROM compras_cambios_total ORDER BY id');
  assert.deepEqual(cambios.map(x=>[x.motivo,x.importe_antes,x.importe_despues]),
   [['Compra registrada',null,'121'],['Importe corregido','121','122'],['Documento retirado','122',null]]);
 }finally{await db.fin();}
});

test('reconoce títulos catalanes, sufijos, apóstrofos y rectificativas de ambos signos',()=>{
 const casos=[
  ['ALBARÀ Nº CV326/141487','albaran'],
  ['Albarà de lliurament N. 123','albaran'],
  ['ABONAMENT 312','abono'],
  ["Nota d'abonament N.º 2026",'abono'],
  ['Nota d’abonament 2026','abono'],
  ['Factura simplificada 991','ticket'],
  ['TIQUET 741','ticket'],
  ['FACTURA RECTIFICATIVA R-2','factura'],
  ['FACTURA RECTIFICATIVA R-2','abono',-10],
  ['Concepto: Abonament','otro'],
  ['Albaranes asociados a factura','otro'],
 ];
 for(const [titulo_documento,tipo,total=10] of casos)
  assert.equal(tipoPorTitulo({tipo:'otro',titulo_documento,total}),tipo,titulo_documento);
});

test('Guissona 2627-YJE-756: selecciona tickets de noviembre del mismo emisor, titular y local',()=>{
 const f={id:10,tipo:'factura',proveedor:'Corporació Alimentària Guissona, S.A.',nif:'A25445131',
  numero_factura:'2627-YJE-756',fecha:'2026-12-01',periodo_facturado:'2026-11',local:'Blanes',empresa:'SLU',total:57};
 const ticket={...f,id:11,tipo:'ticket',proveedor:'bonÀrea',fecha:'2026-11-18',total:17};
 assert.equal(proveedorAgrupaTickets(f),true);
 assert.equal(proveedorAgrupaTickets({proveedor:'Mercadona, S.A.'}),true);
 assert.equal(proveedorAgrupaTickets({proveedor:'Otra'}, {factura_tickets_mensual:'si'}),true);
 assert.equal(ticketDeFactura(f,ticket,'2026-11'),true);
 for(const variante of [{nif:'A46103834'},{empresa:'Pilar'},{local:'Lloret'},
   {fecha:'2026-10-19'},{factura_mensual_id:21},{reservada:true},{dup_estado:'duplicado'}])
  assert.equal(ticketDeFactura(f,{...ticket,...variante},'2026-11'),false);
 assert.equal(ticketDeFactura(f,{...ticket,fecha:'2026-10-19'},'2026-10'),false);
});

test('la pasada aplica solo referencias exactas y únicas y respeta descartes y vínculos anteriores',()=>{
 const f={id:1,tipo:'factura',local:'Blanes',empresa:'SLU',nif:'A25445131',total:60,
  referencias_albaranes:['CV326/141487','CV326/141488','CV326/141489','CV326/141490']};
 const a={...f,id:10,tipo:'albaran',numero_factura:'CV326/141487',total:15};
 const docs=[a,{...a,id:11,numero_factura:'CV326/141488'},
  {...a,id:12,numero_factura:'CV326/141489',conciliado_con:'3'},
  {...a,id:13,numero_factura:'CV326/141490'},
  {...a,id:14,numero_factura:'CV326/141491'},
  {...a,id:15,local:'Girona'}];
 const {plan,disputados}=planificarReferenciasHistoricas(
  [f,{...f,id:2,referencias_albaranes:['CV326/141488']}],docs,new Map([[1,new Set(['13'])]]));
 assert.deepEqual([...plan],[[1,[a]]]);
 assert.equal(disputados,1);
});

test('PostgreSQL: vincular un ticket lo saca del total, lo audita y permite recuperarlo',async t=>{
 if(!await disponible())return t.skip(motivoSalto());
 const db=await conEsquema();
 try {
  await db.raw(`CREATE TABLE facturas(id serial PRIMARY KEY,tipo text,dup_estado text,total numeric,
    fecha text,local text,empresa text,proveedor text,numero_factura text);
    INSERT INTO facturas(tipo,total) VALUES ('factura',57),('ticket',17),('ticket',40);`);
  await db.raw(TICKETS_MENSUALES_SCHEMA);
  await db.raw(TICKETS_MENSUALES_SCHEMA);
  await db.raw(CAMBIOS_TOTAL_SCHEMA);
  const total=async()=>Number((await db.all('SELECT SUM(total) AS total FROM facturas WHERE factura_mensual_id IS NULL'))[0].total);
  assert.equal(await total(),114);
  await db.raw('UPDATE facturas SET factura_mensual_id=1 WHERE id IN (2,3)');
  assert.equal(await total(),57);
  await db.raw('UPDATE facturas SET factura_mensual_id=NULL WHERE id=2');
  assert.equal(await total(),74);
  const cambios=await db.all('SELECT motivo FROM compras_cambios_total ORDER BY id');
  assert.deepEqual(cambios.map(x=>x.motivo),['Ticket incluido en factura mensual #1','Ticket incluido en factura mensual #1','Ticket desvinculado de factura mensual #1']);
 }finally{await db.fin();}
});

test('PostgreSQL: el cotejo histórico se inserta una vez y reproduce el desfase',async t=>{
 if(!await disponible())return t.skip(motivoSalto());
 const db=await conEsquema();
 try {
  await db.raw(`CREATE TABLE config(key text PRIMARY KEY,value text);
    CREATE TABLE facturas(id int PRIMARY KEY,tipo text,dup_estado text,total numeric,
      fecha text,local text,empresa text,proveedor text,numero_factura text,creado_en text);
    INSERT INTO facturas(id,tipo,total,creado_en) VALUES
      (264,'otro',124.78,NULL),(326,'otro',NULL,NULL),(350,'otro',NULL,NULL),
      (373,'otro',177,NULL),(411,'otro',NULL,NULL),(566,'otro',453.02,NULL),(1151,'otro',374.68,NULL),
      (1156,'factura',-72.6,'2026-12-03T20:59:07+01'),(1159,'factura',0.94,'2026-12-04T09:46:32+01');`);
  await db.raw(TICKETS_MENSUALES_SCHEMA);
  await db.raw(CAMBIOS_TOTAL_SCHEMA);
  await db.raw(CAMBIOS_TOTAL_20261204);
  await db.raw(CAMBIOS_TOTAL_20261204);
  await db.raw(REINCLUIR_OTROS_20261204);
  await db.raw(REINCLUIR_OTROS_20261204);
  const [recuperado]=await db.all("SELECT count(*)::int AS documentos,SUM(importe_despues) AS total FROM compras_cambios_total WHERE motivo LIKE 'Gasto recuperado:%'");
  assert.deepEqual(recuperado,{documentos:4,total:'1129.48'});
  const [r]=await db.all(`SELECT count(*)::int AS filas,count(importe_despues)::int-count(importe_antes)::int AS documentos,
    SUM(COALESCE(importe_despues,0)-COALESCE(importe_antes,0)) AS diferencia FROM compras_cambios_total
    WHERE grupo='cotejo-2026-12-04'`);
  assert.deepEqual(r,{filas:9,documentos:-5,diferencia:'-1201.14'});
 }finally{await db.fin();}
});

test('el cliente del panel acepta las respuestas reales de las nuevas rutas de Compras',async()=>{
 const servidor=readFileSync(new URL('../../server.js',import.meta.url),'utf8');
 const panel=readFileSync(new URL('../../public/panel/app.js',import.meta.url),'utf8');
 const rutas=new Map();
 const f={id:1124,proveedor:'Guissona',nif:'A25445131',fecha:'2026-11-30',tipo:'factura',local:'Lloret',empresa:'SLU',total:224.77};
 const t={...f,id:7,fecha:'2026-11-18',tipo:'ticket',total:17};
 const registrada={pares:[],vinculados:0};
 let listaVacia=false;
 runInNewContext(servidor.slice(servidor.indexOf('const CLAVE_PASADA_REFERENCIAS='),servidor.indexOf('app.get("/api/facturas/:id/albaranes-vinculos"')),{
  app:Object.fromEntries(['get','post','put'].map(m=>[m,(ruta,...fns)=>rutas.set(m+' '+ruta,fns.at(-1))])),
  requireAuth:()=>null,soloMandaContabilidad:()=>null,localesScope:()=>[],puedeAccederLocal:()=>true,compraParaConciliacion:(_,id)=>id===1124?f:null,
  dbGet:async sql=>sql.includes('FROM config')?{value:JSON.stringify(registrada)}:null,dbAll:async()=>listaVacia?[]:[t],
  transaccionPaginas:fn=>fn({get:async sql=>sql.includes('FROM config')?{value:JSON.stringify(registrada)}:null}),
  claveProveedor:String,proveedorAgrupaTickets,admiteTickets,esMesTickets,ticketDeFactura,RESERVADA_CONCILIACION:'FALSE',
 });
 async function ejecutar(m,ruta,id=1124) {
  let payload;
  await rutas.get(m+' '+ruta)({params:{id},query:{}},{
   setHeader(){},json:r=>{payload=r;},
  },e=>{throw e;});
  return payload;
 }
 // apiRaw usa las piezas comunes de lectura de respuestas (estándar de errores del panel).
 const piezas=['pedirPanel','leerJsonPanel','errorDePanel'].map(n=>{const i=panel.indexOf((n==='errorDePanel'?'function ':'async function ')+n+'(');return panel.slice(i,panel.indexOf('\n}\n',i)+3);}).join('\n');
 const raw=runInNewContext(piezas+panel.match(/^async function apiRaw\(path\) .+$/m)[0]+'\napiRaw',{
  fetch:async ruta=>({headers:{get:()=> 'application/json'},json:()=>ejecutar('get',ruta)}),token:()=>'',fueraDeSesion:async()=>false,
 });
 const tickets=await raw('/api/facturas/:id/tickets-mensuales');
 assert.equal(tickets.disponibles.length,1);
 assert.equal(tickets.mes,'2026-11');
 listaVacia=true;
 assert.equal((await raw('/api/facturas/:id/tickets-mensuales')).disponibles.length,0);
 assert.equal((await ejecutar('get','/api/facturas/:id/tickets-mensuales',9)).ok,true);
 assert.equal((await raw('/api/facturas/referencias-historicas')).resumen.vinculados,0);
 assert.equal((await ejecutar('post','/api/facturas/referencias-historicas')).ok,true);
});

test('Contabilidad puede vincular los 16 tickets conciliados a la mensual sin modificar pagos',async t=>{
 if(!await disponible())return t.skip(motivoSalto());
 const db=await conEsquema();
 try {
  await db.raw(`CREATE TABLE facturas(id serial PRIMARY KEY,tipo text,dup_estado text,total numeric,
    fecha text,local text,empresa text,proveedor text,numero_factura text,nif text,pagado integer,fecha_pago text,pago_origen text);
    CREATE TABLE banco_conciliaciones(factura_id integer PRIMARY KEY,movimiento_id integer NOT NULL);
    CREATE TABLE fic_auditoria(entidad text,entidad_id integer,accion text,local text,autor text,detalle text,creado_en text);
    INSERT INTO facturas VALUES (1124,'factura',NULL,224.77,'2026-11-30','Lloret','SLU','Guissona','2627-YJE-756','A25445131',0,NULL,NULL);
    INSERT INTO facturas SELECT id,'ticket',NULL,CASE WHEN id=16 THEN 16.57 ELSE 13 END,
      '2026-11-18','Lloret','SLU','Guissona',id::text,'A25445131',1,'2026-11-20','banco' FROM generate_series(1,16) id;
    INSERT INTO banco_conciliaciones SELECT id,id+100 FROM generate_series(1,16) id;`);
  await db.raw(TICKETS_MENSUALES_SCHEMA);
  const servidor=readFileSync(new URL('../../server.js',import.meta.url),'utf8');
  const bancos=readFileSync(new URL('../../src/modules/bancos/servicio.js',import.meta.url),'utf8');
  const criterioBanco=runInNewContext(bancos.slice(bancos.indexOf('const TICKETS_CONCILIADOS'),bancos.indexOf('const VENTANA_FACTURA'))+';TICKETS_CONCILIADOS',{RESERVADA:'FALSE'});
  const rutas=new Map();
  runInNewContext(servidor.slice(servidor.indexOf('async function facturaMensual('),servidor.indexOf('app.get("/api/facturas/:id/albaranes-vinculos"')),{
   app:Object.fromEntries(['get','put'].map(m=>[m,(_ruta,roles,fn)=>rutas.set(m,{roles,fn})])),
   requireAuth:roles=>roles,puedeAccederLocal:(req,local)=>req.user.locales.includes(local),
   compraParaConciliacion:(tx,id,bloqueada)=>tx.get('SELECT * FROM facturas WHERE id=?'+(bloqueada?' FOR UPDATE':''),[id]),
   dbGet:(sql,args)=>sql.includes('facturas_proveedor_fichas')?null:db.get(sql,args),dbAll:db.all,
   transaccionPaginas:async fn=>{
    await db.raw('BEGIN');
    try{
     const resultado=await fn({...db,get:(sql,args)=>sql.includes('facturas_proveedor_fichas')?null:db.get(sql,args)});
     await db.raw('COMMIT');
     return resultado;
    }catch(error){await db.raw('ROLLBACK');throw error;}
   },claveProveedor:String,proveedorAgrupaTickets,admiteTickets,esMesTickets,ticketDeFactura,
   RESERVADA_CONCILIACION:'FALSE',isoConOffset:()=>new Date().toISOString(),
  });
  const llamar=async(m,body={})=>{
   const user={rol:'contabilidad',username:'contabilidad',locales:['Lloret']};
   const ruta=rutas.get(m);
   assert.ok(ruta.roles.includes(user.rol));
   const res={codigo:200,setHeader(){},status(n){this.codigo=n;return this;},json(r){this.respuesta=r;}};
   await ruta.fn({params:{id:1124},query:{},body,user},res,e=>{throw e;});
   return res;
  };
  const pagos=()=>db.all(`SELECT t.id,t.pagado,t.fecha_pago,t.pago_origen,b.movimiento_id
    FROM facturas t JOIN banco_conciliaciones b ON b.factura_id=t.id ORDER BY t.id`);
  const antes=await pagos();
  const {disponibles}= (await llamar('get')).respuesta;
  assert.equal(disponibles.length,16);
  assert.ok(disponibles.every(d=>d.conciliado_banco));
  const tickets=Array.from(disponibles,d=>d.id);
  const r=await llamar('put',{mes:'2026-11',anteriores:[],tickets});
  assert.equal(r.codigo,200);
  assert.equal((await llamar('get')).respuesta.ligados.length,16);
  assert.deepEqual(await pagos(),antes);
  assert.equal((await db.get('SELECT SUM(total) AS gasto FROM facturas WHERE factura_mensual_id IS NULL')).gasto,'224.77');
  assert.equal((await db.get('SELECT '+criterioBanco+' AS tickets_pagados FROM facturas f WHERE f.id=1124')).tickets_pagados,true);
  assert.equal((await llamar('put',{mes:'2026-11',anteriores:[],tickets})).codigo,409);
 }finally{await db.fin();}
});

test('PostgreSQL: el criterio real incluye «Otro» con importe y excluye albaranes, tickets vinculados y duplicados',async t=>{
 if(!await disponible())return t.skip(motivoSalto());
 const db=await conEsquema();
 try {
  await db.raw(`CREATE TABLE facturas(id serial PRIMARY KEY,tipo text,dup_estado text,total numeric,
    fecha text,local text,empresa text,proveedor text,numero_factura text);
    INSERT INTO facturas(tipo,total,dup_estado) VALUES
      ('factura',224.77,NULL),('otro',374.68,NULL),('otro',NULL,NULL),
      ('albaran',80,NULL),('ticket',12,NULL),('factura',190,'duplicado'),
      ('factura',30,'duda'),('ticket',55,NULL);`);
  await db.raw(TICKETS_MENSUALES_SCHEMA);
  await db.raw(CAMBIOS_TOTAL_SCHEMA);
  await db.raw('UPDATE facturas SET factura_mensual_id=1 WHERE id=5');
  const codigo=readFileSync(new URL('../../server.js',import.meta.url),'utf8');
  const criterio=runInNewContext(codigo.match(/^const SIN_ALBARANES = .+$/m)[0]+';SIN_ALBARANES');
  const [r]=await db.all('SELECT ARRAY_AGG(id ORDER BY id) AS ids,SUM(total) AS total FROM facturas WHERE '+criterio);
  assert.deepEqual(r,{ids:[1,2,8],total:'654.45'});
  await db.raw("UPDATE facturas SET total=380 WHERE id=2");
  const [auditoria]=await db.all("SELECT importe_antes,importe_despues FROM compras_cambios_total WHERE documento_id=2");
  assert.deepEqual(auditoria,{importe_antes:'374.68',importe_despues:'380'});
 }finally{await db.fin();}
});

test('la pasada muestra una vista previa de solo lectura y rechaza confirmarla si cambian las referencias',async()=>{
 const servidor=readFileSync(new URL('../../server.js',import.meta.url),'utf8');
 const rutas=new Map(), mutaciones=[];
 const f={id:1,tipo:'factura',local:'Lloret',empresa:'SLU',nif:'B12345678',total:121,
  referencias_albaranes:['CV326/141487','CV326/141488'],numero_factura:'FM-1'};
 const nuevo={...f,id:7,tipo:'albaran',numero_factura:'CV326/141487'};
 const manual={...f,id:8,tipo:'albaran',numero_factura:'CV326/141488',conciliado_con:'1'};
 let filas=[f,nuevo,manual];
 const db={get:async()=>null,all:async sql=>sql.includes('FROM facturas f')?filas:[],
  run:async(...args)=>mutaciones.push(args)};
 runInNewContext(servidor.slice(servidor.indexOf('const CLAVE_PASADA_REFERENCIAS='),servidor.indexOf('async function vincularAlbaranesAlRegistrar')),{
  app:{get:(_ruta,...fns)=>rutas.set('GET',fns.at(-1)),post:(_ruta,...fns)=>rutas.set('POST',fns.at(-1))},
  requireAuth:()=>null,soloMandaContabilidad:()=>null,localesScope:()=>[],dbGet:db.get,dbAll:db.all,
  transaccionPaginas:fn=>fn(db),crypto,compararBases,diferenciaAlbaranesRelevante,facturaVinculable,planificarReferenciasHistoricas,RESERVADA_CONCILIACION:'FALSE',
  conciliarCompra:async()=>{throw new Error('No debe escribir');},
 });
 const llamar=async(m,body={})=>{
  const res={codigo:200,setHeader(){},status(n){this.codigo=n;return this;},json(r){this.respuesta=r;}};
  await rutas.get(m)({query:{previa:'1'},body},res,e=>{throw e;});
  return res;
 };
 const {vistaPrevia}= (await llamar('GET')).respuesta;
 assert.equal(vistaPrevia.vinculables,1);
 assert.equal(vistaPrevia.detalle[0].albaranes[0].id,7);
 assert.equal(mutaciones.length,0);
 filas=[f,manual];
 assert.equal((await llamar('POST',{huella:vistaPrevia.huella})).codigo,409);
 assert.equal(mutaciones.length,0);
});
