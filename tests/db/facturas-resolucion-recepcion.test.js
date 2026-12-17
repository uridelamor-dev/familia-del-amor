import { instruccionRevision } from '../../src/modules/facturas/motivos-revision.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { conEsquema, disponible, motivoSalto } from '../helpers/pgtmp.js';
import { RECEPCION_SCHEMA, crearRecepcion } from '../../src/modules/facturas/recepcion.js';
import { datosRevision } from '../../src/modules/facturas/validacion-lectura.js';
import { PAGINAS_SCHEMA, PAGINAS_ELEGIBLES_SQL } from '../../src/modules/facturas/paginas.js';
import { guardarCorreccionRecepcion, verCorreccionRecepcion } from '../../src/modules/facturas/revision-confirmaciones.js';
import { sospecharDuplicado } from '../../facturas.js';
import { repasarLote } from '../../src/modules/facturas/repaso.js';
import { NUMERO_VERIFICADO_SQL, CUENTA_EN_TOTALES } from '../../src/modules/facturas/duplicados.js';

const source=readFileSync(new URL('../../server.js',import.meta.url),'utf8');

test('P0: borrador, descarte y enlace de duplicado preservan originales e importes en PostgreSQL',async t=>{
 if(!await disponible())return t.skip(motivoSalto());
 const db=await conEsquema();
 try{
  await db.raw(RECEPCION_SCHEMA);
  await db.raw('CREATE TABLE facturas (id bigint PRIMARY KEY,local text,total numeric,tipo text DEFAULT \'factura\')');
  await db.run('INSERT INTO facturas(id,local,total) VALUES (42,?,53.18),(43,?,42.00)',['Lloret','Girona']);
  const foto=Buffer.from('original de prueba');
  const datos={tipo:'albaran',proveedor:'Bon Pa',nif_proveedor:'B63190037',fecha:'2026-11-27',
   numero_factura:'2020019549',base_imponible:77.70,porcentaje_iva:4,cuota_iva:3.11,total:80.81};
  for(const id of [3364,1698,2319,2644,2514,3147,3025])await db.run(
   "INSERT INTO facturas_recepciones(id,clave,hash,local,canal,nombre,mime,original,estado,resultado) VALUES (?, ?, ?, 'Lloret','WhatsApp','original.jpg','image/jpeg',?,'revision',?::jsonb)",
   [id,'clave-'+id,'hash-'+id,foto,JSON.stringify({datos})]);

  const routes=new Map();
  const script=source.slice(source.indexOf('function localRevisionRecepcion('),
   source.indexOf('app.post("/api/facturas/recepciones/:id/espera"'));
  vm.runInNewContext(script,{responderErrorContable:(req,res,e,o={})=>res.status(o.status||e.status||500).json({ok:false,error:e.message}),app:{get(){},put(){},post:(path,_auth,handler)=>routes.set(path.split('/').at(-1),handler)},
   requireAuth:()=>null,localesAccesibles:()=>['Lloret','Girona'],dbGet:db.get,dbRun:db.run,datosRevision,guardarCorreccionRecepcion,verCorreccionRecepcion,puedeAccederLocal:(_req,local)=>local==='Lloret',puedeAccederRecepcion:(_req,local)=>local==='Lloret'});
  const post=async (path,id,body)=>{
   const res={code:200,status(n){this.code=n;return this;},json(payload){this.payload=payload;}};
   await routes.get(path)({params:{id},body,user:{id:'contabilidad'}},res,e=>{throw e;});
   return res.code;
  };
  const fila=id=>db.get('SELECT * FROM facturas_recepciones WHERE id=?',[id]);
  const provisional={confirmado:true,datos:{proveedor:'Francesc Morell',nif_proveedor:null}};
  for(const id of [3147,3025])assert.equal(await post('nif-provisional',id,provisional),409);
  assert.equal(await post('nif-provisional',2514,{...provisional,confirmado:false}),400);
  assert.equal(await post('nif-provisional',2514,provisional),200);
  const archivada=await fila(2514);
  assert.equal(archivada.estado,'revision');
  assert.equal(archivada.resultado.nifProvisional.texto,'Solicitar NIF al proveedor');
  assert.equal(archivada.resultado.borrador.datos.nif_proveedor,null);
  assert.deepEqual(archivada.original,foto);
  assert.equal(await post('nif-provisional',2514,provisional),200);
  assert.deepEqual((await fila(2514)).resultado.nifProvisional,archivada.resultado.nifProvisional);

  assert.equal(await post('borrador',3364,{datos:{numero_factura:'2026019549'}}),200);
  const borrador=await fila(3364);
  assert.equal(borrador.estado,'revision');
  assert.equal(borrador.resultado.borrador.datos.numero_factura,'2026019549');
  assert.equal(borrador.resultado.datos.numero_factura,'2020019549');

  const cola=crearRecepcion({db,lock:async()=>assert.fail('El lector está ocupado'),procesar:async()=>{}});
  const cambios={numero_factura:'2026019549'};
  const opciones={autor:'contabilidad',confirmado:true,aceptarAvisos:true};
  await cola.aprobar(3364,cambios,opciones);
  await cola.aprobar(3364,cambios,opciones);
  assert.equal((await fila(3364)).estado,'pendiente');

  assert.equal(await post('resolver',1698,{accion:'no_contable',motivo:' '}),400);
  assert.equal(await post('resolver',1698,{accion:'no_contable',motivo:'Icono de firma'}),200);
  assert.equal(await post('resolver',2319,{accion:'duplicado',motivo:'Original cotejado',facturaId:43}),404);
  assert.equal((await fila(2319)).estado,'revision');
  assert.equal(await post('resolver',2319,{accion:'duplicado',motivo:'Original cotejado',facturaId:42}),200);
  assert.equal(await post('resolver',2644,{accion:'informativo',motivo:'Devolución sin cargo',facturaId:42}),200);
  for(const [id,estado,accion,compraId] of [
   [1698,'descartado','no_contable',null],[2319,'duplicado','duplicado','42'],[2644,'descartado','informativo','42']
  ]){
   const actual=await fila(id);
   assert.equal(actual.estado,estado);
   assert.equal(actual.resultado.resolucion.accion,accion);
   assert.equal(compraId===null?actual.resultado.resolucion.compraId:String(actual.resultado.resolucion.compraId),compraId);
   assert.deepEqual(actual.original,foto);
   assert.equal(actual.resultado.resolucion.autor,'contabilidad');
  }
  assert.equal(Number((await db.get('SELECT SUM(total) AS total FROM facturas')).total),95.18);
  assert.equal(await post('borrador',2319,{datos:cambios}),409);
 }finally{await db.fin();}
});

