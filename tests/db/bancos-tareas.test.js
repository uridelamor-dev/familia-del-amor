import {test} from 'node:test';
import assert from 'node:assert/strict';
import {conEsquema,disponible,motivoSalto} from '../helpers/pgtmp.js';
import {PAGOS_FASE1_SCHEMA} from '../../src/modules/facturas/pagos-fase1.js';
import {BANCOS_SCHEMA,BANCOS_RECIBOS_SCHEMA,registrarBancos,crearRecordatorioFacturas} from '../../src/modules/bancos/servicio.js';

async function montar(){
 const db=await conEsquema();
 await db.raw(BANCOS_SCHEMA);await db.raw(BANCOS_RECIBOS_SCHEMA);
 await db.raw("CREATE TABLE facturas_recepciones (id int,resultado jsonb,hash text)");
 await db.raw("CREATE TABLE facturas_repercusiones (compra_id int,reparto jsonb)");
 await db.raw("CREATE TABLE facturas_recurrentes (proveedor text,nif text,dia int,cuenta text,centimos bigint,empresa text,local text,desde text,hasta text)");
 await db.raw('CREATE TABLE facturas_locales(local TEXT,local_contable TEXT,empresa TEXT,cif TEXT)');
 await db.raw("INSERT INTO facturas_locales(local,empresa) VALUES('La Tapeta - Girona','Empresa A')");
 await db.raw('CREATE TABLE facturas(id SERIAL PRIMARY KEY,empresa TEXT,proveedor TEXT,nif TEXT,numero_factura TEXT,total NUMERIC,fecha TEXT,tipo TEXT,dup_estado TEXT,dup_de INTEGER,pagado INTEGER DEFAULT 0,fecha_pago TEXT,pago_origen TEXT,pago_automatico INTEGER DEFAULT 0,factura_mensual_id INTEGER,file_hash TEXT,vencimiento TEXT,revisar TEXT,iva_aviso TEXT,lineas_aviso TEXT,lineas_estado TEXT)');
 await db.raw(PAGOS_FASE1_SCHEMA);
 await db.raw("INSERT INTO facturas(empresa,proveedor,nif,numero_factura,total,fecha,tipo) VALUES('Empresa A','TUPINAMBA, S.A.','A58476961','TUP2611001',15,'2026-11-01','factura')");
 await db.raw("INSERT INTO banco_cuentas(nombre,empresa,banco,ultimos4) VALUES('Uno','Empresa A','Sabadell','1111'),('Dos','Empresa A','BBVA','2222')");
 await db.raw("INSERT INTO banco_importaciones(id,cuenta_id,mes,archivo,contenido,hash,mapa,estado,periodo_inicio,periodo_fin) VALUES('00000000-0000-4000-8000-000000000001',1,'2026-11','a','','','{}','confirmada','2025-06-26','2026-11-30')");
 // Hay parejas históricas escritas por su número en servicio.js (3, 281, 512…): lejos de ellas.
 await db.raw('ALTER SEQUENCE banco_movimientos_id_seq RESTART WITH 50001');
 let h=0;
 const mov=async(cuenta,fecha,concepto,importe)=>Number((await db.raw("INSERT INTO banco_movimientos(cuenta_id,importacion_id,fecha,concepto,importe,huella) VALUES($1,'00000000-0000-4000-8000-000000000001',$2,$3,$4,$5) RETURNING id",[cuenta,fecha,concepto,importe,'h'+(++h)])).rows[0].id);
 const pool={query:db.raw,connect:async()=>({query:db.raw,release(){}})},rutas={};
 const api=registrarBancos({get:(p,a,f)=>rutas['GET '+p]=f,post:(p,a,f)=>rutas['POST '+p]=f},{pool,auth:()=>()=>{}});
 const call=async(metodo,ruta,body={},query={},user={username:'Silvia',rol:'contabilidad'})=>{let out,code=200;await rutas[metodo+' /api/bancos'+ruta]({body,query,params:{},user},{status(n){code=n;return this;},json(v){out=v;}},e=>{throw e;});return {code,...out};};
 const fila=async id=>(await db.raw('SELECT categoria,revisado,sin_factura,traspaso_con,clasificacion_nota,clasificacion_local FROM banco_movimientos WHERE id=$1',[id])).rows[0];
 return {db,pool,api,mov,call,fila};
}

