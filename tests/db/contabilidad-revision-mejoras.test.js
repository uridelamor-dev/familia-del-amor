import {reabrirHistoricoModificado} from '../../src/modules/facturas/avisos-memoria.js';
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {conEsquema,disponible,motivoSalto} from '../helpers/pgtmp.js';
import {prepararUnionGrupo,ejecutarUnionGrupo} from '../../src/modules/facturas/unir-proveedores-grupo.js';
import {resolverDuplicado} from '../../src/modules/facturas/duplicados-decision.js';
import {filtroRevision} from '../../src/modules/facturas/ambito-revision.js';
import {claveProveedor} from '../../src/modules/facturas/categorias.js';
import {FICHA_COMERCIAL_SCHEMA} from '../../src/modules/facturas/ficha-comercial.js';
import {DRIVE_SYNC_SCHEMA} from '../../src/modules/facturas/drive-sync.js';
const setup=async()=>{const db=await conEsquema();const q=(sql,p=[])=>{const ordered=[];sql=sql.replace(/\$(\d+)/g,(_,n)=>{ordered.push(p[Number(n)-1]);return '?';});return db.raw(sql,ordered);};
 await q(`CREATE TABLE facturas(id SERIAL PRIMARY KEY,proveedor TEXT,nif TEXT,total NUMERIC,sheet_synced INT DEFAULT 1,local TEXT,empresa TEXT,fecha TEXT,numero_factura TEXT,drive_url TEXT,tipo TEXT);
 CREATE TABLE facturas_pendientes(id SERIAL PRIMARY KEY,proveedor TEXT,nif TEXT,total NUMERIC);
 CREATE TABLE config(key TEXT PRIMARY KEY,value TEXT);
 CREATE TABLE facturas_proveedor_cats(prov_clave TEXT,proveedor TEXT,categoria TEXT,subcategoria TEXT,creado_en TEXT,PRIMARY KEY(prov_clave,categoria,subcategoria));
 CREATE TABLE facturas_pago_reglas(prov_clave TEXT,proveedor TEXT,empresa TEXT,modo TEXT,dias INT,dia_pago INT,meses_despues INT,domiciliado INT,actualizado_por TEXT,actualizado_en TEXT,PRIMARY KEY(prov_clave,empresa));
 CREATE TABLE facturas_proveedor_pago(prov_clave TEXT PRIMARY KEY,proveedor TEXT,modo TEXT,dias INT,dia_pago INT,meses_despues INT,domiciliado INT,actualizado_por TEXT,actualizado_en TEXT);
 CREATE TABLE facturas_proveedor_alias(clave TEXT PRIMARY KEY,nif TEXT,proveedor TEXT,autor TEXT,creado_en TEXT);
 CREATE TABLE inv_proveedores(id SERIAL PRIMARY KEY,factura_proveedor TEXT);
 CREATE TABLE inv_productos(id SERIAL PRIMARY KEY,proveedor_id INT);
 CREATE TABLE facturas_locales(local TEXT,empresa TEXT,cif TEXT,local_contable TEXT);
 CREATE TABLE inv_sesiones(id SERIAL PRIMARY KEY,proveedor_id INT);
 CREATE TABLE inv_pedidos(id SERIAL PRIMARY KEY,proveedor_id INT);
 `+FICHA_COMERCIAL_SCHEMA+';'+DRIVE_SYNC_SCHEMA);
return {db,q};};
test('Unión múltiple conserva documentos, elecciones y proveedores ajenos',async t=>{
 if(!await disponible())return t.skip(motivoSalto());const {db,q}=await setup();
 try{
 const nombres=['Proveedor A','Proveedor B','Proveedor C'];
 for(const [i,n] of [...nombres,'Ajeno'].entries()){
  await q('INSERT INTO facturas(proveedor,nif,total,local,empresa) VALUES($1,$2,$3,$4,$5)',[n,'B12345678',i+10,'Lloret','Empresa A']);
  await q('INSERT INTO facturas_proveedor_fichas(clave,datos) VALUES($1,$2::jsonb)',[claveProveedor(n),JSON.stringify({direccion:'Calle '+i,telefono_comercial:'tel'+i})]);
 }
 let p=await prepararUnionGrupo(q,nombres);
 assert.equal(p.facturas,3);assert.equal(p.faltan.length,3);
 const elecciones={nombre:nombres[1],'ficha:direccion':nombres[2],'ficha:telefono_comercial':nombres[0]};
 await q('BEGIN');await assert.rejects(()=>ejecutarUnionGrupo(q,{nombres,revision:p.revision,elecciones:{}},'test'),/Elige/);await q('ROLLBACK');
 await q('UPDATE facturas SET total=50 WHERE proveedor=$1',[nombres[0]]);
 await q('BEGIN');await assert.rejects(()=>ejecutarUnionGrupo(q,{nombres,revision:p.revision,elecciones},'test'),/cambiado/);await q('ROLLBACK');
 p=await prepararUnionGrupo(q,nombres);
 await q('BEGIN');await ejecutarUnionGrupo(q,{nombres,revision:p.revision,elecciones},'test');await q('COMMIT');
 const fs=(await q('SELECT * FROM facturas ORDER BY id')).rows;
 assert.equal(fs.length,4);assert.deepEqual(fs.map(f=>f.proveedor),[nombres[1],nombres[1],nombres[1],'Ajeno']);
 assert.deepEqual(fs.map(f=>Number(f.total)),[50,11,12,13]);
 assert.ok(fs.slice(0,3).every(f=>f.sheet_synced===0));assert.equal(fs[3].sheet_synced,1);
 const ficha=(await q('SELECT datos FROM facturas_proveedor_fichas WHERE clave=$1',[claveProveedor(nombres[1])])).rows[0].datos;
 assert.equal(ficha.direccion,'Calle 2');assert.equal(ficha.telefono_comercial,'tel0');
 assert.equal((await q('SELECT count(*)::int n FROM facturas_proveedor_fichas')).rows[0].n,2);
 await assert.rejects(()=>prepararUnionGrupo(q,['Ajeno','Ajeno']),/equivalentes/);
 }finally{await db.fin();}
});
test('Duplicados: no se aparta una factura conciliada con el banco ni con albaranes enlazados',async t=>{
 if(!await disponible())return t.skip(motivoSalto());const {db,q}=await setup();
 try{
  await q('ALTER TABLE facturas ADD COLUMN IF NOT EXISTS dup_de INT,ADD COLUMN IF NOT EXISTS dup_estado TEXT,ADD COLUMN IF NOT EXISTS dup_resuelto_por TEXT,ADD COLUMN IF NOT EXISTS dup_resuelto_en TEXT,ADD COLUMN IF NOT EXISTS conciliado_con TEXT');
  await q('CREATE TABLE IF NOT EXISTS banco_conciliaciones(factura_id INT PRIMARY KEY, movimiento_id INT)');
  const a=(await q("INSERT INTO facturas(proveedor,total,local) VALUES('A',100,'Lloret') RETURNING id")).rows[0].id;
  const b=(await q("INSERT INTO facturas(proveedor,total,local,dup_estado,dup_de) VALUES('A',100,'Lloret','duda',$1) RETURNING id",[a])).rows[0].id;
  await q('INSERT INTO banco_conciliaciones VALUES($1,7)',[a]);
  await q('BEGIN');
  await assert.rejects(()=>resolverDuplicado(q,{id:b,accion:'conservar_nueva',autor:'test',locales:['Lloret']}),/conciliada con un cargo del banco/);
  await q('ROLLBACK');
  // Conservar la anterior (la conciliada) sí se puede.
  await q('BEGIN');await resolverDuplicado(q,{id:b,accion:'duplicada',autor:'test',locales:['Lloret']});await q('COMMIT');
 }finally{await db.fin();}
});