test('Contabilidad conserva local e importes por separado y resuelve solo la lectura elegida',async t=>{
 if(!await disponible())return t.skip(motivoSalto());
 const db=await conEsquema();
 try{
  await db.raw(RECEPCION_SCHEMA);
  await db.raw("CREATE TABLE facturas_locales(cif TEXT); INSERT INTO facturas_locales VALUES ('B70799135')");
  const datos={tipo:'factura',proveedor:'Proveedor de prueba',nif_proveedor:'B63190037',
   local:'Lloret',numero_factura:'AB-10',fecha:'2026-12-01',base_imponible:100,cuota_iva:14,total:112,
   campos_dudosos:['numero_factura','fecha']};
  const segunda={...datos,numero_factura:'AB-11',fecha:'2026-12-02'};
  const avisos=[
   {campo:'local',texto:'Las lecturas difieren en el local que indica la dirección de entrega.'},
   {campo:'numero_factura',texto:'Las dos lecturas no coinciden en numero factura.'},
   {campo:'fecha',texto:'Las dos lecturas no coinciden en fecha.'},
   {campo:'imagen',codigo:'paginas_ausentes',texto:'Faltan páginas.'}
  ];
  await db.run(`INSERT INTO facturas_recepciones(id,clave,hash,local,canal,nombre,mime,original,estado,resultado)
    VALUES (1,'c','h','Lloret','Email','original.pdf','application/pdf',?,'revision',?::jsonb)`,
    [Buffer.from('original de prueba'),JSON.stringify({datos,segunda,avisos})]);
  let handler;
  const inicio=source.indexOf('app.post("/api/facturas/recepciones/:id/borrador"');
  vm.runInNewContext(source.slice(inicio,source.indexOf('\n});',inicio)+4),{responderErrorContable:(req,res,e,o={})=>res.status(o.status||e.status||500).json({ok:false,error:e.message}),
   app:{post:(_p,_a,h)=>handler=h},requireAuth:()=>null,dbGet:db.get,dbRun:db.run,dbAll:db.all,
   puedeAccederLocal:(_r,l)=>l==='Lloret',puedeAccederRecepcion:(_r,l)=>l==='Lloret',guardarCorreccionRecepcion,verCorreccionRecepcion,
   localRevisionRecepcion:r=>{if(r.body.local==='Ajeno')throw Error('Sin permiso');return r.body.local;},
   esNifPropio:(n,titulares)=>titulares.some(t=>t.cif===n)
  });
  const guardar=async(body,id=1)=>{
   const res={code:200,status(code){this.code=code;return this;},json(out){this.out=out;}};
   await handler({body,params:{id},user:{rol:'contabilidad'}},res,error=>{throw error;});
   return res;
  };
  assert.equal((await guardar({datos:{},local:'Ajeno'})).code,400);
  assert.equal((await guardar({datos:{},local:'Girona'},3147)).code,409);
  assert.equal((await guardar({datos:{nif_proveedor:'B70799135'}})).code,400);
  const proveedor=await guardar({datos:{proveedor:'Bon Pa 2003, S.L.',nif_proveedor:'B63190037'}});
  assert.equal(proveedor.out.datos.proveedor,'Bon Pa 2003, S.L.');
  const guardado=await db.get('SELECT resultado FROM facturas_recepciones WHERE id=1');
  assert.equal(guardado.resultado.borrador.datos.proveedor,'Bon Pa 2003, S.L.');
  assert.equal(guardado.resultado.datos.proveedor,'Proveedor de prueba');
  assert.equal((await guardar({datos:{total:'114,00'}})).code,400);
  assert.equal((await guardar({datos:{total:114}})).out.datos.total,114);
  assert.equal((await guardar({datos:{},local:'Girona'})).out.datos.local,'Girona');
  const local=(await guardar({datos:{},local:'Lloret'})).out;
  assert.equal(local.localConfirmado,true);
  assert.equal(local.datos.total,114);
  assert.ok(!local.avisos.some(a=>a.campo==='local'));
  const elegido=(await guardar({datos:{numero_factura:'AB-11'},confirmarCampos:['numero_factura']})).out;
  assert.deepEqual(elegido.avisos.map(a=>a.campo),['fecha','imagen']);
  assert.equal(elegido.lecturas.find(l=>l.campo==='numero_factura').primera,'AB-10');
  assert.equal(elegido.lecturas.find(l=>l.campo==='numero_factura').segunda,'AB-11');
  assert.equal(elegido.datos.numero_factura,'AB-11');
  const manual=(await guardar({datos:{numero_factura:'AB-12'},confirmarCampos:['numero_factura']})).out;
  assert.equal(manual.datos.numero_factura,'AB-12');
  assert.ok(manual.lecturas.find(l=>l.campo==='numero_factura').confirmada);
  const fila=await db.get('SELECT * FROM facturas_recepciones WHERE id=1');
  assert.equal(fila.estado,'revision');
  assert.equal(fila.resultado.datos.numero_factura,'AB-10');
  assert.equal(fila.resultado.segunda.numero_factura,'AB-11');
  assert.deepEqual(fila.original,Buffer.from('original de prueba'));
  const mismo=(await guardar({datos:{numero_factura:'AB-10'},confirmarCampos:['numero_factura']})).out;
  assert.equal(mismo.datos.numero_factura,'AB-10');
  const cola=crearRecepcion({db,lock:async()=>assert.fail('El lector está ocupado'),procesar:async()=>{},
   validarRevision:d=>{assert.deepEqual(d.campos_dudosos,['fecha']);return [];}});
  const decisiones={autor:'contabilidad',confirmado:true};
  await cola.aprobar(1,{numero_factura:'AB-10',total:114},decisiones);
  await cola.aprobar(1,{numero_factura:'AB-10',total:114},decisiones);
  assert.equal((await db.get('SELECT estado FROM facturas_recepciones WHERE id=1')).estado,'pendiente');
 }finally{await db.fin();}
});

