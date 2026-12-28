import test from 'node:test';
import assert from 'node:assert/strict';
import {disponible,conEsquema,motivoSalto} from '../helpers/pgtmp.js';
import {IMPUTACION_COMPRAS_SCHEMA, EMPRESA_EVENTOS} from '../../src/modules/facturas/imputacion-compras.js';
import {AUTOREGISTRO_SCHEMA} from '../../src/modules/facturas/autoregistro.js';
import {registrarAutoRegistro} from '../../src/modules/facturas/autoregistro-rutas.js';
import {vistaPreviaCompras} from '../../scripts/vista-previa-compras.mjs';
import {RECEPCION_SCHEMA} from '../../src/modules/facturas/recepcion.js';

test('vista previa de Compras en PostgreSQL: solo lectura, PDF preferido, reserva y confirmación con huella',async t=>{
 if(!await disponible())return t.skip(motivoSalto());
 const db=await conEsquema();
 try{
  await db.raw(RECEPCION_SCHEMA);
  await db.raw(AUTOREGISTRO_SCHEMA);
  await db.raw(`CREATE TABLE facturas(id serial PRIMARY KEY,numero_factura text,tipo text,empresa text,local text,nif text,proveedor text,total numeric,
    dup_estado text,file_hash text,base_imponible numeric,fecha text);
    CREATE TABLE facturas_locales(local text,empresa text,cif text);
    CREATE TABLE facturas_proveedor_alias(nif text,proveedor text,clave text);
    CREATE TABLE facturas_proveedor_fichas(clave text,datos jsonb);
    CREATE TABLE config(key text,value text);
    CREATE TABLE ventas_diarias(local text,dia text,ventas numeric);
    INSERT INTO facturas_proveedor_alias VALUES ('B60599461','Proveedor impreso','proveedor impreso');
    INSERT INTO facturas_locales VALUES ('La Tapeta - Blanes','SLU','B70799135');
    INSERT INTO facturas(numero_factura,tipo,empresa,local,nif,total,base_imponible) VALUES
      ('C-0099','factura','SLU','La Tapeta - Blanes','B60599461',121,100);`);
  await db.raw(IMPUTACION_COMPRAS_SCHEMA);
  const datos={nif_proveedor:'B60599461',nif_receptor:'B70799135',proveedor:'Proveedor impreso',tipo:'factura',
   titulo_documento:'Factura',numero_factura:'C-0100',direccion_entrega:'Muralla 28',
   fecha:new Intl.DateTimeFormat('sv-SE',{timeZone:'Europe/Madrid'}).format(new Date()),
   base_imponible:100,cuota_iva:21,porcentaje_iva:21,total:121,iva_desglose:[{base:100,tipo:21,cuota:21}]};
  const lectura={datos,segunda:datos};
  const venta={...datos,proveedor:'Del Amor Uriel SLU',nif_proveedor:'B70799135',nif_receptor:'B60599461',numero_factura:'A967'};
  const insertar=(id,mime,resultado,hash=String(id))=>db.run(`INSERT INTO facturas_recepciones
    (id,clave,hash,canal,local,nombre,mime,estado,original,resultado)
    VALUES (?,?,?,'Manual','La Tapeta - Blanes','Documento',?,'revision',?,?::jsonb) RETURNING id`,
    [id,String(id),hash,mime,Buffer.from('original'),JSON.stringify(resultado)]);
  const skello={...datos,numero_factura:'ES-2026-12-04-44576'};
  await insertar(4484,'image/jpeg',{datos:{...skello,fecha:'2010-01-01'},segunda:skello});
  await db.run("INSERT INTO facturas(numero_factura,tipo,empresa,local,nif,total,base_imponible) VALUES('ES-2026-11-04-44500','factura','SLU','La Tapeta - Blanes','B60599461',121,100)");
  await insertar(4485,'application/pdf',{datos:skello,segunda:skello,borrador:{datos:{proveedor:'Borrador por verificar'}},avisos:[{campo:'lineas',texto:'Una fila no cuadra.'}]});
  await insertar(3147,'application/pdf',lectura);
  await insertar(3025,'application/pdf',lectura);
  await insertar(3026,'application/pdf',lectura,'3025');
  await insertar(9000,'application/pdf',{datos:venta,segunda:venta});
  const rutas=new Map();
  registrarAutoRegistro(Object.fromEntries(['get','post','put','delete'].map(m=>[m,(ruta,_auth,fn)=>rutas.set(m+' '+ruta,fn)])),{
   auth:null,db,reservadaFactura:'FALSE',scope:()=>[],actor:()=> 'contabilidad',conBloqueo:fn=>fn(),
   transaccion:async fn=>{await db.raw('BEGIN');try{const r=await fn(db);await db.raw('COMMIT');return r;}
    catch(e){await db.raw('ROLLBACK');throw e;}},
  });
  const ruta='/api/facturas/auto-registro';
  const llamar=async(m,sufijo,body={},params={})=>{
   const res={codigo:200,setHeader(){},status(n){this.codigo=n;return this;},json(r){this.respuesta=r;}};
   await rutas.get(m+' '+ruta+sufijo)({body,params},res,e=>{throw e;});return res;
  };
  const originales=()=>db.all('SELECT id,estado,original,resultado FROM facturas_recepciones ORDER BY id');
  const antes=await originales();
  const previa=(await llamar('get','/vista-previa')).respuesta;
  assert.deepEqual(previa.resumen,{registrar:1,duplicado:1,descartar:1,reintentar:0,provisional:0,revisar:0,repartir:0,eventos:0});
  assert.equal(previa.data.find(c=>String(c.id)==='4485').accion,'registrar');
  assert.deepEqual(await originales(),antes);
  const reporte=await vistaPreviaCompras({query:db.raw});
  assert.deepEqual({...reporte.acciones,repartir:reporte.repartir,eventos:reporte.eventos},previa.resumen);
  assert.deepEqual(await originales(),antes);
  assert.equal((await llamar('post','/aplicar',{huella:'obsoleta'})).codigo,409);
  assert.deepEqual(await originales(),antes);
  assert.equal((await llamar('post','/aplicar',{huella:previa.huella})).codigo,200);
  const sinDescartar=await originales();
  assert.equal(sinDescartar.find(f=>Number(f.id)===9000).estado,'revision');
  const soloDescarte=(await llamar('get','/vista-previa')).respuesta;
  assert.equal((await llamar('post','/aplicar',{huella:soloDescarte.huella,descartes:['4485']})).codigo,409);
  assert.equal((await llamar('post','/aplicar',{huella:soloDescarte.huella,descartes:['9000']})).codigo,200);
  const despues=await originales();
  const encolada=despues.find(f=>Number(f.id)===4485).resultado;
  assert.equal(encolada.borrador.datos.proveedor,'Borrador por verificar');
  assert.equal(encolada.planAuto.datos._detallePorRevisar,'Una fila no cuadra.');
  for(const id of [3147,3025,3026])assert.deepEqual(despues.find(f=>Number(f.id)===id),antes.find(f=>Number(f.id)===id));
  for(const [id,estado] of [[4484,'duplicado'],[4485,'pendiente'],[9000,'descartado']]){
   const f=despues.find(f=>Number(f.id)===id);
   assert.equal(f.estado,estado);assert.equal(f.original.toString(),'original');assert.ok(f.resultado.autoRegistro);
  }
  assert.equal((await llamar('get','/metricas')).codigo,200);
  assert.equal((await llamar('post','/:id/deshacer',{}, {id:'9000'})).codigo,200);
  assert.equal((await db.get('SELECT estado FROM facturas_recepciones WHERE id=9000')).estado,'revision');
  const eventos={...datos,nombre_receptor:EMPRESA_EVENTOS,nif_receptor:'B13834312',numero_factura:'C-0101'};
  const proforma={...datos,titulo_documento:'Proforma PRV-18',numero_factura:'PRV-18'};
  const euro={...datos,nif_proveedor:'B17972860',proveedor:'ASSESSORIA EUROCOMPTE LLORET SL',numero_factura:'EU-1000',
   direccion_entrega:null,periodo_facturado:datos.fecha.slice(0,7),
   evidencia_emisor:{nif_literal:'B17972860',nombre_literal:'ASSESSORIA EUROCOMPTE LLORET SL'}};
  await db.run(`INSERT INTO ventas_diarias VALUES ('La Tapeta - Blanes',?,20),('La Tapeta - Lloret',?,30),('La Tapeta - Girona',?,50)`,
   [datos.fecha,datos.fecha,datos.fecha]);
  await insertar(4796,'application/pdf',{datos:eventos,segunda:eventos});
  await insertar(4800,'application/pdf',{datos:proforma,segunda:proforma});
  await insertar(4794,'application/pdf',{datos:euro,segunda:euro});
  const sinMutar=await originales();
  const ampliada=(await llamar('get','/vista-previa')).respuesta;
  assert.equal(ampliada.resumen.eventos,1);
  assert.equal(ampliada.resumen.repartir,1);
  assert.equal(ampliada.resumen.provisional,1);
  assert.deepEqual(ampliada.data.find(f=>Number(f.id)===4794).imputacion.partes.map(p=>p.centimos),[2420,3630,6050]);
  assert.deepEqual(await originales(),sinMutar);

 }finally{await db.fin();}
});

