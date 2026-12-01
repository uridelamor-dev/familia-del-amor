import {test} from 'node:test';
import assert from 'node:assert/strict';
import {conEsquema,disponible,motivoSalto} from '../helpers/pgtmp.js';
import {PAGOS_FASE1_SCHEMA} from '../../src/modules/facturas/pagos-fase1.js';
import {BANCOS_SCHEMA,BANCOS_RECIBOS_SCHEMA,registrarBancos,crearRecordatorioBancos} from '../../src/modules/bancos/servicio.js';
import {alertasCoberturaBancaria} from '../../src/modules/bancos/cobertura.js';
test('bancos SQL: importación idempotente, conciliación confirmada, reversión y recordatorio persistente',async t=>{
 if(!await disponible())return t.skip(motivoSalto());const db=await conEsquema();
 try{
 await db.raw(BANCOS_SCHEMA);
 await db.raw(BANCOS_RECIBOS_SCHEMA);
 await db.raw("CREATE TABLE facturas_recepciones (id int,resultado jsonb,hash text)");
 await db.raw("CREATE TABLE facturas_recurrentes (proveedor text,nif text,dia int,cuenta text,centimos bigint,empresa text,desde text,hasta text)");
 await db.raw('CREATE TABLE facturas_locales(local TEXT,empresa TEXT)');
 await db.raw("INSERT INTO facturas_locales VALUES('Girona','Empresa A'),('Lloret','Empresa B')");
 await db.raw('CREATE TABLE facturas(id SERIAL PRIMARY KEY,empresa TEXT,proveedor TEXT,nif TEXT,numero_factura TEXT,total NUMERIC,fecha TEXT,tipo TEXT,dup_estado TEXT,dup_de INTEGER,pagado INTEGER DEFAULT 0,fecha_pago TEXT,pago_origen TEXT,pago_automatico INTEGER DEFAULT 0)');
 await db.raw(PAGOS_FASE1_SCHEMA);
 await db.raw("INSERT INTO facturas(empresa,proveedor,numero_factura,total,fecha) VALUES('Empresa A','Proveedor','FAC1001',15,'2026-10-01'),('Empresa B','Proveedor','FAC1002',15,'2026-10-01')");
 const pool={query:db.raw,connect:async()=>({query:db.raw,release(){}})},rutas={};let roles;
 registrarBancos({get:(p,a,h)=>rutas['GET '+p]=h,post:(p,a,h)=>rutas['POST '+p]=h},{pool,auth:r=>(roles=r,()=>{})});
 assert.deepEqual(roles,['direccion','contabilidad']);
 async function call(method,path,body={},query={},params={}){let out,code=200;await rutas[method+' /api/bancos'+path]({body,query,params,user:{username:'Silvia'}},{status(n){code=n;return this;},json(v){out=v;}});return {code,...out};}
 const a=await call('POST','/cuentas',{nombre:'Principal',empresa:'Empresa A',banco:'Sabadell',ultimos4:'1234'});assert.equal(a.code,200);
 assert.equal((await call('POST','/cuentas',{nombre:'Falsa',empresa:'Desconocida',banco:'Sabadell',ultimos4:'1234'})).code,400);
 for(const banco of ['CaixaBank','BBVA','Santander','Otro banco']){assert.equal((await call('POST','/cuentas',{nombre:banco,empresa:'Empresa B',banco,ultimos4:'1234'})).code,200);}
 await db.raw("ALTER TABLE facturas ADD COLUMN file_hash TEXT, ADD COLUMN vencimiento TEXT");
 await db.raw("UPDATE facturas SET dup_estado='distinta',dup_de=2 WHERE id=1");
 const texto='Fecha;Concepto;Importe;Saldo\n02/10/2026;Pago FAC1001;-15,00;200,00\n03/10/2026;Ingreso;50,00;250,00',mapa={separador:';',fecha:0,concepto:1,importe:2,saldo:3,decimal:',',formatoFecha:'dmy'};
 const body={texto,mapa,cuenta_id:a.id,desde:'2026-10-01',hasta:'2026-10-31',archivo:'extracto.csv'};
 assert.equal((await call('POST','/previsualizar',{...body,desde:null})).code,400);
 const p=await call('POST','/previsualizar',body);assert.equal(p.nuevos,2);
 assert.equal(p.primeraFecha,'2026-10-02');
 assert.equal(p.ultimaFecha,'2026-10-03');
 assert.ok(p.muestra.every(m=>!m.yaImportado));
 assert.equal(Number((await db.raw('SELECT count(*) AS n FROM banco_movimientos')).rows[0].n),0);
 assert.equal((await call('POST','/confirmar',{id:p.id,completo:true})).nuevos,2);
 assert.equal((await call('POST','/confirmar',{id:p.id})).nuevos,2);
 const p2=await call('POST','/previsualizar',{...body,archivo:'otro-nombre.csv'});assert.equal(p2.duplicados,2);assert.ok(p2.muestra.every(m=>m.yaImportado));
 assert.deepEqual(p2.solapados,[{desde:'2026-10-01',hasta:'2026-10-31'}]);
 assert.equal((await call('POST','/confirmar',{id:p2.id})).nuevos,0);
 const lista=await call('GET','/movimientos',{}, {cuenta:a.id,mes:'2026-10'});assert.equal(lista.data.length,2);
 const m=lista.data.find(m=>Number(m.importe)<0);
 assert.equal(m.coincidencia_exacta,true);
 assert.equal(lista.data.find(m=>Number(m.importe)>0).coincidencia_exacta,false);
 const propuestas=await call('GET','/propuestas/:id',{}, {},{id:m.id});assert.equal(propuestas.data.length,1);
 assert.equal((await db.raw('SELECT pagado FROM facturas WHERE id=1')).rows[0].pagado,0);
 assert.equal((await call('POST','/conciliar',{movimiento_id:m.id,factura_id:2})).code,400);
 assert.equal((await call('POST','/conciliar',{movimiento_id:m.id,factura_id:1})).code,200);
 assert.equal((await db.raw('SELECT pagado FROM facturas WHERE id=1')).rows[0].pagado,1);
 const registrado=(await db.raw('SELECT pago_medio,pago_justificante,pago_registrado_por FROM facturas WHERE id=1')).rows[0];
 assert.equal(registrado.pago_medio,'banco');assert.equal(registrado.pago_justificante,'Movimiento bancario #'+m.id);assert.equal(registrado.pago_registrado_por,'Silvia');
 assert.equal((await call('POST','/conciliar',{movimiento_id:m.id,factura_id:1})).code,409);
 assert.equal((await call('POST','/desconciliar',{id:m.id})).code,200);
 assert.equal((await db.raw('SELECT pagado FROM facturas WHERE id=1')).rows[0].pagado,0);
 assert.equal((await call('POST','/clasificar',{id:m.id,categoria:'Transferencia entre cuentas'})).code,200);
 assert.equal((await call('POST','/conciliar',{movimiento_id:m.id,factura_id:1})).code,200);
 assert.equal((await call('POST','/anular-importacion',{id:p.id})).code,409);
 await db.raw("UPDATE facturas SET pago_origen='manual',fecha_pago='2026-10-05' WHERE id=1");
 assert.match((await call('POST','/desconciliar',{id:m.id})).advertencia,/conservado/);
 assert.equal((await db.raw('SELECT fecha_pago FROM facturas WHERE id=1')).rows[0].fecha_pago,'2026-10-05');
 assert.equal((await call('POST','/anular-importacion',{id:p.id})).code,200);
 assert.equal((await call('GET','/movimientos',{}, {cuenta:a.id,mes:'2026-10'})).data.length,0);
 assert.equal((await call('POST','/confirmar',{id:p.id})).code,409);
 const p3=await call('POST','/previsualizar',body);assert.equal(p3.nuevos,2);
 assert.equal((await call('POST','/confirmar',{id:p3.id})).nuevos,2);
 await db.raw("INSERT INTO facturas(empresa,proveedor,numero_factura,total,fecha,tipo,vencimiento) VALUES ('Empresa A','Transgourmet Iberica','Grupo 5',5,'2026-10-31','factura','2026-11-15'),('Empresa A','Transgourmet Iberica','Grupo 10',10,'2026-10-31','factura','2026-11-15')");
 const g=await call('POST','/previsualizar',{...body,desde:'2026-11-01',hasta:'2026-11-15',texto:'Fecha;Concepto;Importe\n15/11/2026;RECIBO TRANSGOURMET IBERICA;-15,00'});
 assert.ok(g.id);
 assert.equal((await call('POST','/confirmar',{id:g.id})).nuevos,1);
 const alertas=await alertasCoberturaBancaria(db.all,'2026-11','2026-11-30',['Empresa A']);
 assert.deepEqual(alertas,[{cuentaId:a.id,cuenta:'Principal',ultimos4:'1234',desde:'2026-11-16',hasta:'2026-11-30'}]);
 const mg=(await call('GET','/movimientos',{}, {cuenta:a.id,mes:'2026-11'})).data[0];
 const candidatos=await call('GET','/propuestas/:id',{}, {},{id:mg.id});
 assert.deepEqual(candidatos.grupos[0].ids.sort(),[3,4]);
 assert.equal((await call('POST','/conciliar',{movimiento_id:mg.id,factura_ids:[3,4]})).code,200);
 const resumen=(await call('GET','/movimientos',{}, {cuenta:a.id,mes:'2026-11'})).data;
 assert.equal(resumen.length,1);assert.deepEqual(resumen[0].facturas_ids,[3,4]);
 assert.equal((await call('POST','/desconciliar',{id:mg.id})).code,200);
 assert.equal((await call('POST','/anular-importacion',{id:g.id})).code,200);
 assert.equal((await db.get('SELECT count(*)::int AS n FROM facturas WHERE id IN(3,4) AND pagado=0')).n,2);
 await db.raw(`ALTER TABLE facturas ADD COLUMN local text;
  INSERT INTO facturas(id,empresa,proveedor,numero_factura,total,fecha,tipo,local) VALUES
  (50,'Empresa A','Jamón test','JAM12345',23,'2026-10-25','factura','Girona'),
  (51,'Empresa B','Jamón test','JAM12345',23,'2026-10-25','factura','Lloret'),
  (52,'Empresa A','Consigel test','CON12345',31,'2026-10-26','factura','Girona'),
  (53,'Empresa A','Otro test','OTR12345',31,'2026-10-26','factura','Girona'),
  (54,'Empresa A','Lindamer test','LIN12345',18,'2026-10-28','factura','Girona'),
  (55,'Empresa A','Lindamer test','LIN12346',19,'2026-10-28','factura','Girona');`);
 const grande=await call('POST','/previsualizar',{...body,mapa:{...mapa,saldo:-1},desde:'2027-01-01',hasta:'2027-01-07',
  texto:'Fecha;Concepto;Importe\n01/01/2027;RECIBO JAM12345;-23,00\n02/01/2027;RECIBO CON12345;-31,00\n03/01/2027;RECIBO LINDAMER;-37,00'});
 assert.equal((await call('POST','/confirmar',{id:grande.id})).nuevos,3);
 const mesBanco=await call('GET','/movimientos',{}, {cuenta:a.id,mes:'2027-01'});
 const [jamon,consigel,lindamer]=[2300,3100,3700].map(importe=>mesBanco.data.find(m=>Number(m.importe)===-importe));
 assert.equal(jamon.propuesta_clara.id,50);
 assert.equal(consigel.coincidencias,2);
 assert.equal(consigel.propuesta_clara,null);
 assert.equal(lindamer.coincidencias,0);
 const busqueda=await call('GET','/buscar-facturas/:id',{}, {q:'jamon',importe:2300,desde:'2026-10-01',hasta:'2026-10-31'}, {id:jamon.id});
 assert.deepEqual(busqueda.data.map(f=>f.id),[50]);
 const claro={movimiento_id:jamon.id,factura_id:50};
 assert.equal((await call('POST','/conciliar-claras',{pares:[claro,{movimiento_id:consigel.id,factura_id:52}]})).code,409);
 assert.equal((await db.get('SELECT pagado FROM facturas WHERE id=50')).pagado,0);
 const repetido=await call('POST','/previsualizar',{...body,mapa:{...mapa,saldo:-1},desde:'2027-01-01',hasta:'2027-01-07',
  texto:'Fecha;Concepto;Importe\n04/01/2027;CARGO JAM12345;-23,00'});
 assert.equal((await call('POST','/confirmar',{id:repetido.id})).nuevos,1);
 assert.equal((await call('POST','/conciliar-claras',{pares:[claro]})).code,409);
 assert.equal((await call('POST','/anular-importacion',{id:repetido.id})).code,200);
 await db.raw("UPDATE facturas SET vencimiento='2027-01-15' WHERE id=50");
 assert.equal((await call('POST','/conciliar-claras',{pares:[claro]})).conciliados,1);
 assert.equal((await db.get('SELECT fecha_pago FROM facturas WHERE id=50')).fecha_pago,'2027-01-01');
 assert.equal((await db.get('SELECT vencimiento FROM facturas WHERE id=50')).vencimiento,'2027-01-15');
 assert.equal((await call('POST','/conciliar',{movimiento_id:lindamer.id,factura_ids:[54,55],manual:true})).code,200);
 assert.equal((await db.get('SELECT count(*)::int AS n FROM facturas WHERE id IN (54,55) AND pagado=1')).n,2);
 await db.raw("UPDATE banco_config SET primer_mes='2026-11'");const enviados=[];
 const recordar=crearRecordatorioBancos({pool,listo:()=>true,enviar:async(...args)=>enviados.push(args)});
 await recordar(new Date('2026-10-20T12:00:00Z'));assert.equal(enviados.length,0);
 await recordar(new Date('2026-11-01T08:00:00Z'));assert.equal(enviados.length,0);
 await recordar(new Date('2026-11-01T09:00:00Z'));await recordar(new Date('2026-11-01T10:00:00Z'));assert.equal(enviados.length,1);assert.match(enviados[0][1],/octubre/);
 assert.match(enviados[0][1],/fechas desde y hasta/);
 const intervalo={...body,desde:'2026-11-30',hasta:'2026-12-01',texto:'Fecha;Concepto;Importe\n30/11/2026;Entrada de noviembre;10,00\n01/12/2026;Entrada de diciembre;20,00'};
 const fuera=await call('POST','/previsualizar',{...intervalo,hasta:'2026-11-30'});
 assert.match(fuera.errores[0].error,/no pertenece al periodo/);
 const alCambioDeMes=await call('POST','/previsualizar',intervalo);
 assert.equal(alCambioDeMes.nuevos,2);
 assert.equal((await call('POST','/confirmar',{id:alCambioDeMes.id})).nuevos,2);
 for(const mes of ['2026-11','2026-12']){
  const vista=await call('GET','/movimientos',{},{cuenta:a.id,mes});
  assert.equal(vista.data.length,1);
  assert.equal(vista.importaciones[0].desde,intervalo.desde);
  assert.equal(vista.importaciones[0].hasta,intervalo.hasta);
 }
 const fallo=crearRecordatorioBancos({pool,listo:()=>true,enviar:async()=>{throw Error('simulado');}});
 await assert.rejects(()=>fallo(new Date('2026-12-01T09:00:00Z')));await fallo(new Date('2026-12-01T10:00:00Z'));
 assert.equal((await db.raw("SELECT estado FROM banco_recordatorios WHERE mes='2026-12'")).rows[0].estado,'revisar');
 }finally{await db.fin();}
});

test('bancos exige contabilidad global también en peticiones directas',()=>{
 let permiso;registrarBancos({get:(p,a)=>{permiso=a;},post:()=>{}},{pool:{},auth:()=>((req,res,next)=>next())});
 let status,permitido=false;const res={status(n){status=n;return this;},json(){}};
 permiso({user:{rol:'contabilidad',locales:['Girona']}},res,()=>{permitido=true;});
 assert.equal(status,403);assert.equal(permitido,false);
 permiso({user:{rol:'contabilidad'}},res,()=>{permitido=true;});assert.equal(permitido,true);
});