test('réplica de #2521 y #3234: corregir el receptor conserva la defensa sobre el emisor',async t=>{
 if(!await disponible())return t.skip(motivoSalto());
 const {comprobarRevisionHumana}=await import('../../facturas.js');
 const db=await conEsquema();
 try{
  await db.raw(RECEPCION_SCHEMA);
  const proveedor='MRM 2, S.A.';
  const datos={titulo_documento:'ALBARÁN / FACTURA',tipo:'factura',proveedor,
   nif_proveedor:'A80280845',nif_receptor:'A80280845',fecha:'2026-11-25',numero_factura:'MRM-2',
   base_imponible:100,porcentaje_iva:21,cuota_iva:21,total:121};
  const original=Buffer.from('original simulado');
  for(const id of [2521,3234])await db.run(
   `INSERT INTO facturas_recepciones(id,clave,hash,local,canal,nombre,mime,original,estado,resultado)
    VALUES (?, ?, ?, 'Blanes','Email','original.pdf','application/pdf',?,'revision',?::jsonb)`,
   [id,'c'+id,'h'+id,original,JSON.stringify({datos})]);
  const dbAll=async sql=>sql.includes('facturas_locales')
    ? [{empresa:'Família de l’Amor',cif:'B70799135'}]
    : [{proveedor,nif:'A80280845'}];
  const cola=crearRecepcion({db,lock:async()=>assert.fail('Lector ocupado'),procesar:async()=>{},
   validarRevision:d=>comprobarRevisionHumana(d,{dbAll})});
  const opts={confirmado:true,aceptarAvisos:true,autor:'prueba'};
  await assert.rejects(cola.aprobar(2521,{},opts),/mismo NIF/);
  await assert.rejects(cola.aprobar(2521,{nif_proveedor:'B70799135',nif_receptor:'B70799135'},opts),/emisor/i);
  await assert.rejects(cola.aprobar(2521,{proveedor:'Nombre inventado',nif_receptor:'B70799135'},opts),/contradice la memoria/);
  for(const id of [2521,3234]){
   await cola.aprobar(id,{nif_receptor:'B-70799135'},opts);
   const f=await db.get('SELECT * FROM facturas_recepciones WHERE id=?',[id]);
   assert.equal(f.estado,'pendiente');
   assert.equal(f.resultado.datos.nif_proveedor,'A80280845');
   assert.equal(f.resultado.datos.nif_receptor,'B70799135');
   assert.equal(f.resultado.datos.tipo,'factura');
   assert.deepEqual(f.original,original);
  }
 }finally{await db.fin();}
});

