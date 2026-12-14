import vm from 'node:vm';
import {readFileSync} from 'node:fs';
import {compararBases} from '../../src/modules/facturas/albaranes-vinculos.js';
import {resumenConciliacion} from '../../src/modules/facturas/conciliacion.js';
import {indiceDescartes, descartadosDe} from '../../src/modules/facturas/descartes.js';
import {indiceCategorias, categoriasDe, soloCategorias} from '../../src/modules/facturas/categorias.js';
import {esCompraDirecta, sonAbonoYFactura} from '../../src/modules/facturas/conciliacion-detalle.js';
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {leerReferenciasAlbaran} from '../../src/modules/facturas/referencias-albaran.js';
import {cotejarNumeros, proponerAlbaranes} from '../../src/modules/facturas/albaranes-vinculos.js';
import {conciliarDocumentos} from '../../src/modules/facturas/conciliar-decision.js';
import {conEsquema, disponible, motivoSalto} from '../helpers/pgtmp.js';

const factura={id:1,tipo:'factura',local:'Blanes',empresa:'SLU',nif:'B12345678',fecha:'2026-12-01',periodo_facturado:'2026-11',base_imponible:100,total:121};
const entrega = (id, numero_factura, base_imponible, cambios={}) => ({
  ...factura,id,tipo:'albaran',fecha:'2026-11-27',numero_factura,base_imponible,total:base_imponible*1.1,...cambios
});

test('lee referencias SERHS, DDI y formatos sin etiqueta',()=>{
 const texto='Ref. de albarà: CV326/141487\n27.11.2026/829728092/mercancía\n2026-AL-12345\nVE26/12345';
 assert.deepEqual(new Set(leerReferenciasAlbaran(texto)),new Set(['CV326/141487','829728092','2026-AL-12345','VE26/12345']));
});

test('el número exacto exige NIF, local, titular y una única ficha disponible',()=>{
 const f={...factura,referencias_albaranes:['CV326/141487','829728092','VE26/12345']};
 const notas=[
  entrega(2,'CV326/141487',60),
  entrega(3,'CV326/141487',60,{local:'Lloret'}),
  entrega(4,'CV326/141487',60,{empresa:'Otro'}),
  entrega(5,'829728092',40,{nif:null}),
  entrega(6,'VE26/12345',40,{conciliado_con:'99'}),
 ];
 const r=cotejarNumeros(f,notas);
 assert.deepEqual(r.coincidencias.map(a=>a.id),[2]);
 assert.deepEqual(r.faltantes,['829728092']);
 assert.deepEqual(r.noDisponibles,['VE26/12345']);
 assert.deepEqual(cotejarNumeros(f,[...notas,entrega(7,'CV326/141487',60)]).ambiguas,['CV326/141487']);
 assert.equal(cotejarNumeros(f,notas,new Set(['2'])).coincidencias.length,0);
});

test('propone por bases del periodo con 5 céntimos por albarán y admite abonos',()=>{
 const notas=[entrega(2,'A-2',39.95),entrega(3,'A-3',59.96),entrega(4,'A-4',25),
  entrega(5,'A-5',100,{fecha:'2026-10-27'}),entrega(6,'A-6',100,{nif:'B87654321'})];
 const r=proponerAlbaranes(factura,notas);
 assert.equal(r.estado,'cuadra');
 assert.deepEqual(r.preseleccion,[2,3]);
 assert.equal(r.diferencia,0.09);
 assert.equal(proponerAlbaranes(factura,[entrega(7,'A-7',99.94)]).estado,'sin-albaranes');
 const abono={...factura,total:-121,base_imponible:-100};
 assert.equal(proponerAlbaranes(abono,[...notas,entrega(8,'A-8',-100)]).albaranes[0].id,8);
 const alternativa=proponerAlbaranes({...factura,referencias_albaranes:['CV326/141487']},notas);
 assert.deepEqual(alternativa.faltantes,['CV326/141487']);
 assert.equal(alternativa.porBases,true);
});

test('PostgreSQL: guarda solo referencia exacta; impide dos facturas, permite quitar y conserva el gasto',async t=>{
 if(!await disponible()){t.skip(motivoSalto());return;}
 const db=await conEsquema();
 try {
  await db.raw(`CREATE TABLE facturas (id int PRIMARY KEY,tipo text,local text,empresa text,nif text,numero_factura text,
   base_imponible numeric,total numeric,referencias_albaranes jsonb,conciliado_con text,conciliado_por text,conciliado_en text);
   CREATE TABLE config(key text PRIMARY KEY,value text);
   CREATE TABLE fic_auditoria(entidad text,entidad_id int,accion text,local text,worker_id int,autor text,detalle text,creado_en text);
   INSERT INTO facturas VALUES
    (1,'factura','Blanes','SLU','B12345678','FVN26/086490',100,121,'["CV326/141487"]',NULL,NULL,NULL),
    (2,'albaran','Blanes','SLU','B12345678','CV326/141487',60,72.60,NULL,NULL,NULL,NULL),
    (3,'albaran','Blanes','SLU','B12345678','CV326/141488',40,48.40,NULL,NULL,NULL,NULL),
    (4,'factura','Blanes','SLU','B12345678','Otro',10,12.10,NULL,NULL,NULL,NULL),
    (5,'ticket','Blanes','SLU','B12345678','TK',50,60.50,NULL,NULL,NULL,NULL)`);
  const gasto=()=>db.get("SELECT SUM(total)::float AS total FROM facturas WHERE tipo IN ('factura','ticket')");
  const antes=await gasto();
  const deps={transaccion:async fn=>{
   await db.run('BEGIN');
   try { const r=await fn(db);await db.run('COMMIT');return r; }
   catch(e){await db.run('ROLLBACK');throw e;}
  },autor:'Prueba',ahora:()=> '2026-12-03',puedeAcceder:()=>true};
  await conciliarDocumentos({...deps,candidatasExactas:async db=>({filas:await db.all("SELECT * FROM facturas WHERE tipo='albaran' ORDER BY id FOR UPDATE")})},1);
  assert.equal((await db.get('SELECT conciliado_con FROM facturas WHERE id=1')).conciliado_con,'[2]');
  assert.equal((await db.get('SELECT conciliado_con FROM facturas WHERE id=3')).conciliado_con,null);
  await assert.rejects(conciliarDocumentos(deps,4,[2]),e=>e.status===409);
  await conciliarDocumentos(deps,1,[3],{agregar:true});
  await assert.rejects(conciliarDocumentos(deps,1,[3],{anteriores:[2]}),e=>e.status===409);
  await conciliarDocumentos(deps,1,[],{quitar:2});
  assert.equal((await db.get('SELECT conciliado_con FROM facturas WHERE id=2')).conciliado_con,null);
  assert.equal((await db.get('SELECT conciliado_con FROM facturas WHERE id=1')).conciliado_con,'[3]');
  assert.deepEqual(await gasto(),antes);
 }finally{await db.fin();}
});

