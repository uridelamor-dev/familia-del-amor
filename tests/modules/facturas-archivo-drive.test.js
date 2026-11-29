import {test,afterEach} from 'node:test';
import assert from 'node:assert/strict';
import {rutaArchivo,nombreArchivo,carpetaDocumento,carpetaDrive,moverVerificado,respaldoDatos,renombrarArchivoDrive} from '../../src/modules/facturas/archivo-drive.js';
const original=globalThis.fetch;afterEach(()=>globalThis.fetch=original);
test('empresa/año/mes/local y nombre con ID; nunca inventa fecha',async()=>{
 const f={id:182,empresa:'Empresa SL',local:'Girona',fecha:'2026-10-05',numero_factura:'F/123',proveedor:'Distribuidor'};
 assert.deepEqual(rutaArchivo(f),['Empresa SL','2026','10 · Octubre','Girona']);
 assert.equal(nombreArchivo(f),'Distribuidor · 2026-10-05 · Documento · F-123 · Girona · ID-182.pdf');
 assert.deepEqual(rutaArchivo({...f,fecha:null}).slice(1,3),['Sin fecha','Por revisar']);
 assert.equal(rutaArchivo({...f,fecha:'2026-02-31'})[1],'Sin fecha');
 const ruta=[];await carpetaDocumento('t','root',f,async(t,n,p)=>{ruta.push([n,p]);return n;});
 assert.equal(ruta[1][1],'Empresa SL');assert.equal(ruta[3][1],'10 · Octubre');
});
test('movimiento preserva ID y contenido y guarda primero la ubicación original',async()=>{
 const calls=[];let meta={id:'pdf',name:'antes.pdf',parents:['antigua'],md5Checksum:'hash',size:'123'};
 globalThis.fetch=async(url,opt={})=>{calls.push(opt.method||'GET');if(opt.method==='PATCH')meta={...meta,name:JSON.parse(opt.body).name,parents:['nueva']};return {ok:true,json:async()=>({...meta})};};
 const deps={dbRun:async(sql,p)=>{calls.push('DIARIO');assert.equal(JSON.parse(p[1]).name,'antes.pdf');}};
 assert.equal(await moverVerificado('t',deps,'pdf','nueva','despues.pdf'),true);
 assert.deepEqual(calls,['GET','DIARIO','PATCH','GET']);
 assert.equal(await moverVerificado('t',deps,'pdf','nueva','despues.pdf'),false);
});
test('no declara verificado un archivo cuyo contenido difiere',async()=>{
 let n=0;
 globalThis.fetch=async()=>({ok:true,json:async()=>({id:'pdf',name:'x.pdf',parents:[++n===1?'vieja':'nueva'],md5Checksum:n===1?'original':'distinto'})});
 await assert.rejects(moverVerificado('t',{dbRun:async()=>{}},'pdf','nueva'),/verificar/);
});
test('el respaldo incluye líneas y se comprueba descargándolo de nuevo',async()=>{
 let contenido;const rows=[{id:1,total:12}],lineas=[{id:2,factura_id:1,descripcion:'Producto'}];
 globalThis.fetch=async(url,opt={})=>{
  let d;
  if(String(url).includes('alt=media'))d=JSON.parse(contenido);
  else if(String(url).includes('upload/')){contenido=opt.body.split('Content-Type: application/json\r\n\r\n')[2].split('\r\n--')[0];d={id:'backup'};}
  else if(opt.method==='POST')d={id:'carpeta'};else d={files:[]};
  return {ok:true,json:async()=>d};
 };
 assert.equal(await respaldoDatos('t',{dbAll:async()=>lineas},'root',rows),'backup');
 assert.deepEqual(JSON.parse(contenido),{version:1,facturas:rows,lineas});
});

