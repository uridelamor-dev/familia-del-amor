import {test} from 'node:test';
import assert from 'node:assert/strict';
import {conEsquema,disponible,motivoSalto} from '../helpers/pgtmp.js';
import {BANCOS_SCHEMA} from "../../src/modules/bancos/servicio.js";
import {CIERRE_MES_SCHEMA,registrarCierreMes} from '../../src/modules/facturas/cierre-mes.js';
test("un cierre aísla por titular, local y mes, admite sincronización y se puede reabrir",async t=>{
 if(!await disponible())return t.skip(motivoSalto());
 const db=await conEsquema();
 try {
  await db.raw(`CREATE TABLE facturas(id int primary key,empresa text,local text,fecha text,periodo_facturado text,tipo text,
    proveedor text,nif text,numero_factura text,concepto text,total numeric,base_imponible numeric,cuota_iva numeric,
    iva_desglose text,porcentaje_iva numeric,recargo_equivalencia numeric,retencion numeric,otros_cargos numeric,
    pagado int,fecha_pago text,vencimiento text,conciliado_con text,dup_estado text,abono_factura_id int,
    pago_medio text,pago_justificante text,albaran_pago_directo bool,pago_origen text,pago_revision text,reparto text,sheet_synced int,
    cargos_base jsonb,lineas_iva_incluido bool,referencias_albaranes jsonb,sin_albaran_por text,vencimiento_origen text,pago_automatico int);
    CREATE TABLE factura_lineas(factura_id int,importe numeric);
    CREATE TABLE inv_cierres_recuento(local text,mes text,lineas jsonb);`);
  await db.raw(CIERRE_MES_SCHEMA);
  await db.raw(CIERRE_MES_SCHEMA);
  await db.raw(`INSERT INTO facturas(id,empresa,local,fecha,tipo,total) VALUES
    (1,'A','Lloret','2026-11-01','factura',10),(2,'A','Girona','2026-11-01','factura',10);
    INSERT INTO factura_lineas VALUES(1,10);
    INSERT INTO facturas_cierres_mes(empresa,local,mes,cerrado,autor) VALUES('A','Lloret','2026-11',true,'prueba');`);
  await assert.rejects(db.raw("UPDATE facturas SET total=20 WHERE id=1"),/Mes de compras cerrado/);
  await assert.rejects(db.raw("UPDATE facturas SET cargos_base='[]' WHERE id=1"),/Mes de compras cerrado/);
  // El pago cuenta en el mes en que se paga: con noviembre cerrado se puede pagar en diciembre…
  await db.raw("UPDATE facturas SET pagado=1,fecha_pago='2026-12-03',pago_medio='transferencia' WHERE id=1");
  // …pero no con fecha de pago en el mes cerrado, ni cambiar un pago hecho en él.
  await assert.rejects(db.raw("UPDATE facturas SET fecha_pago='2026-11-28' WHERE id=1"),/Mes de compras cerrado/);
  // Si se cambia algo más que el pago, manda el mes de la factura.
  await assert.rejects(db.raw("UPDATE facturas SET pagado=0,fecha_pago=NULL,total=11 WHERE id=1"),/Mes de compras cerrado/);
  await assert.rejects(db.raw("UPDATE factura_lineas SET importe=20 WHERE factura_id=1"),/Mes de compras cerrado/);
  await assert.rejects(db.raw("INSERT INTO inv_cierres_recuento VALUES('Lloret','2026-11','{}')"),/Mes de inventario cerrado/);
  await db.raw("UPDATE facturas SET total=20 WHERE id=2");
  await db.raw("UPDATE facturas SET sheet_synced=1 WHERE id=1");
  await db.raw("UPDATE facturas_cierres_mes SET cerrado=false");
  await db.raw("UPDATE factura_lineas SET importe=20 WHERE factura_id=1");
  assert.equal(Number((await db.get('SELECT importe FROM factura_lineas WHERE factura_id=1')).importe),20);
 }finally{await db.fin();}
});