test('«Casi todas solas» en PostgreSQL: un CIF mal leído entra con el de la ficha, apagado no cambia nada y el ensayo compara con lo confirmado',async t=>{
 if(!await disponible())return t.skip(motivoSalto());
 const db=await conEsquema();
 try{
  await db.raw(RECEPCION_SCHEMA+AUTOREGISTRO_SCHEMA+`CREATE TABLE facturas(id serial PRIMARY KEY,numero_factura text,tipo text,empresa text,local text,nif text,proveedor text,total numeric,
    dup_estado text,file_hash text,base_imponible numeric,fecha text);
    CREATE TABLE facturas_locales(local text,empresa text,cif text); CREATE TABLE facturas_proveedor_alias(nif text,proveedor text,clave text);
    CREATE TABLE facturas_proveedor_fichas(clave text,datos jsonb); CREATE TABLE config(key text PRIMARY KEY,value text); CREATE TABLE ventas_diarias(local text,dia text,ventas numeric);
    INSERT INTO facturas_proveedor_alias VALUES ('B63190037','BON PA 2003, S.L.','bon pa');
    INSERT INTO facturas_locales VALUES ('La Tapeta - Blanes','SLU','B70799135');
    INSERT INTO facturas(numero_factura,tipo,empresa,local,nif,total,base_imponible,fecha) VALUES ('2026020001','albaran','SLU','La Tapeta - Blanes','B63190037',55,50,'2026-12-01'),('2026020760','albaran','SLU','La Tapeta - Blanes','B63190037',110,100,'2026-12-20');`);
  await db.raw(IMPUTACION_COMPRAS_SCHEMA);
  const hoy=new Intl.DateTimeFormat('sv-SE',{timeZone:'Europe/Madrid'}).format(new Date());
  const leer=(numero_factura,nif,fecha=hoy)=>({tipo:'albaran',titulo_documento:'ALBARÁN',proveedor:'BON PA 2003, S.L.',nif_proveedor:nif,nif_receptor:'B70799135',numero_factura,direccion_entrega:'Muralla 28',fecha,
   evidencia_emisor:{nombre_literal:'BON PA 2003, S.L.',nif_literal:nif,ubicacion_nif:'cabecera'},base_imponible:100,cuota_iva:10,total:110,iva_desglose:[{base:100,tipo:10,cuota:10}]});
  const meter=(id,estado,resultado,creado=new Date())=>db.run(`INSERT INTO facturas_recepciones(id,clave,hash,canal,local,nombre,mime,estado,original,resultado,creado) VALUES (?,?,?,'Manual','La Tapeta - Blanes','D','image/jpeg',?,?,?::jsonb,?) RETURNING id`,
   [id,String(id),String(id),estado,Buffer.from('x'),JSON.stringify(resultado),creado]);
  const mal=leer('2026020999','B63190301');
  await meter(1,'revision',{contraste:{primera:mal,segunda:leer('2026020999','B63190001')}});
  const c=leer('2026020760','B63190001','2026-12-20');
  await meter(2,'registrado',{facturaId:2,revisionPrevia:{avisos:[],contraste:{primera:c,segunda:c}}},new Date('2026-12-21T10:00:00Z'));
  const rutas=new Map();
  registrarAutoRegistro(Object.fromEntries(['get','post','put','delete'].map(m=>[m,(ruta,_a,fn)=>rutas.set(m+' '+ruta,fn)])),{auth:null,db,reservadaFactura:'FALSE',scope:()=>[],actor:()=>'u',conBloqueo:fn=>fn(),transaccion:fn=>fn(db)});
  const llamar=async(m,sufijo,extra={})=>{let r;await rutas.get(m+' /api/facturas/auto-registro'+sufijo)({query:{},params:{},body:{},user:{rol:'direccion'},...extra},{setHeader(){},status(){return this;},json(x){r=x;}},e=>{throw e;});return r;};
  let p=(await llamar('get','/vista-previa')).data[0];
  assert.equal(p.accion,'revisar');assert.match(p.motivo,/NIF impreso/,'apagado, como siempre');
  await llamar('put','/ajustes',{body:{activo:true,maximo:100,amplio:true}});
  p=(await llamar('get','/vista-previa')).data[0];
  assert.equal(p.accion,'registrar');assert.match(p.motivo,/CIF mal leído/);
  await llamar('put','/ajustes',{body:{activo:true,maximo:50}});
  assert.equal(JSON.parse((await db.get("SELECT value FROM config WHERE key='compras_registro_trabajador'")).value).amplio,true,'cambiar el límite no lo apaga');
  const e=await llamar('get','/ensayo');
  assert.equal(e.data.length,1);assert.equal(e.data[0].solo,true,e.data[0].motivo);assert.deepEqual(e.data[0].distinto,[]);
  await db.raw("UPDATE facturas SET total=120 WHERE id=2");
  assert.deepEqual((await llamar('get','/ensayo')).data[0].distinto,['total']);
 }finally{await db.fin();}
});