test('la cola de revisión cuenta solo recepciones que requieren una acción', async t => {
  if (!await disponible()) return t.skip(motivoSalto());
  const db = await conEsquema();
  try {
    await db.raw(RECEPCION_SCHEMA);
    await db.raw(PAGINAS_SCHEMA);
    const casos = [
      ['revision', {}], ['paginas', {}], ['error', {}],
      ['pendiente', {}], ['leyendo', {}], ['registrado', {}], ['duplicado', {}],
      ['revision', { esperaConfirmacion: {} }], ['revision', { nifProvisional: {} }],
    ];
    for (const [i, [estado, resultado]] of casos.entries()) {
      await db.run(
        `INSERT INTO facturas_recepciones (id,clave,hash,local,canal,nombre,mime,estado,resultado)
         VALUES (?, ?, ?, 'Girona','Email','original.pdf','application/pdf',?,?::jsonb)`,
        [i + 1, 'clave-' + i, 'hash-' + i, estado, JSON.stringify(resultado)],
      );
    }
    let listar;
    const inicio = source.indexOf('app.get("/api/facturas/recepciones",');
    const fin = source.indexOf('app.post("/api/facturas/recepciones/:id/seguimiento"', inicio);
    vm.runInNewContext(source.slice(inicio, fin), {responderErrorContable:(req,res,e,o={})=>res.status(o.status||e.status||500).json({ok:false,error:e.message}),
      app: { get: (_ruta, _auth, f) => { listar = f; } }, requireAuth: () => null,
      filtroRevision: () => ({ sql: '', params: [] }), localesScope: () => [],
      dbGet: db.get, dbAll: db.all, PAGINAS_ELEGIBLES_SQL,
      verCorreccionRecepcion, instruccionRevision, nombreRecepcion: f => f.nombre,
    });
    async function consultar(query) {
      let resultado;
      await listar({ query }, { json: datos => { resultado = datos; } }, error => { throw error; });
      return [resultado.total, Array.from(resultado.data, f => Number(f.id))];
    }
    assert.deepEqual(await consultar({ accion: '1' }), [3, [3, 2, 1]]);
    assert.deepEqual(await consultar({ accion: '1', antes: '3' }), [3, [2, 1]]);
    assert.deepEqual(await consultar({}), [5, [5, 4, 3, 2, 1]]);
    assert.deepEqual(await consultar({ espera: '1' }), [1, [8]]);
    assert.deepEqual(await consultar({ nif: '1' }), [1, [9]]);
    const serhs = {
      datos: { tipo: 'albaran', proveedor: 'SERHS Distribució i Logística, S.L.', numero_factura: 'CV326/141487' },
      avisos: [
        { campo: 'lineas', texto: 'El detalle no coincide con el resumen.' },
        { campo: 'nif_proveedor', texto: 'El NIF leído pertenece a una empresa propia. Comprueba el NIF del emisor.' },
        { campo: 'lineas', texto: 'Las lecturas difieren en la línea 1: descripción y formato del envase.' },
        { campo: 'lineas', texto: 'Las lecturas difieren en la línea 2: descripción.' },
      ],
    };
    await db.run(`INSERT INTO facturas_recepciones (id,clave,hash,local,canal,nombre,mime,estado,resultado)
      VALUES (3616,'serhs','serhs','Blanes','WhatsApp','albaran.jpg','image/jpeg','revision',?::jsonb)`, [JSON.stringify(serhs)]);
    let pagina;
    await listar({ query: { accion: '1' } }, { json: datos => { pagina = datos; } }, error => { throw error; });
    const aviso = pagina.data.find(f => Number(f.id) === 3616).revision;
    assert.equal(aviso.accion, 'Comprueba el NIF del emisor en el membrete.');
    assert.deepEqual(aviso.lineas, [1, 2]);
    assert.deepEqual(await consultar({ accion: '1' }), [4, [3616, 3, 2, 1]]);
    await db.run("UPDATE facturas_recepciones SET estado='registrado' WHERE id=3616");
    assert.deepEqual(await consultar({ accion: '1' }), [3, [3, 2, 1]]);

  } finally {
    await db.fin();
  }
});