test('fecha imposible tampoco se publica como válida en el nombre',()=>{
 assert.match(nombreArchivo({id:1,fecha:'2026-02-31'}),/^Proveedor sin identificar · Sin fecha ·/);
});
test('metadatos incompletos o papelera nunca permiten confirmar ni mover',async()=>{
 for(const meta of [{name:'final.pdf',parents:['destino']},{id:'pdf',name:'final.pdf',parents:['destino'],trashed:true}]){
  let llamadas=0;globalThis.fetch=async()=>{llamadas++;return {ok:true,json:async()=>meta};};
  await assert.rejects(moverVerificado('t',{dbRun:async()=>assert.fail('No diario inválido')},'pdf','destino','final.pdf'),/verificar el archivo original/);
  assert.equal(llamadas,1);
 }
});
test('PATCH aplicado pero lectura de comprobación fallida sigue siendo error reintentable',async()=>{
 let meta={id:'pdf',name:'antes.pdf',parents:['vieja'],size:'123'};let llamadas=0;
 globalThis.fetch=async(url,opt={})=>{llamadas++;if(opt.method==='PATCH')meta={...meta,name:'final.pdf',parents:['destino']};if(llamadas===3)throw new Error('red temporal');return {ok:true,json:async()=>({...meta})};};
 await assert.rejects(moverVerificado('t',{dbRun:async()=>{}},'pdf','destino','final.pdf'),/red temporal/);
 assert.equal(await moverVerificado('t',{dbRun:async()=>assert.fail('Ya aplicado')},'pdf','destino','final.pdf'),false);
});

test('no confirma una ubicación parcial que conserva otro padre',async()=>{
 let n=0;globalThis.fetch=async()=>({ok:true,json:async()=>({id:'pdf',name:'x.pdf',parents:++n===1?['vieja']:['nueva','vieja']})});
 await assert.rejects(moverVerificado('t',{dbRun:async()=>{}},'pdf','nueva','x.pdf'),/verificar/);
});

test('prioriza el proveedor de la ficha, conserva el acento y solo elimina la forma jurídica final',()=>{
 const f={id:788,local:'Lloret',fecha:'2026-11-27',tipo:'factura',numero_factura:'260/083',proveedor:'Lectura original',nif:'N123'};
 assert.equal(nombreArchivo(f,'.jpg',[{clave:'lectura original',nif:'N123',proveedor:'Transgourmet Ibérica, S.A.U.'}]),
  'Transgourmet Ibérica · 2026-11-27 · Factura · 260-083 · Lloret · ID-788.jpg');
 for(const forma of ['S.L.','S.A.','S.A.U.','S.L.U.','SLU']){
  assert.match(nombreArchivo({...f,proveedor:'Distribuidora '+forma}),/^Distribuidora ·/);
 }
 assert.match(nombreArchivo({...f,proveedor:'S.L. en el centro'}),/^S.L. en el centro ·/);
});

test('reutiliza la variante de una carpeta y prioriza la grafía canónica aunque esté en otra página',async()=>{
 const llamadas=[];
 globalThis.fetch=async(url,opt={})=>{
  llamadas.push([url,opt.method]);
  assert.equal(opt.method,'GET');
  const params=new URL(url).searchParams;
  assert.match(params.get('q'),/^'padre' in parents/);
  const data=params.has('pageToken')
   ? {files:[{id:'correcta',name:'Uriel Del Amor Ayllón',createdTime:'2026-08-01'}]}
   : {files:[{id:'sin-acento',name:'URIEL DEL AMOR AYLLON',createdTime:'2025-01-01'}],nextPageToken:'2'};
  return {ok:true,json:async()=>data};
 };
 assert.equal(await carpetaDrive('t','Uriel Del Amor Ayllón','padre'),'correcta');
 assert.equal(llamadas.length,2);
});