test('Duplicados: elegir anterior, nueva o ambas sin perder originales; scope y doble clic',async t=>{
 if(!await disponible())return t.skip(motivoSalto());const {db,q}=await setup();
 try{
 await q('ALTER TABLE facturas ADD dup_de INT,ADD dup_estado TEXT,ADD dup_resuelto_por TEXT,ADD dup_resuelto_en TEXT');
 await q('ALTER TABLE facturas ADD COLUMN IF NOT EXISTS conciliado_con TEXT');
 await q('CREATE TABLE IF NOT EXISTS banco_conciliaciones(factura_id INT PRIMARY KEY, movimiento_id INT)');
 for(const accion of ['duplicada','conservar_nueva','distinta']){
  const a=(await q("INSERT INTO facturas(proveedor,total,local,drive_url) VALUES('A',100,'Lloret','original.pdf') RETURNING id")).rows[0].id;
  const b=(await q("INSERT INTO facturas(proveedor,total,local,drive_url,dup_estado,dup_de) VALUES('A',101,'Lloret','nueva.pdf','duda',$1) RETURNING id",[a])).rows[0].id;
  await q('BEGIN');await assert.rejects(()=>resolverDuplicado(q,{id:b,accion,autor:'test',locales:['Girona']}),/Sin acceso/);await q('ROLLBACK');
  await q('BEGIN');await resolverDuplicado(q,{id:b,accion,autor:'test',locales:['Lloret']});await q('COMMIT');
  const rows=(await q('SELECT * FROM facturas WHERE id=ANY($1::int[]) ORDER BY id',[[a,b]])).rows;
  assert.deepEqual(rows.map(r=>r.drive_url),['original.pdf','nueva.pdf']);
  const total=rows.filter(r=>r.dup_estado!=='duda').reduce((s,r)=>s+Number(r.total),0);
  assert.equal(total,{duplicada:100,conservar_nueva:101,distinta:201}[accion]);
  assert.equal(rows.filter(r=>r.dup_estado==='duda'&&!r.dup_resuelto_en).length,0);
  await q('BEGIN');await assert.rejects(()=>resolverDuplicado(q,{id:b,accion,autor:'test'}),/resuelta/);await q('ROLLBACK');
 }
 }finally{await db.fin();}
});
test('Filtros SQL combinan empresa y locales sin mezclar ámbitos',async t=>{
 if(!await disponible())return t.skip(motivoSalto());const db=await conEsquema();
 try{
 await db.raw('CREATE TABLE docs(id INT,local TEXT,empresa TEXT)');
 await db.raw("INSERT INTO docs VALUES(1,'Lloret','A'),(2,'Girona','A'),(3,'Lloret','B'),(4,NULL,'A')");
 for(const [locales,empresa,esperados] of [[['Lloret'],'A',[1]],[['Lloret','Girona'],'A',[1,2]],[[],'B',[3]],[[],'',[1,2,3,4]]]){
  const f=filtroRevision({locales,empresa});const rs=await db.all('SELECT id FROM docs WHERE 1=1'+f.sql+' ORDER BY id',f.params);assert.deepEqual(rs.map(r=>r.id),esperados);
 }
 }finally{await db.fin();}
});

