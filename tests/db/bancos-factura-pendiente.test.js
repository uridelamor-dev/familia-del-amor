import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {runInNewContext} from 'node:vm';
import {conEsquema,disponible,motivoSalto} from '../helpers/pgtmp.js';
import {BANCOS_SCHEMA,registrarBancos} from '../../src/modules/bancos/servicio.js';

test('el filtro busca en concepto, referencia y tipo de recibo, sin distinguir acentos',async()=>{
 const codigo=await readFile(new URL('../../public/panel/bancos.js',import.meta.url),'utf8');
 const inicio=codigo.indexOf('const banTextoBusqueda='), fin=codigo.indexOf('function banPeriodo');
 const buscar=runInNewContext(codigo.slice(inicio,fin)+'\nbanCoincideBusqueda');
 const m={concepto:'RECIBO FACTOR ENERGÍA S.A.',referencia:'ABC-426',tipo_suministro:'Electricidad'};
 assert.ok(buscar(m,'factor energia'));
 assert.ok(buscar(m,'luz'));
 assert.ok(buscar(m,'ABC 426'));
 assert.ok(buscar(m,''));
 assert.ok(!buscar(m,'Gas'));
});
test('un cargo de Factor Energía genera un único aviso interno con periodo e histórico, sin tocar su clasificación',async t=>{
 if(!await disponible())return t.skip(motivoSalto());
 const db=await conEsquema();
 try{
  await db.raw(BANCOS_SCHEMA);
  await db.raw(BANCOS_SCHEMA);
  await db.raw(`CREATE TABLE facturas_locales (local TEXT,local_contable TEXT,empresa TEXT);
    INSERT INTO facturas_locales VALUES ('La Tapeta - Girona',NULL,'Empresa'),('La Tapeta - Blanes',NULL,'Otra');
    INSERT INTO banco_cuentas(nombre,empresa,banco,ultimos4) VALUES ('Principal','Empresa','CaixaBank','1234');
    INSERT INTO banco_importaciones(id,cuenta_id,mes,archivo,contenido,hash,mapa)
     VALUES ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa',1,'2026-11','prueba','prueba','prueba','{}');
    INSERT INTO banco_movimientos(cuenta_id,importacion_id,fecha,concepto,importe,huella)
     VALUES (1,'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa','2026-11-17','RECIBO FACTOR ENERGÍA',-15364,'uno'),
      (1,'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa','2026-11-17','ABONO',15364,'dos'),
      (1,'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa','2026-11-17','COMISIONES',-100,'tres');`);
  const pool={query:db.raw,connect:async()=>({query:db.raw,release(){}})},rutas=new Map(),registrar=m=>(ruta,_auth,fn)=>rutas.set(m+ruta,fn);
  registrarBancos({get:registrar('GET'),post:registrar('POST')},{pool,auth:()=>()=>{}});
  async function call(m,r,body={},query={}){
   const res={code:200,status(n){this.code=n;return this;},json(v){this.body=v;}};
   await rutas.get(m+'/api/bancos'+r)({body,query,user:{rol:'direccion',username:'prueba'}},res);
   return res;
  }
  const id=1, datos={id,proveedor:'Factor Energía',tipo:'Electricidad',periodo:'2026-10',local:'La Tapeta - Girona',estado:'pendiente'};
  assert.equal((await call('POST','/factura-por-reclamar',{...datos,id:2})).code,404);
  assert.equal((await call('POST','/factura-por-reclamar',{...datos,id:3})).code,400);
  assert.equal((await call('POST','/factura-por-reclamar',{...datos,local:'La Tapeta - Blanes'})).code,400);
  assert.equal((await call('POST','/factura-por-reclamar',datos)).code,200);
  assert.equal((await call('POST','/factura-por-reclamar',datos)).code,200);
  const listado=mes=>call('GET','/facturas-por-reclamar',{}, {mes});
  assert.equal((await listado('2026-09')).body.data.length,0);
  const abiertas=(await listado('2026-10')).body.data;
  assert.equal(abiertas.length,1);assert.equal(abiertas[0].tipo,'Electricidad');assert.equal(abiertas[0].fecha,'2026-11-17');
  assert.equal((await call('POST','/factura-por-reclamar',{...datos,estado:'reclamada'})).code,200);
  assert.equal((await listado('2026-11')).body.data[0].estado,'reclamada');
  assert.equal((await call('POST','/factura-por-reclamar',{...datos,estado:'recibida'})).code,200);
  assert.equal((await listado('2026-11')).body.data.length,0);
  assert.equal((await call('POST','/factura-por-reclamar',datos)).code,200);
  await db.run("INSERT INTO banco_conciliaciones(movimiento_id,factura_id,pago_anterior) VALUES (?,?,?)",[id,89,'{}']);
  assert.equal((await listado('2026-11')).body.data.length,0);
  assert.equal((await call('POST','/factura-por-reclamar',datos)).code,409);
  assert.deepEqual(await db.get('SELECT categoria,revisado FROM banco_movimientos WHERE id=?',[id]),{categoria:'Por revisar',revisado:false});
 }finally{await db.fin();}
});