test('renombrar registra la operación antes del PATCH y solo escribe name',async()=>{
 const calls=[];
 let meta={id:'pdf',name:'antes.jpg',parents:['archivo'],md5Checksum:'hash',size:'9'};
 globalThis.fetch=async(url,opt)=>{
  calls.push(opt.method);
  if(opt.method==='PATCH'){
   assert.deepEqual(JSON.parse(opt.body),{name:'despues.jpg'});
   assert.deepEqual([...new URL(url).searchParams.keys()],['fields']);
   meta={...meta,name:'despues.jpg'};
  }
  return {ok:true,json:async()=>({...meta})};
 };
 const dbRun=async(sql,args)=>{
  calls.push(sql.startsWith('INSERT')?'DIARIO':'VERIFICADO');
  const entrada=JSON.parse(args[sql.startsWith('INSERT')?1:0]);
  assert.equal(entrada.anterior,'antes.jpg');assert.equal(entrada.id,788);assert.equal(entrada.driveId,'pdf');
 };
 assert.equal(await renombrarArchivoDrive('t',{dbRun},{id:788,driveId:'pdf',anterior:'antes.jpg',nuevo:'despues.jpg'}),true);
 assert.deepEqual(calls,['GET','DIARIO','PATCH','GET','VERIFICADO']);
 await assert.rejects(renombrarArchivoDrive('t',{dbRun},{id:788,driveId:'pdf',anterior:'otro.jpg',nuevo:'tercero.jpg'}),/verificación previa/);
});

test('la planificación es de solo lectura, detecta enlaces compartidos y respeta recepciones reservadas',async()=>{
 const {prepararRenombradoDrive,aplicarRenombradoDrive}=await import('../../src/modules/facturas/renombrado-drive.js');
 const local='Blanes',empresa='Del Amor Uriel SLU';
 const f={id:788,empresa,local,fecha:'2026-11-27',tipo:'factura',numero_factura:'A/5',proveedor:'Proveedor S.A.',drive_url:'https://drive.google.com/file/d/valido/view'};
 const filas=[f,{...f,id:789,drive_url:'https://drive.google.com/file/d/protegido/view'},
  {...f,id:790,drive_url:'https://drive.google.com/file/d/duplicado/view'},
  {...f,id:791,drive_url:'https://drive.google.com/file/d/duplicado/view'},
  {...f,id:792,drive_url:null}];
 const deps={
  dbAll:async(sql)=>sql.includes('facturas_proveedor_alias')?[]:sql.includes('LIKE')?[f]:filas,
  dbGet:async(sql,args)=>sql.includes('FROM config')?{value:'contabilidad'}:
    sql.includes('facturas_recepciones')?(args[0]==='789'?{id:3025}:null):f,
  getToken:async()=> 't', bloquear:async(id,fn)=>fn(),
 };
 const operaciones=[];
 let meta={id:'valido',name:'antes.jpg',parents:['blanes'],md5Checksum:'huella',size:'9',capabilities:{canRename:true}};
 const folders={blanes:{name:'BLANES',parents:['nov']},nov:{name:'11 · Noviembre',parents:['anio']},
  anio:{name:'2026',parents:['empresa']},empresa:{name:empresa,parents:['contabilidad']}};
 globalThis.fetch=async(url,opt)=>{
  const id=new URL(url).pathname.split('/').at(-1);
  operaciones.push(opt.method+' '+id);
  if(opt.method==='PATCH')meta={...meta,name:JSON.parse(opt.body).name};
  return {ok:true,json:async()=>folders[id]?{id,mimeType:'application/vnd.google-apps.folder',...folders[id]}:{...meta}};
 };
 const plan=await prepararRenombradoDrive(deps);
 assert.deepEqual(plan.listos.map(r=>r.id),[788]);
 assert.deepEqual(plan.excluidos.map(r=>r.id),[789]);
 assert.deepEqual(plan.errores.map(r=>r.id),[790,791,792]);
 assert.equal(operaciones.every(op=>op.startsWith('GET')),true);
 const aplicar=await aplicarRenombradoDrive({...deps,dbRun:async(sql)=>operaciones.push(sql.startsWith('INSERT')?'DIARIO':'VERIFICADO')},{...plan,lote:'prueba'});
 assert.equal(aplicar.aplicados[0].estado,'renombrado');
 assert.deepEqual(aplicar.errores,[]);
 assert.deepEqual(operaciones.slice(-5),['GET valido','DIARIO','PATCH valido','GET valido','VERIFICADO']);
 assert.equal(meta.name,'Proveedor · 2026-11-27 · Factura · A-5 · Blanes · ID-788.jpg');
});