test('Rutas de avisos ejecutan SQL real y filtran empresa/local actuales',async t=>{
 if(!await disponible())return t.skip(motivoSalto());
 const {readFileSync}=await import('node:fs'),{runInNewContext}=await import('node:vm');
 const {aliasConMaestro}=await import('../../src/modules/facturas/proveedor-fiscal.js');
 const {nifValido,normNif}=await import('../../src/modules/facturas/emisor.js');
 const {nifTitularAuto}=await import('../../src/modules/facturas/autoregistro-identidad.js');
 const server=readFileSync(new URL('../../server.js',import.meta.url),'utf8');
 const db=await conEsquema();
 try{
 await db.raw(`CREATE TABLE facturas(id INT,local TEXT,empresa TEXT,proveedor TEXT,nif TEXT,total NUMERIC,dup_estado TEXT);
 CREATE TABLE facturas_pendientes(id INT,empresa_detectada TEXT);
 CREATE TABLE facturas_recepciones(id INT,local TEXT,resultado JSONB);
 CREATE TABLE facturas_locales(cif TEXT);
 CREATE TABLE facturas_repaso_documentos(origen TEXT,documento_id INT,guardado JSONB,estado TEXT,resultado JSONB,prioridad INT,revision_humana JSONB);
 CREATE TABLE facturas_repaso_unico(id INT,fase TEXT);
 CREATE TABLE facturas_repaso_decisiones(id INT,despues JSONB);
 INSERT INTO facturas VALUES(1,'Lloret','A','Uno','B12345678',100,NULL),(2,'Girona','A','Dos','B12345678',200,NULL),(3,'Lloret','B','Tres','B12345678',300,NULL);
 INSERT INTO facturas_repaso_documentos SELECT 'factura',id,'{"local":"Obsoleto"}','revisar',NULL,1,NULL FROM facturas;`);
 const invoke=async(path,query)=>{
  let handler,out;
  const marker=server.includes(`app.get('${path}'`)?`app.get('${path}'`:`app.get("${path}"`;
  const a=server.indexOf(marker),b=server.indexOf('\n});',a)+4;
  assert.ok(a>=0);
  runInNewContext(server.slice(a,b),{app:{get:(_p,_a,h)=>handler=h},requireAuth:()=>()=>{},filtroRevision,localesScope:r=>r.query.locales?.split(',')||[],dbAll:db.all,dbGet:db.get,dbRun:db.run,reabrirHistoricoModificado,gruposDuplicados:filas=>filas,claveProveedor,aliasConMaestro,nifValido,normNif,nifTitularAuto,console});
  await handler({query,user:{rol:'contabilidad'}},{json:j=>out=j,status:()=>({json:j=>{throw Error(JSON.stringify(j));}})},e=>{throw e;});return out;
 };
 const r=await invoke('/api/facturas/repaso-unico/resultados',{empresa:'A',locales:'Lloret'});
 assert.deepEqual(r.data.map(r=>Number(r.documento_id)),[1],'usa el local actual, no la instantánea antigua');
 await db.run(`UPDATE facturas_repaso_documentos SET revision_humana='{"autor":"Silvia"}' WHERE documento_id=1`);
 assert.deepEqual((await invoke('/api/facturas/repaso-unico/resultados',{empresa:'A',locales:'Lloret'})).data,[],'la revisión resuelta desaparece de pendientes');
 assert.deepEqual((await invoke('/api/facturas/repaso-unico/resultados',{empresa:'A',locales:'Lloret',resueltas:'1'})).data.map(r=>Number(r.documento_id)),[1],'se conserva en resueltas');
 const proveedores=await invoke('/api/facturas/proveedores-duplicados',{empresa:'A',locales:'Lloret'});
 assert.deepEqual(proveedores.grupos.map(p=>p.proveedor),['Uno']);
 }finally{await db.fin();}
});