test('Grau: referencias contrastadas 338476 y 338689 solo generan información; la copia 338476 sigue detectándose', async t => {
  if (!await disponible()) return t.skip(motivoSalto());
  const db = await conEsquema();
  try {
    await db.raw(RECEPCION_SCHEMA);
    await db.raw(`CREATE TABLE facturas (id int PRIMARY KEY, proveedor text, nif text, tipo text,
      fecha text, numero_factura text, base_imponible numeric, total numeric, local text,
      drive_url text, dup_estado text, file_hash text, empresa text)`);
    const nombre = 'Vins i Licors Grau, S.A.';
    const documento = { proveedor: nombre, nif: 'A17127630', tipo: 'factura',
      fecha: '2026-10-26', numero_factura: '338476', base_imponible: 278.70, total: 337.23,
      _revisionHumana: true };
    const entrada = () => sospecharDuplicado(db.all, documento);
    const guardar = async (id, numero, fecha, verificado) => {
      await db.run(`INSERT INTO facturas (id,proveedor,nif,tipo,fecha,numero_factura,base_imponible,total,local,drive_url,dup_estado,file_hash) VALUES (?,?,'A17127630','factura',?,?,278.70,337.23,'Girona',NULL,NULL,?)`,
        [id,nombre,fecha,numero,'archivo-'+id]);
      if (verificado) {
        const resultado = { datos: { numero_factura: numero, _contraste: { estado: 'lectura_validada' } } };
        await db.run(`INSERT INTO facturas_recepciones (clave,hash,canal,nombre,mime,estado,resultado)
          VALUES (?,?,'Email','factura.pdf','application/pdf','registrado',?::jsonb)`,
          ['recepcion-'+id,'archivo-'+id,JSON.stringify(resultado)]);
      }
    };
    await guardar(892,'338689','2026-10-27',false);
    assert.equal((await entrada()).veredicto, 'duda');
    await db.run('DELETE FROM facturas WHERE id=892');
    await guardar(892,'338689','2026-10-27',true);
    const coincidencia = await entrada();
    assert.equal(coincidencia.veredicto, 'informativa');
    assert.equal(CUENTA_EN_TOTALES(coincidencia.veredicto), true);
    assert.equal((await sospecharDuplicado(db.all, {...documento,_revisionHumana:false})).veredicto,'duda');
    await guardar(1012,'338476','2026-10-26',true);
    const repetida = await entrada();
    assert.equal(repetida.veredicto, 'duplicada');
    assert.equal(repetida.contra.id, 1012);
    const repaso = repasarLote(await db.all(`SELECT *, ${NUMERO_VERIFICADO_SQL} AS numero_verificado FROM facturas ORDER BY id`));
    assert.deepEqual(repaso.sospechas, []);
    assert.deepEqual(repaso.informativas.map(f => [f.id,f.contraId]), [[1012,892]]);
  } finally {
    await db.fin();
  }
});