test('cierre muestra compras, cargos y huecos del ámbito y omite bancos sin permiso',async t=>{
 if(!await disponible())return t.skip(motivoSalto());
 const db=await conEsquema();
 try {
  await db.raw(BANCOS_SCHEMA);
  await db.raw(`CREATE TABLE facturas(id int,empresa text,local text,fecha text,periodo_facturado text,tipo text,
   proveedor text,numero_factura text,total numeric,pagado int,fecha_pago text,pago_medio text,pago_justificante text,
   retencion numeric,lineas_estado text,pago_revision text,albaran_pago_directo boolean,base_imponible numeric,cuota_iva numeric,
   conciliado_con text,dup_estado text,file_hash text);
   CREATE TABLE facturas_locales(empresa text,local text,local_contable text);
   CREATE TABLE facturas_cierres_mes(empresa text,local text,mes text,cerrado bool,autor text,actualizado timestamptz);
   CREATE TABLE facturas_recepciones(id int,resultado jsonb,hash text);
   CREATE TABLE facturas_incidencias_entrega(id int,empresa text,local text,fecha text,resuelta_en text,proveedor text,nota text,estimado_centimos int);
   CREATE TABLE inv_cierres_recuento(local text,mes text,fecha text,autor text);
   INSERT INTO facturas_locales(empresa,local) VALUES('A','Girona'),('A','Lloret');
   INSERT INTO facturas(id,empresa,local,fecha,periodo_facturado,tipo,total,pagado,lineas_estado,conciliado_con) VALUES
    (347,'A','Girona','2026-11-12',NULL,'albaran',NULL,0,'descuadre',NULL),
    (2,'A','Girona','2026-12-03','2026-11','factura',121,0,NULL,NULL),
    (3,'A','Girona','2026-11-14',NULL,'albaran',21,0,'ok','2'),
    (4,'A','Lloret','2026-11-16',NULL,'factura',100,0,NULL,NULL);
   INSERT INTO banco_cuentas(id,nombre,empresa,banco,ultimos4) VALUES
    (1,'Principal','A','CaixaBank','1234'),(2,'Otra','B','CaixaBank','2222');
   INSERT INTO banco_importaciones(id,cuenta_id,mes,archivo,contenido,hash,mapa,estado,periodo_inicio,periodo_fin) VALUES
    ('00000000-0000-0000-0000-000000000001',1,'2026-11','extracto.csv','','demo','{}','confirmada','2026-11-01','2026-11-20'),
    ('00000000-0000-0000-0000-000000000002',2,'2026-11','extracto.csv','','demo','{}','confirmada','2026-11-01','2026-11-22');
   INSERT INTO banco_movimientos(cuenta_id,importacion_id,fecha,concepto,importe,huella) VALUES
    (1,'00000000-0000-0000-0000-000000000001','2026-11-13','Cargo A',-1000,'a'),
    (2,'00000000-0000-0000-0000-000000000002','2026-11-13','Cargo B',-1000,'b');`);
  let get;
  registrarCierreMes({get(_ruta,_auth,handler){get=handler;},put(){}},{
   auth:()=>{},dbGet:db.get,dbAll:db.all,puedeAccederLocal:()=>true,puedeVerBancos:req=>req.accesoBanco,
   hoy:()=> '2026-12-01',
  });
  const consultar = async accesoBanco => {
   let resultado;
   await get({accesoBanco,query:{empresa:'A',local:'Girona',mes:'2026-11'}},
    {json:body=>{resultado=body;}},e=>{throw e;});
   return resultado;
  };
  const j=await consultar(true);
  assert.deepEqual(j.pendientes.map(f=>f.id),[2]);
  assert.deepEqual(j.albaranes.map(f=>f.id),[347]);
  assert.equal(j.albaranes[0].total,null);
  assert.deepEqual(j.diferencias,[]);
  assert.deepEqual(j.banco.map(m=>[m.cuenta_id,m.concepto]),[[1,'Cargo A']]);
  assert.deepEqual(j.extractos,[{cuentaId:1,cuenta:'Principal',ultimos4:'1234',desde:'2026-11-21',hasta:'2026-11-30'}]);
  const restringido=await consultar(false);
  assert.equal(restringido.banco_disponible,false);
  assert.deepEqual(restringido.banco,[]);
  assert.deepEqual(restringido.extractos,[]);
 }finally{await db.fin();}
});

test('reabrir un mes cerrado: Dirección o Silvia con todos los locales; cerrarlo, Contabilidad también',async t=>{
 if(!await disponible())return t.skip(motivoSalto());
 const db=await conEsquema();
 try {
  await db.raw(`CREATE TABLE facturas(id int primary key,empresa text,local text,fecha text,periodo_facturado text,tipo text,
    proveedor text,nif text,numero_factura text,concepto text,total numeric,base_imponible numeric,cuota_iva numeric,
    iva_desglose text,porcentaje_iva numeric,recargo_equivalencia numeric,retencion numeric,otros_cargos numeric,
    pagado int,fecha_pago text,vencimiento text,conciliado_con text,dup_estado text,abono_factura_id int,
    pago_medio text,pago_justificante text,albaran_pago_directo bool,pago_origen text,pago_revision text,reparto text,
    cargos_base jsonb,lineas_iva_incluido bool,referencias_albaranes jsonb,sin_albaran_por text,vencimiento_origen text,pago_automatico int);
    CREATE TABLE factura_lineas(factura_id int,importe numeric); CREATE TABLE inv_cierres_recuento(local text,mes text,lineas jsonb);
    CREATE TABLE facturas_locales(empresa text,local text,local_contable text);
    CREATE TABLE fic_auditoria(id serial,entidad text,accion text,local text,autor text,detalle text,creado_en text);
    INSERT INTO facturas_locales VALUES('A','Lloret',null);`);
  await db.raw(CIERRE_MES_SCHEMA);
  let put;
  registrarCierreMes({get(){},put(_r,_a,h){put=h;}},{auth:()=>{},dbGet:db.get,dbAll:db.all,puedeAccederLocal:()=>true,
    puedeVerBancos:()=>false,hoy:()=>'2026-12-18',transaccion:async fn=>fn({get:db.get,run:db.run})});
  const llamar=(rol,cerrado,mas={username:rol,local:'Lloret'})=>new Promise(r=>{const res={status(s){this.s=s;return this;},json(b){r({s:this.s||200,b});}};
    put({user:{rol,...mas},body:{empresa:'A',local:'Lloret',mes:'2026-11',cerrado}},res,e=>r({s:500,e}));});
  assert.equal((await llamar('contabilidad',true)).s,200);
  const r=await llamar('contabilidad',false);
  assert.equal(r.s,403); assert.match(r.b.error,/Solo Dirección/);
  assert.equal((await llamar('contabilidad',false,{username:'silvia'})).s,200);
  assert.equal((await llamar('contabilidad',true)).s,200);
  assert.equal((await llamar('direccion',false)).s,200);
 }finally{await db.fin();}
});