test('Unir proveedores con CIF distintos se rechaza: elegir un CIF no puede tapar a otra empresa',async t=>{
 // Regla vigente (sustituye a «elegir el CIF al unir»): si los documentos traen CIF distintos,
 // primero se corrige el emisor en los originales. Unir no reescribe la identidad fiscal.
 if(!await disponible())return t.skip(motivoSalto());const {db,q}=await setup();
 try{
 const nombres=['Primero','Segundo'];
 await q("INSERT INTO facturas(proveedor,nif,total) VALUES('Primero','B12345678',10),('Segundo','B87654321',20)");
 const p=await prepararUnionGrupo(q,nombres);
 await q('BEGIN');
 await assert.rejects(()=>ejecutarUnionGrupo(q,{nombres,revision:p.revision,elecciones:{nombre:'Segundo',nif:'B87654321'}},'Silvia'),/CIF diferentes/);
 await q('ROLLBACK');
 assert.deepEqual((await q('SELECT nif FROM facturas ORDER BY id')).rows.map(r=>r.nif),['B12345678','B87654321'],'los originales no se tocan');
 }finally{await db.fin();}
});


test('contraste de líneas del histórico respeta los locales y cuenta los originales sin texto',async t=>{
 if(!await disponible())return t.skip(motivoSalto());
 const {readFileSync}=await import('node:fs'),{runInNewContext}=await import('node:vm');
 const {ES_MERCANCIA_SQL}=await import('../../src/modules/facturas/catalogo-precios.js');
 const fuente=readFileSync(new URL('../../server.js',import.meta.url),'utf8');
 const inicio=fuente.indexOf("app.get('/api/facturas/productos/contrastar-historico'");
 const fin=fuente.indexOf("\n});",inicio)+4;
 const db=await conEsquema();
 try{
  await db.raw(`CREATE TABLE facturas(id INT, proveedor TEXT, numero_factura TEXT, local TEXT,dup_estado TEXT);
   CREATE TABLE facturas_recepciones(id INT,resultado JSONB,mime TEXT,original BYTEA);
   CREATE TABLE factura_lineas(id INT,factura_id INT,orden INT,descripcion TEXT,catalogo JSONB);
   INSERT INTO facturas VALUES(1,'Tallatemps','A1','Lloret',NULL),(2,'Otro','A2','Girona',NULL),(3025,'Reservada','R','Lloret',NULL);
   INSERT INTO factura_lineas VALUES(10,1,1,'Cebolla',NULL),(11,2,1,'Naranja',NULL),(12,3025,1,'Reservada',NULL);
   INSERT INTO facturas_recepciones VALUES(5,'{"facturaId":1}','image/jpeg',convert_to('foto','UTF8'));`);
  let handler,salida;
  runInNewContext(fuente.slice(inicio,fin),{app:{get:(_ruta,_auth,fn)=>handler=fn},requireAuth:()=>null,
   localesScope:()=>['Lloret'],dbAll:db.all,ES_MERCANCIA_SQL,RESERVADA_CONCILIACION:'FALSE'});
  await handler({query:{}},{setHeader(){},json:r=>salida=r},e=>{throw e;});
  assert.equal(salida.comprobadas,0);
  assert.equal(salida.sinTexto,1);
  assert.equal(salida.incidencias.length,0);
  assert.equal(salida.siguiente,null);
 }finally{await db.fin();}
});