test('tareas: reparte el mes de todas las cuentas, guarda junto y lo deshace dejando todo como estaba',async t=>{
 if(!await disponible())return t.skip(motivoSalto());
 const {db,mov,call,fila}=await montar();
 try{
  const com=await mov(1,'2026-11-05','COMISION DIVISA',-100),efe=await mov(1,'2026-11-06','IMPOSICION EFECTIVO',50000),
   tup=await mov(1,'2026-11-12','TUPINAMBA SA TUP2611001',-1500),bon=await mov(1,'2026-11-13','BON PA 2003 S.L.',-2000),
   ret=await mov(2,'2026-11-14','Ret. efectivo a debito',-3000);
  let r=await call('GET','/tareas',{}, {mes:'2026-11'});
  assert.equal(r.code,200);
  const de=id=>r.data.find(m=>Number(m.id)===id);
  assert.deepEqual([com,efe,tup,bon,ret].map(i=>de(i).tarea),['ok','que','ok','fac','que']);
  assert.deepEqual(r.meses,[{mes:'2026-11',total:5,pendientes:5}]);
  assert.deepEqual(r.faltan.map(f=>f.cuenta),[2],'solo la cuenta sin extracto de ese mes');
  assert.equal(de(bon).proveedor,'BON PA 2003 S.L.');

  // Uno falla (falta el local) y los otros dos se guardan.
  const antes=await fila(com);
  const g=await call('POST','/tareas/guardar',{acciones:[{id:com,...de(com).accion},{id:tup,...de(tup).accion},{id:efe,tipo:'clasificar',categoria:'Ingreso de efectivo'}]});
  assert.equal(g.guardados,2);assert.equal(g.fallos.length,1);assert.match(g.fallos[0].error,/local/);
  assert.equal((await db.raw('SELECT pagado FROM facturas WHERE id=1')).rows[0].pagado,1);
  assert.equal((await fila(efe)).revisado,false);
  assert.equal((await call('POST','/tareas/deshacer',{lote:g.lote},{}, {username:'otra',rol:'contabilidad'})).code,404,'cada una deshace lo suyo');
  assert.equal((await call('POST','/tareas/deshacer',{lote:g.lote})).code,200);
  assert.deepEqual(await fila(com),antes);
  assert.equal((await db.raw('SELECT pagado FROM facturas WHERE id=1')).rows[0].pagado,0);
  assert.equal((await call('POST','/tareas/deshacer',{lote:g.lote})).code,409,'no se deshace dos veces');

  // Decir que una transferencia es de un proveedor la manda a «facturas», no la cierra.
  const s=await call('POST','/tareas/guardar',{acciones:[{id:ret,tipo:'clasificar',categoria:'Pago a proveedor',proveedor:'Peix Ros'}]});
  r=await call('GET','/tareas',{}, {mes:'2026-11'});assert.equal(de(ret).tarea,'fac');assert.equal(de(ret).proveedor,'Peix Ros');
  assert.equal((await call('POST','/tareas/deshacer',{lote:s.lote})).code,200);
  r=await call('GET','/tareas',{}, {mes:'2026-11'});assert.equal(de(ret).tarea,'que');assert.equal(de(ret).aviso_factura,null);

  // Sin factura: solo con motivo, y queda quién lo confirmó.
  assert.equal((await call('POST','/tareas/guardar',{acciones:[{id:bon,tipo:'sin_factura'}]})).code,409);
  const c=await call('POST','/tareas/guardar',{acciones:[{id:bon,tipo:'sin_factura',motivo:'El proveedor no la hace'}]});
  assert.match((await fila(bon)).clasificacion_nota,/confirmado por Silvia: El proveedor no la hace/);
  assert.equal((await call('POST','/tareas/deshacer',{lote:c.lote})).code,200);
  assert.equal((await fila(bon)).clasificacion_nota,null);

  // Preguntar a Uriel lo aparta; contestarlo cierra la pregunta.
  await call('POST','/tareas/guardar',{acciones:[{id:ret,tipo:'preguntar'}]});
  r=await call('GET','/tareas',{}, {mes:'2026-11'});assert.equal(de(ret).tarea,'uriel');assert.equal(de(ret).pregunta.autor,'Silvia');
  await call('POST','/tareas/guardar',{acciones:[{id:ret,tipo:'clasificar',categoria:'Retirada de efectivo',local:'La Tapeta - Girona'}]},{}, {username:'uriel',rol:'direccion'});
  r=await call('GET','/tareas',{}, {mes:'2026-11'});assert.equal(de(ret).tarea,'hecho');assert.equal(de(ret).pregunta,null);
 }finally{await db.fin();}
});