test('la vista previa no cambia movimientos y un TPV de Lloret deja de contar al clasificar y vuelve al deshacer',async t=>{
 if(!await disponible())return t.skip(motivoSalto());
 const db=await conEsquema();
 try{
  await db.raw(BANCOS_SCHEMA);
  await db.raw(`INSERT INTO banco_cuentas(nombre,empresa,banco,ultimos4) VALUES ('SLU','SLU','CaixaBank','2210');
    INSERT INTO banco_importaciones(id,cuenta_id,mes,archivo,contenido,hash,mapa)
     VALUES ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa',1,'2026-11','prueba','prueba','prueba','{}');
    INSERT INTO banco_movimientos(cuenta_id,importacion_id,fecha,concepto,importe,huella) VALUES
     (1,'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa','2026-11-30','ON 367473113 3011',242727,'uno'),
     (1,'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa','2026-11-30','ON 999999999 3011',242727,'dos');`);
  const pool={query:db.raw,connect:async()=>({query:db.raw,release(){}})},rutas=new Map(),registrar=m=>(ruta,_auth,fn)=>rutas.set(m+ruta,fn);
  registrarBancos({get:registrar('GET'),post:registrar('POST')},{pool,auth:()=>()=>{}});
  async function call(m,r,datos){
   const res={code:200,status(n){this.code=n;return this;},json(v){this.body=v;}};
   await rutas.get(m+'/api/bancos'+r)({body:datos,query:datos,user:{rol:'direccion',username:'prueba'}},res);
   assert.equal(res.code,200,JSON.stringify(res.body));return res.body;
  }
  const hoja={cuenta:1,mes:'2026-11'};
  const estado=async()=>{
   const r=await call('GET','/estado',hoja);
   return r.data.find(f=>f.mes===hoja.mes).resueltos;
  };
  assert.equal(await estado(),0);
  const plan=await call('GET','/clasificaciones-conocidas',hoja);
  assert.equal(plan.total,1);
  assert.equal(plan.data[0].local,'La Tapeta - Lloret');
  assert.equal(await estado(),0);
  assert.equal((await call('POST','/clasificaciones-conocidas',{...hoja,huella:plan.huella})).total,1);
  assert.equal(await estado(),1);
  const vacio=await call('GET','/clasificaciones-conocidas',hoja);
  assert.equal((await call('POST','/clasificaciones-conocidas',{...hoja,huella:vacio.huella})).total,0);
  await call('POST','/deshacer-automatico',{id:1});
  assert.equal(await estado(),0);
  assert.equal((await call('GET','/clasificaciones-conocidas',hoja)).total,0);
 }finally{await db.fin();}
});