test('herencia por NIF usa fichas verificadas, no altera pagos y deja historial reversible',async t=>{
 if(!await disponible())return t.skip(motivoSalto());
 const {planCategoriasPorNif,aplicarCategoriasPorNif,deshacerCategoriasPorNif}=await import('../../src/modules/facturas/categorias-por-nif.js');
 const {leerPagoLocalAcordado}=await import('../../src/modules/facturas/pago-local.js');
 const db=await conEsquema();
 try{
  await db.raw(`CREATE TABLE config(key TEXT PRIMARY KEY,value TEXT);
   CREATE TABLE facturas_locales(cif TEXT);
   CREATE TABLE facturas_proveedor_fichas(clave TEXT PRIMARY KEY,datos JSONB);
   CREATE TABLE facturas_proveedor_cats(prov_clave TEXT,proveedor TEXT,categoria TEXT,subcategoria TEXT,
    creado_en TEXT,herencia_nif TEXT,PRIMARY KEY(prov_clave,categoria,subcategoria));
   INSERT INTO facturas_proveedor_fichas VALUES
    ('origen','{"nif":"B08716300","razon_social":"Origen"}'),('destino','{"nif":"ESB08716300","razon_social":"Destino"}'),
    ('otra','{"nif":"A17371758"}'),('ya elegida','{"nif":"B08716300"}'),('propia','{"nif":"46535781L"}'),
    ('propia copia','{"nif":"46535781L"}');
   INSERT INTO facturas_proveedor_cats(prov_clave,proveedor,categoria,subcategoria) VALUES
    ('origen','Origen','Alquileres',''),('ya elegida','Ya elegida','Alquileres',''),('propia','Propia','Bebidas','');`);
  const compra={proveedor:'Destino',empresa:'Del Amor Uriel',fecha:'2026-12-05'};
  const pago=await leerPagoLocalAcordado(db.get,compra);
  const plan=await planCategoriasPorNif(db,{clave:'origen'});
  assert.deepEqual(plan.map(f=>f.clave),['destino']);
  assert.equal((await db.get("SELECT COUNT(*)::int AS n FROM facturas_proveedor_cats WHERE prov_clave='destino'")).n,0);
  const aplicado=await aplicarCategoriasPorNif(db,plan,'Silvia');
  assert.equal(aplicado.total,1);
  assert.deepEqual(await leerPagoLocalAcordado(db.get,compra),pago);
  assert.deepEqual(await planCategoriasPorNif(db),[]);
  const log=await db.get('SELECT value FROM config WHERE key=?',['compras_categorias_por_nif:'+aplicado.id]);
  assert.equal(JSON.parse(log.value).autor,'Silvia');
  assert.equal(await deshacerCategoriasPorNif(db,aplicado.id,'Dirección'),true);
  assert.deepEqual(await planCategoriasPorNif(db),[]);
  assert.equal((await db.get("SELECT COUNT(*)::int AS n FROM facturas_proveedor_cats WHERE prov_clave='destino'")).n,0);
  await db.run("UPDATE facturas_proveedor_cats SET categoria='Bebidas' WHERE prov_clave='ya elegida'");
  await db.run(`INSERT INTO facturas_proveedor_fichas VALUES ('otra copia','{"nif":"B08716300"}')`);
  assert.deepEqual(await planCategoriasPorNif(db),[]);
 }finally{await db.fin();}
});