test('tareas: un traspaso entre dos cuentas se confirma y se deshace en las dos',async t=>{
 if(!await disponible())return t.skip(motivoSalto());
 const {db,mov,call,fila}=await montar();
 try{
  const a=await mov(1,'2026-11-10','TRASPASO',-9000),b=await mov(2,'2026-11-10','TRASPASO',9000);
  const r=await call('GET','/tareas',{}, {mes:'2026-11'});
  const x=r.data.find(m=>Number(m.id)===a);assert.equal(x.tarea,'ok');assert.deepEqual(x.accion,{tipo:'pareja',opuesto:b});
  const g=await call('POST','/tareas/guardar',{acciones:[{id:a,...x.accion}]});assert.equal(g.guardados,1);
  assert.equal(Number((await fila(b)).traspaso_con),a);
  assert.equal((await call('POST','/tareas/deshacer',{lote:g.lote})).code,200);
  assert.equal((await fila(a)).traspaso_con,null);assert.equal((await fila(b)).revisado,false);
 }finally{await db.fin();}
});

test('el aviso de facturas sale el lunes, una vez, con los recibos de más de un mes y sin los ya pedidos',async t=>{
 if(!await disponible())return t.skip(motivoSalto());
 const {db,pool,api,mov,call}=await montar();
 try{
  await mov(1,'2026-11-12','BON PA 2003 S.L.',-155440);const pedida=await mov(1,'2026-11-13','TALLATEMPS',-2000);
  await mov(1,'2026-11-29','CARNS VILA SL',-3000);await mov(1,'2026-10-12','VIEJA SL',-4000);
  await call('POST','/tareas/guardar',{acciones:[{id:pedida,tipo:'pedida',proveedor:'Tallatemps'}]});
  const enviados=[];const tick=crearRecordatorioFacturas({pool,listo:()=>true,facturasSinLlegar:api.facturasSinLlegar,enviar:async(n,x)=>enviados.push(x)});
  await tick(new Date('2026-12-22T10:00:00Z'));assert.equal(enviados.length,0,'martes');
  await tick(new Date('2026-12-28T08:00:00Z'));assert.equal(enviados.length,0,'lunes, pero son las nueve');
  await tick(new Date('2026-12-28T10:00:00Z'));await tick(new Date('2026-12-28T11:00:00Z'));
  assert.equal(enviados.length,1);
  assert.match(enviados[0],/• BON PA 2003 S\.L\., recibo del 12-11, 1\.554,40 €/);
  assert.doesNotMatch(enviados[0],/TALLATEMPS|CARNS VILA|VIEJA/i);
 }finally{await db.fin();}
});