test('el histórico lee una referencia DDI de las líneas y deja el vínculo como propuesta',async t=>{
 if(!await disponible()){t.skip(motivoSalto());return;}
 const db=await conEsquema();
 try {
  await db.raw(`CREATE TABLE facturas (id int,local text,empresa text,tipo text,fecha text,numero_factura text,
   proveedor text,nif text,concepto text,base_imponible numeric,total numeric,drive_url text,
   conciliado_con text,conciliado_por text,conciliado_en text,sin_albaran_por text,sin_albaran_en text,
   periodo_facturado text,referencias_albaranes jsonb,abono_factura_id int,dup_estado text,file_hash text,factura_mensual_id int);
   CREATE TABLE factura_lineas (factura_id int, descripcion text);
   CREATE TABLE facturas_recepciones (id int,resultado jsonb,hash text);
   CREATE TABLE facturas_conciliacion_descartes (factura_id int,albaran_id int);
   CREATE TABLE facturas_proveedor_cats (prov_clave text,categoria text,subcategoria text);
   INSERT INTO facturas(id,local,empresa,tipo,fecha,numero_factura,proveedor,nif,base_imponible,total) VALUES
    (1,'Blanes','SLU','factura','2026-11-30','7822120578','DDI','B12345678',100,121),
    (2,'Blanes','SLU','albaran','2026-11-27','829728092','DDI','B12345678',100,121),
    (3,'Lloret','SLU','albaran','2026-11-27','829728092','DDI','B12345678',100,121);
   INSERT INTO factura_lineas VALUES (1,'27.11.2026/829728092/mercancía');`);
  let handler;
  const source=readFileSync(new URL('../../server.js',import.meta.url),'utf8');
  const inicio=source.indexOf('app.get("/api/facturas/conciliacion"');
  const fin=source.indexOf('app.put("/api/facturas/:id/referencias-albaranes"',inicio);
  const constante=source.slice(source.indexOf('const RESERVADA_CONCILIACION'),source.indexOf('async function compraParaConciliacion'));
  vm.runInNewContext(constante+source.slice(inicio,fin),{
   app:{get:(_ruta,_auth,fn)=>{handler=fn;}},requireAuth:()=>null,localesScope:()=>['Blanes'],
   DOCUMENTO_CON_PAGO_PREVISTO:"COALESCE(tipo,'factura') IN ('factura','ticket')",SIN_ALBARANES:"COALESCE(tipo,'factura') IN ('factura','ticket') AND factura_mensual_id IS NULL",
   SIN_DUDAS:"COALESCE(dup_estado,'') NOT IN ('duda','duplicado')",dbAll:db.all,
   leerReferenciasAlbaran,indiceDescartes,descartadosDe,indiceCategorias,categoriasDe,soloCategorias,
   sonAbonoYFactura,esCompraDirecta,proponerAlbaranes,compararBases,resumenConciliacion,console,
  });
  const revisar=async()=>{
   let datos;
   await handler({query:{historico:'1'}},{json:r=>{datos=r;},status(){return this;}});
   assert.equal(datos.ok,true);
   return datos.propuestas[0];
  };
  const propuesta=await revisar();
  assert.equal(propuesta.estado,'cuadra');
  assert.equal(propuesta.albaranes.length,1);
  assert.equal(propuesta.albaranes[0].id,2);
  assert.equal((await db.get('SELECT conciliado_con FROM facturas WHERE id=2')).conciliado_con,null);
  await db.run('INSERT INTO facturas_conciliacion_descartes VALUES (1,2)');
  assert.equal((await revisar()).albaranes.length,0);
 }finally{await db.fin();}
});

test('Avícola 10464667 muestra albaranes de las dos quincenas sin marcarlos ni vincularlos',()=>{
 const f={...factura,nif:'A17101882',numero_factura:'10464667'};
 const a=(id,fecha,extra={})=>entrega(id,'ENT-'+id,37.5,{nif:f.nif,total:39,fecha,...extra});
 const propuestas=proponerAlbaranes(f,[a(5,'2026-11-25'),a(6,'2026-11-26'),a(7,'2026-12-10'),
  a(8,'2026-12-11'),a(9,'2026-12-10',{local:'Otro'}),a(10,'2026-12-09'),a(11,'2026-12-08',{conciliado_con:'2'})],new Set(['10']));
 assert.deepEqual(propuestas.albaranes.map(x=>x.id),[6,7]);
 assert.deepEqual(propuestas.preseleccion,[]);
 assert.equal(propuestas.estado,'parcial');
});