test('Eurocompte hereda categoría si el NIF de Compras es único y no es propio',async t=>{
 if(!await disponible())return t.skip(motivoSalto());
 const {planCategoriasPorNif}=await import('../../src/modules/facturas/categorias-por-nif.js');
 const db=await conEsquema();
 try{
  await db.raw(`CREATE TABLE config(key TEXT PRIMARY KEY,value TEXT);
   CREATE TABLE facturas_locales(cif TEXT);
   CREATE TABLE facturas(id INT,proveedor TEXT,nif TEXT,dup_estado TEXT);
   CREATE TABLE facturas_proveedor_fichas(clave TEXT PRIMARY KEY,datos JSONB);
   CREATE TABLE facturas_proveedor_cats(prov_clave TEXT,categoria TEXT,subcategoria TEXT,herencia_nif TEXT);
   INSERT INTO facturas_proveedor_fichas VALUES
    ('assessoria eurocompte','{"nif":"B17972860","razon_social":"ASSESSORIA EUROCOMPTE"}');
   INSERT INTO facturas_proveedor_cats VALUES ('assessoria eurocompte','Alquileres','',NULL);
   INSERT INTO facturas VALUES
    (4796,'EUROCOMPTE LLORET','B17972860',NULL),(4971,'EUROCOMPTE LLORET','B17972860','duplicado');`);
  const plan=await planCategoriasPorNif(db);
  assert.deepEqual(plan.map(f=>[f.proveedor,f.origen,f.nif]),[['EUROCOMPTE LLORET','ASSESSORIA EUROCOMPTE','B17972860']]);
  await db.raw("INSERT INTO facturas VALUES (5400,'EUROCOMPTE LLORET','A17371758',NULL)");
  assert.deepEqual(await planCategoriasPorNif(db),[]);
 }finally{await db.fin();}
});

test('la corrección de SALVI quita solo el NIF de Mateu, audita y permite deshacer',async t=>{
 if(!await disponible())return t.skip(motivoSalto());
 const {randomUUID}=await import('node:crypto');
 const {readFileSync}=await import('node:fs'),{runInNewContext}=await import('node:vm');
 const {normNif}=await import('../../src/modules/facturas/emisor.js');
 const {CORRECCIONES_MAESTRO}=await import('../../src/modules/facturas/proveedor-fiscal.js');
 const fuente=readFileSync(new URL('../../server.js',import.meta.url),'utf8');
 const inicio=fuente.indexOf("app.post('/api/facturas/maestro/salvi-nif'");
 const fin=fuente.indexOf("\n});",inicio)+4;
 const db=await conEsquema();
 try{
  await db.raw(`CREATE TABLE config(key TEXT PRIMARY KEY,value TEXT);
    CREATE TABLE facturas_proveedor_fichas(clave TEXT,version INT,datos JSONB,actualizado TIMESTAMPTZ);
    CREATE TABLE facturas_proveedor_alias(clave TEXT,nif TEXT,autor TEXT,creado_en TEXT);
    INSERT INTO facturas_proveedor_fichas VALUES
      ('salvi',3,'{"nif":"46535781L","notas":"conservar"}',NOW()),
      ('papeles salvi',1,'{"nif":"A08766974"}',NOW()),('ajena',2,'{"nif":"46535781L"}',NOW());
    INSERT INTO facturas_proveedor_alias VALUES ('salvi','46535781L','anterior','2026-12-13');`);
  let handler;
  runInNewContext(fuente.slice(inicio,fin),{app:{post:(_r,_a,fn)=>handler=fn},requireAuth:()=>null,
   contabilidadGlobal:()=>true,transaccionPaginas:fn=>fn(db),CORRECCIONES_MAESTRO,claveProveedor,normNif,crypto:{randomUUID}});
  const llamar=async body=>{
   let salida,code=200;
   await handler({body,user:{username:'Silvia'}},{status(n){code=n;return this;},json(v){salida=v;}},e=>{throw e;});
   return {code,...salida};
  };
  assert.equal((await llamar({})).code,409);
  const r=await llamar({confirmado:true});
  assert.equal(r.total,2);
  assert.deepEqual((await db.get("SELECT datos FROM facturas_proveedor_fichas WHERE clave='salvi'")).datos,{nif:'',notas:'conservar'});
  assert.equal((await db.get("SELECT datos->>'nif' AS nif FROM facturas_proveedor_fichas WHERE clave='papeles salvi'")).nif,'A08766974');
  assert.equal((await db.get("SELECT datos->>'nif' AS nif FROM facturas_proveedor_fichas WHERE clave='ajena'")).nif,'46535781L');
  assert.equal((await db.get("SELECT nif FROM facturas_proveedor_alias WHERE clave='salvi'")).nif,null);
  assert.equal(JSON.parse((await db.get("SELECT value FROM config")).value).autor,'Silvia');
  assert.equal((await llamar({deshacer:r.id})).deshecho,true);
  assert.equal((await db.get("SELECT nif FROM facturas_proveedor_alias WHERE clave='salvi'")).nif,'46535781L');
 }finally{await db.fin();}
});