test('tareas: un recibo con abono se enlaza entero y se deshace; se recuerda lo contestado',async t=>{
 if(!await disponible())return t.skip(motivoSalto());
 const {db,mov,call,fila}=await montar();
 try{
  await db.raw(`INSERT INTO facturas(empresa,proveedor,nif,numero_factura,total,fecha,vencimiento,tipo) VALUES
   ('Empresa A','Transgourmet Ibérica, S.A.U.','A17022443','T1',478.77,'2026-11-12','2026-11-19','factura'),
   ('Empresa A','Transgourmet Ibérica, S.A.U.','A17022443','T2',-13.40,'2026-11-13','2026-11-20','factura'),
   ('Empresa A','Transgourmet Ibérica, S.A.U.','A17022443','T3',26.14,'2026-11-13','2026-11-23','factura')`);
  const a=await mov(1,'2026-11-20','TRANSGOURMET IBER',-46537),b=await mov(1,'2026-11-24','TRANSGOURMET IBER',-51281),
   c=await mov(2,'2026-11-05','Ingreso en efectivo',100000),d=await mov(2,'2026-11-09','Ingreso en efectivo',50000);
  let r=await call('GET','/tareas',{}, {mes:'2026-11'});const de=id=>r.data.find(m=>Number(m.id)===id);
  assert.deepEqual(de(a).accion,{tipo:'factura',facturas:[2,3]});assert.equal(de(a).propuesta.conAbonos,true);
  assert.equal(de(b).tarea,'fac');assert.deepEqual(de(b).falta,{facturas:1,tenemos:2614,falta:48667});
  const g=await call('POST','/tareas/guardar',{acciones:[{id:a,...de(a).accion}]});assert.equal(g.guardados,1);
  assert.deepEqual((await db.raw('SELECT pagado FROM facturas ORDER BY id')).rows.map(f=>f.pagado),[0,1,1,0]);
  assert.equal((await call('POST','/tareas/deshacer',{lote:g.lote})).code,200);
  assert.deepEqual((await db.raw('SELECT pagado FROM facturas ORDER BY id')).rows.map(f=>f.pagado),[0,0,0,0]);

  const resp={tipo:'clasificar',categoria:'Ingreso de efectivo',local:'La Tapeta - Girona',recordar:true};
  assert.equal(de(d).tarea,'que');
  const h=await call('POST','/tareas/guardar',{acciones:[{id:c,...resp}]});
  r=await call('GET','/tareas',{}, {mes:'2026-11'});
  assert.equal(de(d).tarea,'ok');assert.equal(de(d).accion.local,'La Tapeta - Girona');assert.equal((await fila(d)).revisado,false,'se propone, no se aplica sola');
  assert.equal((await call('POST','/tareas/deshacer',{lote:h.lote})).code,200);
  r=await call('GET','/tareas',{}, {mes:'2026-11'});assert.equal(de(d).tarea,'que','deshacer también olvida');
 }finally{await db.fin();}
});
test('tareas: el traspaso entre titulares se propone en las dos cuentas y queda escrito con cuál',async t=>{
 if(!await disponible())return t.skip(motivoSalto());
 const {db,mov,call,fila}=await montar();
 try{
  await db.raw("UPDATE banco_cuentas SET empresa='Del Amor Uriel SLU' WHERE id=1");await db.raw("UPDATE banco_cuentas SET empresa='Uriel Del Amor Ayllón' WHERE id=2");
  const a=await mov(1,'2026-11-20','A COMPTE FACTURES',-100000),b=await mov(2,'2026-11-20','ABONO TRANSFERENCIA DE DEL AMOR URIEL SLU',100000);
  const r=await call('GET','/tareas',{}, {mes:'2026-11'});
  assert.deepEqual(r.data.map(m=>m.tarea),['ok','ok']);
  const g=await call('POST','/tareas/guardar',{acciones:r.data.map(m=>({id:m.id,...m.accion}))});assert.equal(g.guardados,2,JSON.stringify(g.fallos));
  assert.equal((await fila(a)).categoria,'Transferencia entre cuentas');assert.match((await fila(a)).clasificacion_nota,/Traspaso con BBVA 2222 del 20-11/);
  assert.match((await fila(b)).clasificacion_nota,/Sabadell 1111/);
  assert.equal((await call('POST','/tareas/deshacer',{lote:g.lote})).code,200);assert.equal((await fila(a)).revisado,false);
 }finally{await db.fin();}
});