test('DDI #5132: cada PDF separado conserva sus páginas y queda en cola de lectura',async t=>{
 if(!await disponible())return t.skip(motivoSalto());
 const {PDFDocument}=await import('pdf-lib');
 const crypto=await import('node:crypto');
 const doc=await PDFDocument.create();
 doc.addPage([200,400]);doc.addPage([300,400]);
 const db=await conEsquema();
 try{
  await db.raw(RECEPCION_SCHEMA);
  await db.run("INSERT INTO facturas_recepciones(id,clave,hash,canal,local,nombre,mime,original,estado) VALUES (5132,'ddi-test','ddi-test','Email','Blanes','Original','application/pdf',?,'revision')",[Buffer.from(await doc.save())]);
  let handler;
  const inicio=source.indexOf("app.post('/api/facturas/recepciones/:id/separar-pdf'");
  const ruta=source.slice(inicio,source.indexOf("\n});",inicio)+4).replace("await import('pdf-lib')", "({PDFDocument:PDFTest})");
  vm.runInNewContext(ruta,{responderErrorContable:(req,res,e,o={})=>res.status(o.status||e.status||500).json({ok:false,error:e.message}),
   app:{post:(_p,_a,h)=>handler=h},requireAuth:()=>null,dbGet:db.get,PDFTest:PDFDocument,Buffer,Array,crypto,
   puedeAccederRecepcion:(_r,l)=>l==='Blanes',transaccionPaginas:async fn=>{await db.raw('BEGIN');try{const r=await fn(db);await db.raw('COMMIT');return r;}catch(e){await db.raw('ROLLBACK');throw e;}},
  });
  const res={estado:200,status(n){this.estado=n;return this;},json(out){this.out=out;}};
  await handler({params:{id:'5132'},body:{rangos:[{desde:1,hasta:1},{desde:2,hasta:2}]},user:{username:'silvia'}},res,error=>{throw error;});
  assert.equal(res.estado,200);
  const copias=await db.all("SELECT * FROM facturas_recepciones WHERE id<>5132 ORDER BY id");
  assert.deepEqual(copias.map(f=>f.estado),['pendiente','pendiente']);
  assert.deepEqual(await Promise.all(copias.map(async f=>(await PDFDocument.load(f.original)).getPage(0).getWidth())),[200,300]);
  assert.deepEqual(copias.map(f=>f.contexto.desde),[1,2]);
 }finally{await db.fin();}
});

