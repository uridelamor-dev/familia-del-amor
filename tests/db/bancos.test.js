import { LOCALES } from '../../src/modules/facturas/local-canonico.js';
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
 await db.raw("CREATE TABLE facturas_repercusiones (compra_id int,reparto jsonb)");
 await db.raw("CREATE TABLE facturas_recurrentes (proveedor text,nif text,dia int,cuenta text,centimos bigint,empresa text,local text,desde text,hasta text)");
 await db.raw('CREATE TABLE facturas_locales(local TEXT,empresa TEXT)');
 await db.raw("INSERT INTO facturas_locales VALUES('Girona','Empresa A'),('Lloret','Empresa B')");
 await db.raw('CREATE TABLE facturas(id SERIAL PRIMARY KEY,empresa TEXT,proveedor TEXT,nif TEXT,numero_factura TEXT,total NUMERIC,fecha TEXT,tipo TEXT,dup_estado TEXT,dup_de INTEGER,pagado INTEGER DEFAULT 0,fecha_pago TEXT,pago_origen TEXT,pago_automatico INTEGER DEFAULT 0,factura_mensual_id INTEGER)');
 await db.raw(PAGOS_FASE1_SCHEMA);
 await db.raw("INSERT INTO facturas(empresa,proveedor,numero_factura,total,fecha) VALUES('Empresa A','Proveedor','FAC1001',15,'2026-10-01'),('Empresa B','Proveedor','FAC1002',15,'2026-10-01')");
 const pool={query:db.raw,connect:async()=>({query:db.raw,release(){}})},rutas={};let roles;
 registrarBancos({get:(p,a,h)=>rutas['GET '+p]=h,post:(p,a,h)=>rutas['POST '+p]=h},{pool,auth:r=>(roles=r,()=>{})});
 assert.deepEqual(roles,['direccion','contabilidad']);
 async function call(method,path,body={},query={},params={}){let out,code=200;await rutas[method+' /api/bancos'+path]({body,query,params,user:{username:'Silvia',rol:'direccion'}},{status(n){code=n;return this;},json(v){out=v;}});return {code,...out};}
 const a=await call('POST','/cuentas',{nombre:'Principal',empresa:'Empresa A',banco:'Sabadell',ultimos4:'1234'});assert.equal(a.code,200);
 assert.equal((await call('POST','/cuentas',{nombre:'Falsa',empresa:'Desconocida',banco:'Sabadell',ultimos4:'1234'})).code,400);
 for(const banco of ['CaixaBank','BBVA','Santander','Otro banco']){assert.equal((await call('POST','/cuentas',{nombre:banco,empresa:'Empresa B',banco,ultimos4:'1234'})).code,200);}
 await db.raw("ALTER TABLE facturas ADD COLUMN file_hash TEXT, ADD COLUMN vencimiento TEXT");
 await db.raw("UPDATE facturas SET dup_estado='distinta',dup_de=2 WHERE id=1");
 const texto='Fecha;Concepto;Importe;Saldo\n02/10/2026;Pago FAC1001;-15,00;200,00\n03/10/2026;Ingreso;50,00;250,00',mapa={separador:';',fecha:0,concepto:1,importe:2,saldo:3,decimal:',',formatoFecha:'dmy'};
 const body={texto,mapa,cuenta_id:a.id,desde:'2026-10-01',hasta:'2026-10-31',archivo:'extracto.csv'};
 assert.equal((await call('POST','/previsualizar',{...body,desde:null})).code,400);
 const p=await call('POST','/previsualizar',body);assert.equal(p.nuevos,2);
 const pAntesDeConfirmar=await call('POST','/previsualizar',body);
 assert.equal(p.primeraFecha,'2026-10-02');
 assert.equal(p.ultimaFecha,'2026-10-03');
 assert.ok(p.muestra.every(m=>!m.yaImportado));
 assert.equal(Number((await db.raw('SELECT count(*) AS n FROM banco_movimientos')).rows[0].n),0);
 assert.equal((await call('POST','/confirmar',{id:p.id,completo:true})).nuevos,2);
 assert.equal((await call('POST','/confirmar',{id:p.id})).nuevos,2);
 const p2=await call('POST','/previsualizar',{...body,archivo:'otro-nombre.csv'});
 assert.equal(p2.bloqueado,true);assert.equal(p2.id,undefined);
 assert.deepEqual(p2.solapados,[{desde:'2026-10-01',hasta:'2026-10-31'}]);
 assert.equal((await call('POST','/confirmar',{id:pAntesDeConfirmar.id})).code,409);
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
 assert.equal((await call('POST','/conciliar',{movimiento_id:m.id,factura_id:1})).code,409);
 assert.equal((await call('POST','/clasificar',{id:m.id,categoria:'Por revisar'})).code,200);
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
 const segundaMitad=await call('POST','/previsualizar',{...body,desde:'2026-11-15',hasta:'2026-11-30',
  texto:'Fecha;Concepto;Importe\n15/11/2026;RECIBO TRANSGOURMET IBERICA;-15,00\n15/11/2026;Otro cargo;-8,00\n30/11/2026;Ingreso;10,00'});
 assert.deepEqual(segundaMitad.muestra.map(m=>m.yaImportado),[true,false,false]);
 const parcial=await call('POST','/confirmar',{id:segundaMitad.id});
 assert.equal(parcial.nuevos,2);assert.equal(parcial.duplicados,1);
 const unido=await call('POST','/previsualizar',{...body,desde:'2026-11-01',hasta:'2026-11-30',
  texto:'Fecha;Concepto;Importe\n16/11/2026;Otro cargo;-9,00'});
 assert.equal(unido.bloqueado,true);
 assert.equal((await call('POST','/anular-importacion',{id:segundaMitad.id})).code,200);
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
 const repetido=await call('POST','/previsualizar',{...body,mapa:{...mapa,saldo:-1},desde:'2027-01-01',hasta:'2027-01-08',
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
 const bancoCargos=(await call('POST','/previsualizar',{...body,mapa:{...mapa,saldo:-1},
  desde:'2027-01-01',hasta:'2027-01-10',
  texto:'Fecha;Concepto;Importe\n05/01/2027;COMISIONES DE SERVICIO INFORMACION SABADELL NEGOCIOS;-48,40\n06/01/2027;TRASPASO A OTRA CUENTA;-600,00\n07/01/2027;CONSIGEL CON12345;-31,00'}));
 await db.raw(`INSERT INTO facturas(id,empresa,proveedor,numero_factura,total,fecha,tipo,pagado) VALUES
  (57,'Empresa A','IDAX','A5379',48.4,'2026-03-28','factura',1),(58,'Empresa A','Proveedor','PR1123',48.4,'2026-12-01','factura',0)`);
 assert.equal((await call('POST','/confirmar',{id:bancoCargos.id})).nuevos,3);
 const enero=(await call('GET','/movimientos',{}, {cuenta:a.id,mes:'2027-01'})).data;
 const [comision,entreCuentas,descartar]=[4840,60000,3100].map(importe=>enero.find(m=>Number(m.importe)===-importe&&m.fecha>='2027-01-05'));
 const propuestaComision=await call('GET','/propuestas/:id',{}, {},{id:comision.id});
 assert.deepEqual(propuestaComision.data,[]);
 assert.equal(propuestaComision.sugerencia.categoria,'Comisiones y gastos bancarios');
 assert.equal((await call('POST','/clasificar',{id:comision.id,categoria:propuestaComision.sugerencia.categoria,regla:'COMISIONES DE SERVICIO'})).code,200);
 assert.equal((await call('GET','/reglas')).data.length,1);
 const descarte=await call('POST','/descartar-propuesta',{id:descartar.id,factura_id:52,motivo:'Vence después del cargo'});
 assert.equal(descarte.code,200);
 assert.equal((await db.get('SELECT motivo FROM banco_propuestas_descartadas WHERE factura_id=52')).motivo,'Vence después del cargo');
 const filtros=await call('GET','/propuestas/:id',{},{},{id:descartar.id});
 assert.deepEqual(filtros.data.map(f=>f.id),[53]);
 assert.equal((await call('POST','/deshacer-descarte',{token:descarte.token})).code,200);
 assert.equal((await db.get('SELECT count(*)::int AS n FROM banco_propuestas_descartadas WHERE factura_id=52')).n,0);
 assert.equal((await call('POST','/descartar-propuesta',{id:descartar.id,ninguna:true})).code,200);
 assert.equal((await call('GET','/propuestas/:id',{},{},{id:descartar.id})).buscar,false);
 const otra=await db.get("SELECT id FROM banco_cuentas WHERE empresa='Empresa B' AND banco='CaixaBank'");
 const opos=await call('POST','/previsualizar',{...body,mapa:{...mapa,saldo:-1},cuenta_id:otra.id,
  desde:'2027-01-01',hasta:'2027-01-10',texto:'Fecha;Concepto;Importe\n08/01/2027;TRASPASO DESDE OTRA CUENTA;600,00'});
 assert.equal((await call('POST','/confirmar',{id:opos.id})).nuevos,1);
 const distinto=(await call('GET','/movimientos',{}, {cuenta:a.id,mes:'2027-01'})).data.find(m=>m.id===entreCuentas.id);
 assert.equal(distinto.pareja,null);
 assert.equal(distinto.entre_empresas.pareja.empresa,'Empresa B');
 assert.equal((await call('POST','/traspasos',{id:entreCuentas.id,opuesto:distinto.entre_empresas.pareja.id})).code,409);
 await db.raw("UPDATE banco_cuentas SET empresa='Empresa A' WHERE id=$1",[otra.id]);
 const opuestos=await call('GET','/traspasos/:id',{},{},{id:entreCuentas.id});
 assert.equal(opuestos.data.length,1);
 const pareja=(await call('GET','/movimientos',{}, {cuenta:a.id,mes:'2027-01'})).data.find(m=>m.id===entreCuentas.id).pareja;
 assert.equal(pareja.id,opuestos.data[0].id);
 assert.equal(Number(pareja.importe),60000);
 const alternativa=await db.get("SELECT id FROM banco_cuentas WHERE empresa='Empresa B' AND banco='BBVA'");
 const repetidoTraspaso=await call('POST','/previsualizar',{...body,mapa:{...mapa,saldo:-1},cuenta_id:alternativa.id,
  desde:'2027-01-01',hasta:'2027-01-10',texto:'Fecha;Concepto;Importe\n08/01/2027;OTRO TRASPASO;600,00'});
 assert.equal((await call('POST','/confirmar',{id:repetidoTraspaso.id})).nuevos,1);
 const ambiguo=(await call('GET','/movimientos',{}, {cuenta:a.id,mes:'2027-01'})).data.find(m=>m.id===entreCuentas.id);
 assert.equal(ambiguo.pareja,null);
 assert.equal(ambiguo.transferencia_pendiente,true);
 assert.equal((await call('POST','/traspasos',{id:entreCuentas.id,opuesto:pareja.id})).code,409);
 assert.equal((await call('POST','/anular-importacion',{id:repetidoTraspaso.id})).code,200);
 assert.equal((await call('POST','/traspasos',{parejas:[{id:entreCuentas.id,opuesto:opuestos.data[0].id}]})).code,200);
 const estadoMes=(await call('GET','/estado',{}, {mes:'2027-01'})).data.find(c=>c.cuenta_id===a.id&&c.mes==='2027-01');
 assert.ok(estadoMes.total>=estadoMes.resueltos&&estadoMes.resueltos>0);
 const categ=await call('GET','/movimientos',{}, {cuenta:a.id,mes:'2027-01'});
 assert.ok(!categ.resumenCategorias.some(x=>x.categoria==='Traspaso interno'));
 assert.ok(categ.resumenCategorias.some(x=>x.categoria==='Comisiones y gastos bancarios'));
 assert.equal((await call('POST','/traspasos',{id:entreCuentas.id,opuesto:opuestos.data[0].id,desvincular:true})).code,200);
 await db.raw("ALTER TABLE facturas ADD COLUMN periodo_facturado TEXT");
 await db.raw(`INSERT INTO facturas(id,empresa,proveedor,nif,numero_factura,total,fecha,vencimiento,tipo) VALUES
  (75,'Empresa A','Transgourmet Ibérica','A17371758','T-00075',21,'2027-01-29','2027-02-05','factura'),
  (76,'Empresa A','Transgourmet Ibérica','ESA17371758','T-00076',27,'2027-01-29','2027-02-05','factura'),
  (77,'Empresa A','Fruites i Verdures Santiago','A11222788','F-00077',30,'2027-02-10',null,'factura')`);
 const febrero=await call('POST','/previsualizar',{...body,mapa:{...mapa,saldo:-1},
  desde:'2027-02-01',hasta:'2027-02-28',
  texto:'Fecha;Concepto;Importe\n08/02/2027;TRANSGOURMET IBER;-48,00\n11/02/2027;FRUITES I VERDUR.;-12,00\n12/02/2027;FRUITES VERDURES;-18,00\n14/02/2027;ON 367000111 1302;150,00\n14/02/2027;C. 367000111 1302;-1,20'});
 assert.equal((await call('POST','/confirmar',{id:febrero.id})).nuevos,5);
 const movimientosFeb=(await call('GET','/movimientos',{}, {cuenta:a.id,mes:'2027-02'})).data;
 const lote=await call('GET','/propuestas-lote',{}, {cuenta:a.id,mes:'2027-02'});
 assert.equal(lote.code,200);
 assert.equal(lote.data.length,1);
 assert.deepEqual(lote.data[0].ids,[75,76]);
 assert.match(lote.data[0].motivo,/1 día hábil antes/);
 await db.raw("UPDATE banco_movimientos SET clasificacion_nota='Falta documentación' WHERE id=$1",[lote.data[0].movimiento_id]);
 assert.equal((await call('GET','/propuestas-lote',{}, {cuenta:a.id,mes:'2027-02'})).data.length,0);
 await db.raw("UPDATE banco_movimientos SET clasificacion_nota=NULL WHERE id=$1",[lote.data[0].movimiento_id]);
 const confirmar={cuenta:a.id,mes:'2027-02',seleccion:lote.data};
 assert.equal((await call('POST','/propuestas-lote',confirmar)).conciliados,1);
 assert.equal((await db.get('SELECT COUNT(*)::int AS n FROM facturas WHERE id IN (75,76) AND pagado=1')).n,2);
 assert.equal((await call('POST','/desconciliar',{id:lote.data[0].movimiento_id})).code,200);
 assert.equal((await call('POST','/descartar-propuesta',{id:lote.data[0].movimiento_id,factura_ids:[75,76]})).code,200);
 assert.equal((await call('GET','/propuestas-lote',{}, {cuenta:a.id,mes:'2027-02'})).data.length,0);
 assert.equal((await call('POST','/propuestas-lote',confirmar)).code,409);
 const comercios=(await call('GET','/comercios-tpv')).data;
 assert.deepEqual(comercios,[
  {comercio:'0354726853',local:'La Tapeta - Blanes'},
  {comercio:'367473113',local:'La Tapeta - Lloret'},
  {comercio:'367798139',local:'La Tapeta - Girona'},
 ]);
 const tpv=movimientosFeb.filter(m=>m.sugerencia?.comercio==='367000111');
 assert.equal(tpv.length,2);
 assert.equal((await call('POST','/clasificar-tpv',{ids:tpv.map(m=>m.id)})).code,409);
 assert.equal((await call('POST','/comercios-tpv',{comercio:'367000111',local:'La Tapeta - Girona'})).code,200);
 assert.equal((await call('POST','/clasificar-tpv',{ids:tpv.map(m=>m.id)})).clasificados,2);
 const diario=(await call('GET','/movimientos',{}, {cuenta:a.id,mes:'2027-02'})).tpvDiario;
 assert.deepEqual(diario,[{fecha:'2027-02-13',local:'La Tapeta - Girona',fecha_venta:true,abonos:'15000',comisiones:'120'}]);
 const cargosResumen=movimientosFeb.filter(m=>m.concepto.startsWith('FRUITES')).map(m=>m.id);
 assert.equal((await call('POST','/conciliar-resumen',{movimientos:cargosResumen,facturas:[77],periodo:'2027-02'})).movimientos,2);
 const unidos=(await call('GET','/movimientos',{}, {cuenta:a.id,mes:'2027-02'})).data.filter(m=>m.factura_id===77);
 assert.equal(unidos.length,2);
 assert.ok(unidos[0].resumen_id);
 assert.equal((await call('POST','/desconciliar',{id:unidos.at(-1).id})).code,200);
 assert.equal((await db.get('SELECT pagado FROM facturas WHERE id=77')).pagado,0);
 const sabadell=await call('POST','/previsualizar',{...body,mapa:{...mapa,saldo:-1},
  desde:'2027-03-01',hasta:'2027-03-01',texto:'Fecha;Concepto;Importe\n01/03/2027;ABONO TPV 0354726853 03 LA TAPETA 6360100001;100,00\n01/03/2027;COMISIONES 0354726853 03 LA TAPETA 6360100002;-0,50'});
 assert.equal((await call('POST','/confirmar',{id:sabadell.id})).nuevos,2);
 const marzo=(await call('GET','/movimientos',{}, {cuenta:a.id,mes:'2027-03'})).data;
 assert.deepEqual(marzo.map(m=>m.concepto_visible),['Comisión TPV (Blanes)','Abono TPV (Blanes)']);
 assert.ok(marzo.every(m=>m.concepto.includes('0354726853')&&!m.revisado));
 assert.equal((await call('POST','/clasificar-tpv',{ids:marzo.map(m=>m.id)})).clasificados,2);
 assert.deepEqual((await call('GET','/movimientos',{}, {cuenta:a.id,mes:'2027-03'})).tpvDiario,
  [{fecha:'2027-03-01',local:'La Tapeta - Blanes',fecha_venta:false,abonos:'10000',comisiones:'50'}]);
 const reglasRevision=() => call('GET','/reglas-conciliacion');
 assert.ok((await reglasRevision()).data.every(r=>r.estado==='sombra'&&!r.puede_activar));
 const regla='cobros-tpv:0354726853';
 const entrenar=Array.from({length:19},(_,i)=>'02/03/2027;ABONO TPV 0354726853 03 LA TAPETA '+(6360191001+i)+';100,00');
 const loteTpv=async lineas=>{
  const dia=lineas[0].slice(0,2);
  const p=await call('POST','/previsualizar',{...body,mapa:{...mapa,saldo:-1},
   desde:'2027-03-'+dia,hasta:'2027-03-'+dia,texto:['Fecha;Concepto;Importe',...lineas].join('\n')});
  return call('POST','/confirmar',{id:p.id});
 };
 assert.equal((await loteTpv(entrenar)).nuevos,19);
 assert.equal((await call('GET','/automaticos')).data.length,0);
 const paraConfirmar=(await call('GET','/movimientos',{}, {cuenta:a.id,mes:'2027-03'})).data.filter(m=>!m.revisado).map(m=>m.id);
 assert.equal((await call('POST','/clasificar-tpv',{ids:paraConfirmar})).clasificados,19);
 const listaActivas=(await reglasRevision()).data;
 assert.equal(listaActivas.find(r=>r.clave===regla).racha,20);
 assert.equal(listaActivas.find(r=>r.clave===regla).puede_activar,true);
 assert.equal(listaActivas.find(r=>r.clave===regla).estado,'sombra');
 assert.equal((await call('POST','/reglas-conciliacion/estado',{clave:regla,activar:true})).code,200);
 assert.equal((await loteTpv(['03/03/2027;ABONO TPV 0354726853 03 LA TAPETA 6360100101;100,00'])).nuevos,1);
 const auto=(await call('GET','/automaticos')).data[0];
 assert.equal(auto.regla,regla);
 assert.equal(Number(auto.importe),10000);
 assert.equal((await call('POST','/cierre-conciliacion',{cuenta:a.id,mes:'2027-03'})).code,200);
 assert.equal((await call('POST','/deshacer-automatico',{id:auto.movimiento})).code,409);
 assert.equal((await call('POST','/deshacer-automatico',{id:auto.movimiento,confirmarCierre:true})).code,200);
 const revertida=(await reglasRevision()).data.find(r=>r.clave===regla);
 assert.equal(revertida.estado,'sombra');
 assert.equal(revertida.correcciones,1);
 assert.equal(revertida.racha,0);
 assert.equal((await db.get('SELECT revisado FROM banco_movimientos WHERE id=?',[auto.movimiento])).revisado,false);
 await db.raw("UPDATE banco_reglas_conciliacion SET racha=20,estado='automatica' WHERE clave=$1",[regla]);
 const cambioRegla=await call('POST','/reglas-conciliacion/configurar',{clave:regla,accion:'editar',nombre:'Ingreso revisado',
  criterio:{patron:'LA TAPETA',destino:'Ingreso de efectivo'}});
 assert.equal(cambioRegla.code,200);
 const editada=(await reglasRevision()).data.find(r=>r.clave===regla);
 assert.equal(editada.estado,'sombra');assert.equal(editada.racha,0);assert.equal(editada.puede_activar,false);
 assert.equal((await call('GET','/movimientos',{}, {cuenta:a.id,mes:'2027-03'})).data.find(m=>m.id===auto.movimiento).sugerencia.categoria,'Ingreso de efectivo');
 const recurrente=await call('POST','/previsualizar',{...body,mapa:{...mapa,saldo:-1},
  desde:'2027-04-01',hasta:'2027-04-30',texto:'Fecha;Concepto;Importe\n08/04/2027;GRENKE;-25,00'});
 assert.equal((await call('POST','/confirmar',{id:recurrente.id})).nuevos,1);
 const cargoFijo=(await call('GET','/movimientos',{}, {cuenta:a.id,mes:'2027-04'})).data[0];
 const verFijo=()=>call('GET','/propuestas/:id',{}, {},{id:cargoFijo.id});
 assert.equal(cargoFijo.tipo_fijo,'fijo');
 assert.deepEqual((await verFijo()).fijo.facturas,[]);
 await db.raw(`INSERT INTO facturas(id,empresa,proveedor,numero_factura,total,fecha,tipo,periodo_facturado,pagado,pago_origen)
  VALUES (79,'Empresa A','Grenke S.L.','G-202704',25,'2027-05-04','factura','2027-04',1,'banco')`);
 assert.deepEqual((await verFijo()).fijo.facturas,[]);
 await db.raw("UPDATE facturas SET fecha='2027-04-04' WHERE id=79");
 const pagada=(await verFijo()).fijo.facturas[0];
 assert.equal(pagada.id,79);
 assert.equal(pagada.pagado,1);
 assert.equal(pagada.disponible,false);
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

test('Bancos permite a Silvia entrar con todos sus locales y conserva las demás restricciones',()=>{
 let permiso;
 registrarBancos({get:(_ruta,middleware)=>{permiso=middleware;},post:()=>{}},{pool:{},auth:()=>((req,res,next)=>next())});
 const comprobar=(user,esperado)=>{
  let status;
  const res={status(n){status=n;return this;},json(){}};
  permiso({user},res,()=>{status=200;});
  assert.equal(status,esperado);
 };
 const silvia={username:'Silvia',rol:'contabilidad',local:'Oficina',locales:LOCALES.filter(local=>local!=='Oficina'),modulos:['bancos']};
 comprobar(silvia,200);
 comprobar({...silvia,username:'otra-contable'},403);
 comprobar({...silvia,locales:['La Tapeta - Girona']},403);
 comprobar({...silvia,modulos:['facturas']},403);
 comprobar({...silvia,rol:'encargado'},403);
 comprobar({rol:'contabilidad'},200);
 comprobar({rol:'direccion'},200);
});


test('la vista previa de un grupo bancario solo confirma ese grupo y deja auditoría',async t=>{
 if(!await disponible())return t.skip(motivoSalto());
 const db=await conEsquema();
 try{
  await db.raw(BANCOS_SCHEMA);
  await db.raw(`INSERT INTO banco_cuentas(nombre,empresa,banco,ultimos4) VALUES ('Prueba','Empresa A','CaixaBank','2210');
   INSERT INTO banco_importaciones(id,cuenta_id,mes,archivo,contenido,hash,mapa)
     VALUES ('00000000-0000-4000-8000-000000000221',1,'2026-11','prueba.csv','','test','{}');
   INSERT INTO banco_movimientos(cuenta_id,importacion_id,fecha,concepto,importe,huella) VALUES
     (1,'00000000-0000-4000-8000-000000000221','2026-11-03','INGRESO EFECTIVO',15000,'ingreso'),
     (1,'00000000-0000-4000-8000-000000000221','2026-11-04','YOIGO',-2000,'fijo');
   INSERT INTO banco_reglas_concepto(patron,signo,categoria,automatico,local,autor) VALUES
     ('INGRESO EFECTIVO',1,'Ingreso de efectivo',true,'La Tapeta - Lloret','Silvia'),
     ('YOIGO',-1,'Otros gastos',true,'La Tapeta - Lloret','Silvia');`);
  const pool={query:db.raw,connect:async()=>({query:db.raw,release(){}})},rutas=new Map();
  registrarBancos({get:(p,a,h)=>rutas.set('GET '+p,h),post:(p,a,h)=>rutas.set('POST '+p,h)},{pool,auth:()=>()=>{}});
  const llamar=async(m,datos)=>{
   let salida,code=200;
   const res={status(n){code=n;return this;},json(v){salida=v;}};
   await rutas.get(m+' /api/bancos/clasificaciones-conocidas')({body:datos,query:datos,user:{username:'Silvia',rol:'contabilidad'}},res);
   return {code,...salida};
  };
  const filtro={cuenta:1,mes:'2026-11',grupo:'efectivo'};
  const vista=await llamar('GET',filtro);
  assert.equal(vista.total,1);
  assert.equal(vista.data[0].concepto,'INGRESO EFECTIVO');
  assert.equal((await db.raw('SELECT COUNT(*)::int AS n FROM banco_movimientos WHERE revisado')).rows[0].n,0);
  assert.equal((await llamar('POST',{...filtro,grupo:'fijos',huella:vista.huella})).code,409);
  assert.equal((await llamar('POST',{...filtro,huella:vista.huella})).total,1);
  assert.deepEqual((await db.raw('SELECT concepto FROM banco_movimientos WHERE revisado')).rows,[{concepto:'INGRESO EFECTIVO'}]);
  assert.equal((await db.raw('SELECT COUNT(*)::int AS n FROM banco_automaticos')).rows[0].n,1);
 }finally{await db.fin();}
});

test('Nóminas SLU: vista previa, reparto provisional, recálculo y deshacer',async t=>{
 if(!await disponible())return t.skip(motivoSalto());
 const db=await conEsquema();
 try{
  await db.raw(BANCOS_SCHEMA);
  await db.raw(`CREATE TABLE facturas_locales (empresa TEXT,cif TEXT,local TEXT);
   INSERT INTO facturas_locales VALUES ('SLU','B70799135','La Tapeta - Blanes');
   INSERT INTO banco_cuentas(nombre,empresa,banco,ultimos4) VALUES ('Prueba','SLU','CaixaBank','2210');
   INSERT INTO banco_importaciones(id,cuenta_id,mes,archivo,contenido,hash,mapa)
     VALUES ('00000000-0000-4000-8000-000000000221',1,'2026-11','prueba.csv','','test','{}');
   INSERT INTO banco_movimientos(cuenta_id,importacion_id,fecha,concepto,importe,huella)
    VALUES (1,'00000000-0000-4000-8000-000000000221','2026-11-30','NOMINA NOVIEMBRE PRUEBA',-900,'nomina');`);
  let costes=[];
  const rutas=new Map(),pool={query:db.raw,connect:async()=>({query:db.raw,release(){}})};
  const servicio=registrarBancos({get:(p,a,h)=>rutas.set('GET '+p,h),post:(p,a,h)=>rutas.set('POST '+p,h)},
   {pool,auth:()=>()=>{},costesNominas:async()=>costes});
  async function llamar(m,ruta,datos){
   let salida,code=200;
   const res={status(n){code=n;return this;},json(v){salida=v;}};
   await rutas.get(m+' /api/bancos/'+ruta)({body:datos,query:datos,user:{username:'Silvia',rol:'contabilidad'}},res);
   assert.equal(code,200,JSON.stringify(salida));
   return salida;
  }
  const fila=async()=>(await db.raw('SELECT importe,revisado,clasificacion_reparto,clasificacion_nota FROM banco_movimientos')).rows[0];
  const filtro={cuenta:1,mes:'2026-11',grupo:'nominas'};
  const vista=await llamar('GET','clasificaciones-conocidas',filtro);
  assert.equal(vista.total,1);
  assert.equal(vista.data[0].provisional,true);
  assert.equal(vista.data[0].reparto.length,3);
  assert.equal((await fila()).revisado,false);
  await llamar('POST','clasificaciones-conocidas',{...filtro,huella:vista.huella});
  assert.equal((await fila()).clasificacion_nota,'Reparto provisional');
  costes=[{local:'La Tapeta - Blanes',coste:2},{local:'La Tapeta - Lloret',coste:1}];
  await servicio.actualizarRepartosProvisionales();
  assert.equal((await fila()).clasificacion_reparto.length,2);
  assert.equal((await fila()).clasificacion_nota,null);
  await llamar('POST','deshacer-automatico',{id:1});
  assert.equal((await fila()).clasificacion_reparto.length,3);
  assert.equal((await fila()).revisado,true);
  await servicio.actualizarRepartosProvisionales();
  assert.equal((await fila()).clasificacion_reparto.length,3);
  await llamar('POST','deshacer-automatico',{id:1});
  assert.deepEqual(await fila(),{importe:'-900',revisado:false,clasificacion_reparto:null,clasificacion_nota:null});
 }finally{await db.fin();}
});