test('extracto: si se confirma que es el mes entero, los días sin movimientos no se vuelven a pedir',async t=>{
 if(!await disponible())return t.skip(motivoSalto());
 const {db,call}=await montar();
 try{
  const texto='Fecha;Concepto;Importe\n03/11/2026;Uno;10,00\n28/11/2026;Dos;20,00',sube=()=>call('POST','/previsualizar',{auto:true,formato:'csv',archivo:'b.csv',texto,cuenta_id:2});
  // Primero sin decir que es el mes entero; al volver a subirlo y decirlo, el hueco se cierra.
  const u=await sube();assert.equal((await call('POST','/confirmar',{id:u.id})).nuevos,2);
  assert.deepEqual((await call('GET','/tareas',{}, {mes:'2026-11'})).faltan[0].huecos,[{desde:'2026-11-01',hasta:'2026-11-02'},{desde:'2026-11-29',hasta:'2026-11-30'}]);
  const v=await sube();assert.equal(v.nuevos,0);assert.equal(v.desde,'2026-11-03');assert.equal(v.hasta,'2026-11-28');
  for(const periodo of [{desde:'2026-11-04',hasta:'2026-11-30'},{desde:'2026-10-01',hasta:'2026-11-30'},{desde:'2026-11-01',hasta:'2099-11-30'}])
   assert.equal((await call('POST','/confirmar',{id:v.id,periodo})).code,400);
  assert.equal((await call('POST','/confirmar',{id:v.id,periodo:{desde:'2026-11-01',hasta:'2026-11-30'}})).nuevos,0);
  assert.equal((await sube()).bloqueado,true);
  assert.deepEqual((await call('GET','/tareas',{}, {mes:'2026-11'})).faltan,[]);
 }finally{await db.fin();}
});

test('tareas: un ingreso de efectivo de dos locales se reparte en el resumen y se deshace',async t=>{
 if(!await disponible())return t.skip(motivoSalto());
 const {db,mov,call,fila}=await montar();
 try{
  const a=await mov(1,'2026-11-06','IMPOSICION EFECTIVO',50000),B='La Tapeta - Blanes',L='La Tapeta - Lloret';
  const g=await call('POST','/tareas/guardar',{acciones:[{id:a,tipo:'clasificar',categoria:'Ingreso de efectivo',recordar:true,locales:[{local:B,importe:30000},{local:L,importe:20000}]}]});
  assert.equal(g.guardados,1);
  assert.deepEqual((await call('GET','/movimientos',{}, {cuenta:1,mes:'2026-11'})).resumenCategorias.map(r=>[r.local,Number(r.importe)]),[[B,30000],[L,20000]]);
  assert.equal((await db.raw('SELECT count(*)::int AS n FROM banco_respuestas')).rows[0].n,0,'un reparto no se recuerda');
  assert.equal((await call('POST','/tareas/deshacer',{lote:g.lote})).code,200);assert.equal((await fila(a)).revisado,false);
  const s=await call('POST','/tareas/guardar',{acciones:[{id:a,tipo:'clasificar',categoria:'Ingreso de efectivo',locales:[{local:B},{local:L}]}]});
  assert.equal(s.guardados,1);assert.match((await fila(a)).clasificacion_nota,/sin desglosar: La Tapeta - Blanes, La Tapeta - Lloret/);assert.equal((await fila(a)).revisado,true);
 }finally{await db.fin();}
});