test('4795 y 4971 pasan por la ruta real de registro manual sin local de archivo',async()=>{
 const {reglaImputacion,planRepartoCompra,AMBITO_EVENTOS,NIF_EVENTOS_CONTRASTE}=await import('../../src/modules/facturas/imputacion-compras.js');
 const {identidadRevisionManual}=await import('../../src/modules/facturas/proveedor-fiscal.js');
 const {TITULARES_LOCALES}=await import('../../src/modules/facturas/reglas-local-compra.js');
 const {normNif}=await import('../../src/modules/facturas/emisor.js');
 assert.match(source,/import \{[^}]*planRepartoCompra, reglaImputacion\} from .*imputacion-compras/);
 const inicio=source.indexOf('app.post("/api/facturas/recepciones/:id/revision"');
 let registrar;
 const decisiones=[];
 const ventas=TITULARES_LOCALES.B70799135.map(local=>({local,ventas:100}));
 vm.runInNewContext(source.slice(inicio,source.indexOf("\n});",inicio)+4),{responderErrorContable:(req,res,e,o={})=>res.status(o.status||e.status||500).json({ok:false,error:e.message}),
  app:{post:(_p,_a,h)=>registrar=h},requireAuth:()=>null,
  dbGet:async sql=>sql.includes('SELECT estado')?{estado:'registrado',resultado:{}}:{local:null},dbAll:async()=>ventas,
  puedeAccederRecepcion:()=>true,puedeAccederLocal:()=>true,contabilidadGlobal:()=>true,localRevisionRecepcion:()=>undefined,
  reglaImputacion,planRepartoCompra,AMBITO_EVENTOS,NIF_EVENTOS_CONTRASTE,datosRevision,normNif,identidadRevisionManual,
  claveProveedor:v=>String(v||'').trim().toLowerCase(),ALIAS_COMERCIALES:[],
  recepcionFacturas:{aprobar:async(id,datos,opts)=>decisiones.push({id,datos,opts}),ejecutar:async()=>{}}
 });
 const llamar=async(id,body)=>{
  const res={code:200,status(n){this.code=n;return this;},json(out){this.out=out;}};
  await registrar({params:{id},body,user:{username:'silvia'}},res,error=>{throw error;});
  assert.equal(res.code,200,JSON.stringify(res.out));
 };
 await llamar(4795,{reparto:'empresa',datos:{proveedor:'Eurocompte',nif_proveedor:'B17972860',nif_receptor:'B70799135',fecha:'2026-12-10',total:412.03}});
 await llamar(4971,{datos:{proveedor:'Eurocompte',nif_proveedor:'B17972860',nif_receptor:'B13834312'}});
 assert.equal(decisiones[0].opts.imputacion.partes.reduce((s,p)=>s+p.centimos,0),41203);
 assert.equal(decisiones[1].opts.local,AMBITO_EVENTOS);
});
