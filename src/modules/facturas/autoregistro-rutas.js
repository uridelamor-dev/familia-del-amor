import {normNif} from './emisor.js';
import {leerReglasLocal, TITULARES_LOCALES} from './reglas-local-compra.js';
import {conciliarDocumentos} from './conciliar-decision.js';
import {tipoPorTitulo} from './tipo-documento.js';
import {referenciasAlbaranValidas} from './referencias-albaran.js';
import {decidirAutoRegistro, firmaPrevista, patronNumero, pendiente, protegida, planAlbaranesAuto, fechasAlbaranesImpresas} from './autoregistro.js';

const origenDato = r => r.contraste?.primera || r.datos;
const segundaLectura = r => r.contraste?.segunda || r.segunda;
const cifSql = campo => `regexp_replace(upper(COALESCE(${campo},'')),'[^A-Z0-9]','','g')`;
const diaMadrid = fecha => new Intl.DateTimeFormat('sv-SE',{timeZone:'Europe/Madrid'}).format(new Date(fecha));
export const AUTO_RECEPCIONES_ELEGIBLES = `id NOT IN (3147,3025) AND NOT EXISTS (
 SELECT 1 FROM facturas_recepciones p WHERE p.id IN (3147,3025) AND p.hash=r.hash)`;

export async function planRecepcionAuto(db,f,{ahora=new Date(),reservadaFactura='FALSE'}={}){
 const r=f.resultado||{}, primera=origenDato(r), segunda=segundaLectura(r);
 if(protegida(f.id)||(f.hash&&await db.get('SELECT 1 FROM facturas_recepciones WHERE id IN (3147,3025) AND hash=? LIMIT 1',[f.hash])))
  return pendiente('protegido');
 if(r.autoAnulado)return pendiente('lectura','Hay una decisión manual de deshacer el registro');
 if(r.borrador||r.esperaConfirmacion||r.nifProvisional||r.aprobacion||r.resolucion)
  return pendiente('lectura','Hay una decisión o un borrador de Contabilidad en curso');
 if(f.estado==='paginas')return pendiente('paginas');
 if(f.estado==='error' && !primera)return {accion:'reintentar',codigo:'lectura',motivo:'Reintentar la lectura guardada'};
 if(!f.original&&!f.tiene_original)return pendiente('sin_original');
 if(!primera || !segunda)return pendiente('lectura','Falta contrastar la lectura del original');
 // La memoria puede ayudar a cotejar; los datos de identidad vienen de la primera lectura literal.
 const datos={...r.datos,...Object.fromEntries(['proveedor','nif_proveedor','nif_receptor','titulo_documento','direccion_entrega','pedido_por','codigo_cliente']
  .map(k=>[k,primera[k]]))};
 datos.proveedor=primera.evidencia_emisor?.nombre_literal || datos.proveedor;
 datos.nif_proveedor=primera.evidencia_emisor?.nif_literal || datos.nif_proveedor;
 if(r.avisos?.some(a=>['nota_manuscrita','titulo_combinado'].includes(a.codigo))) {
  const aviso=r.avisos.find(a=>['nota_manuscrita','titulo_combinado'].includes(a.codigo));
  return pendiente('lectura',aviso.texto);
 }
 const nif=normNif(datos.nif_proveedor);
 const [maestro,reglas,reglasEntrega,historial]=nif?await Promise.all([
  db.get(`SELECT 1 FROM facturas_proveedor_alias WHERE ${cifSql('nif')}=?
    UNION ALL SELECT 1 FROM facturas_proveedor_fichas WHERE ${cifSql("datos->>'nif'")}=? LIMIT 1`,[nif,nif]),
  db.get("SELECT to_regclass('compras_reglas_aprendidas') AS tabla").then(r=>r?.tabla
   ?db.all('SELECT id,datos FROM compras_reglas_aprendidas WHERE nif=? AND retirado IS NULL ORDER BY id',[nif]):[]),
  leerReglasLocal(db.get),
  db.all(`SELECT f.id,f.numero_factura,f.tipo,f.local,f.empresa,f.total,${reservadaFactura} AS reservada,
    COALESCE(r.resultado->'datos'->>'nif_receptor',l.cif) AS receptor,r.resultado->'datos'->>'codigo_cliente' AS codigo
    FROM facturas f LEFT JOIN facturas_locales l ON l.local=f.local
    LEFT JOIN LATERAL(SELECT resultado FROM facturas_recepciones WHERE resultado->>'facturaId'=f.id::text ORDER BY id DESC LIMIT 1) r ON TRUE
    WHERE ${cifSql('f.nif')}=? AND COALESCE(f.dup_estado,'') NOT IN ('duplicado','duda')
    ORDER BY f.id DESC`,[nif])
 ]):[null,[],undefined,[]];
 const memoria=reglas.map(({id,datos})=>({...datos,id}));
 const fiables=historial.filter(h=>!h.reservada&&!protegida(h.id));
 const tipo=tipoPorTitulo(datos);
 const plan=decidirAutoRegistro({...f,datos,segunda,avisos:r.avisos,original:Boolean(f.original??f.tiene_original),
  creado:diaMadrid(f.creado)},{
   hoy:diaMadrid(ahora),maestro:!!maestro,reglasEntrega,reglas:memoria,historial:fiables,duplicados:historial.filter(h=>!protegida(h.id)),
   patrones:[...fiables.filter(h=>h.tipo===tipo).map(h=>patronNumero(h.numero_factura)),...memoria.filter(r=>r.tipo===tipo).map(r=>r.patron)]
 });
 if(plan.accion!=='registrar')return plan;
 const avisos=(r.avisos||[]).filter(a=>{
  const campo=a.campo||a.clave;
  if(campo==='fecha'||campo==='local')return false;
  return campo!=='tipo'||tipoPorTitulo(datos)===datos.tipo;
 });
 if(avisos.length)return {...pendiente('lectura',avisos[0].texto),campo:avisos[0].campo||avisos[0].clave};
 const referencias=referenciasAlbaranValidas(plan.datos.referencias_albaranes);
 if(plan.datos.tipo==='factura'&&(referencias.length||fechasAlbaranesImpresas(plan.datos).length)) {
  const cuenta=await db.get('SELECT empresa FROM facturas_locales WHERE local=?',[plan.local]);
  if(!cuenta)return pendiente('local','El local de entrega no tiene titular dado de alta');
  const albaranes=await db.all(`SELECT f.*,${reservadaFactura} AS reservada FROM facturas f WHERE f.local=? AND f.empresa=? AND f.tipo='albaran' AND ${cifSql('f.nif')}=?`,[plan.local,cuenta.empresa,nif]);
  const uniones=planAlbaranesAuto({...plan.datos,nif,local:plan.local,empresa:cuenta.empresa},albaranes.filter(a=>!protegida(a.id)));
  if(uniones?.accion==='revisar')return uniones;
  if(uniones)plan.albaranes=uniones;
 }
 return plan;
}

export async function planPendientesAuto(tx,{locales=[],bloquear=false,...opciones}={}){
  const fila=await tx.all(`SELECT r.id,r.hash,r.local,r.canal,r.nombre,r.mime,r.estado,r.creado,r.resultado,r.error, r.original IS NOT NULL AS tiene_original,r.xmin::text AS version
   FROM facturas_recepciones r WHERE estado IN ('revision','paginas','error') AND ${AUTO_RECEPCIONES_ELEGIBLES}
   ${locales.length?'AND r.local=ANY(?::text[])':''} ORDER BY id ${bloquear?'FOR UPDATE':''}`,locales.length?[locales]:[]);
  const casos=[];
  const porIdentidad=new Map();
  for(const f of fila){
   let p=await planRecepcionAuto(tx,f,opciones);
   if(p.local && locales.length&&!locales.includes(p.local))p=pendiente('local','El destino queda fuera de tus locales');
   const caso={id:f.id,version:f.version,nombre:f.nombre,mime:f.mime,...p};
   casos.push(caso);
   if(caso.accion==='registrar'){
    const d=caso.datos, clave=JSON.stringify([normNif(d.nif_proveedor),normNif(d.nif_receptor),caso.local,String(d.numero_factura).trim().toUpperCase(),d.total]);
    if(!porIdentidad.has(clave))porIdentidad.set(clave,[]);
    porIdentidad.get(clave).push(caso);
   }
  }
  for(const grupo of porIdentidad.values()){
   if(grupo.length<2)continue;
   grupo.sort((a,b)=>Number(b.mime==='application/pdf')-Number(a.mime==='application/pdf')||Number(a.id)-Number(b.id));
   for(const caso of grupo.slice(1))Object.assign(caso,{accion:'duplicado',codigo:'nif_numero_total',
    motivo:'Mismo emisor, número e importe que la recepción #'+grupo[0].id,recepcionOriginal:grupo[0].id});
  }
  const albaranes=new Map();
  for(const caso of casos.filter(f=>f.accion==='registrar'))for(const id of caso.albaranes?.ids||[]){
   if(!albaranes.has(id))albaranes.set(id,[]);
   albaranes.get(id).push(caso);
  }
  for(const grupo of albaranes.values())if(grupo.length>1)for(const caso of grupo)
   Object.assign(caso,pendiente('albaranes','El mismo albarán aparece citado en varias facturas pendientes'));
  return casos;
}

export function registrarAutoRegistro(app,{auth,db,transaccion,reservadaFactura,scope,actor,conBloqueo}){
 const opciones={reservadaFactura};
 const ruta='/api/facturas/auto-registro';
 const wrap=fn=>async(req,res,next)=>{
  try{await fn(req,res);}catch(e){if(e.status)return res.status(e.status).json({error:e.message});next(e);}
 };
 const revisar=(tx,req,bloquear=false)=>planPendientesAuto(tx,{...opciones,locales:scope(req),bloquear});
 const resumir=filas=>Object.fromEntries(['registrar','duplicado','descartar','reintentar','revisar'].map(accion=>[accion,filas.filter(f=>f.accion===accion).length]));
 app.get(ruta+'/vista-previa',auth,wrap(async(req,res)=>{
  const filas=await revisar(db,req);
  res.setHeader('Cache-Control','private, no-store');
  res.json({ok:true,huella:firmaPrevista(filas),resumen:resumir(filas),
   enlaces:filas.filter(f=>f.accion==='registrar').reduce((n,f)=>n+(f.albaranes?.ids.length||0),0),
   data:filas.map(({id,nombre,accion,motivo,local,compraId,albaranes})=>({id,nombre,accion,motivo,local,compraId,albaranes}))});
 }));
 app.post(ruta+'/aplicar',auth,wrap(async(req,res)=>{
  const resultado=await conBloqueo(()=>transaccion(async tx=>{
   const filas=await revisar(tx,req,true);
   if(req.body?.huella!==firmaPrevista(filas))return null;
   for(const f of filas){
    if(f.accion==='revisar') {
     if(f.codigo!=='protegido'&&f.campo)await tx.run(`UPDATE facturas_recepciones SET
       resultado=COALESCE(resultado,'{}'::jsonb)||?::jsonb WHERE id=? AND estado='revision'`,
      [JSON.stringify({autoRevision:{codigo:f.codigo,campo:f.campo,motivo:f.motivo}}),f.id]);
     continue;
    }
    const auto={accion:f.accion,codigo:f.codigo,motivo:f.motivo,autor:actor(req),fecha:new Date().toISOString(),
     compraId:f.compraId,local:f.local,albaranes:f.albaranes,recepcionOriginal:f.recepcionOriginal};
    const encolar=['registrar','reintentar'].includes(f.accion);
    await tx.run(`UPDATE facturas_recepciones SET estado=?,error=NULL,local=COALESCE(?,local),
      resultado=COALESCE(resultado,'{}'::jsonb)||?::jsonb,proximo=NOW(),${encolar?'intentos=0,':''} actualizado=NOW() WHERE id=?`,
     [encolar?'pendiente':f.accion==='duplicado'?'duplicado':'descartado',f.local??null,
      JSON.stringify({autoRegistro:auto,...(f.accion==='registrar'?{planAuto:{datos:f.datos,local:f.local}}:{})}),f.id]);
   }
   return resumir(filas);
  }));
  if(!resultado)return res.status(409).json({error:'Los documentos cambiaron. Abre otra vez la vista previa.'});
  res.json({ok:true,resumen:resultado});
 }));
 app.get(ruta+'/metricas',auth,wrap(async(req,res)=>{
  const locales=scope(req), filtro=locales.length?'AND local=ANY(?::text[])':'', params=locales.length?[locales]:[];
  const [semanas,causas,recientes]=await Promise.all([
   db.all(`SELECT date_trunc('week',creado AT TIME ZONE 'Europe/Madrid')::date::text AS semana,
     count(*) FILTER(WHERE estado='registrado')::int AS registrados,
     count(*) FILTER(WHERE estado='registrado' AND resultado->'autoRegistro'->>'accion'='registrar')::int AS automaticos
     FROM facturas_recepciones WHERE creado>=NOW()-INTERVAL '8 weeks' AND id NOT IN(3147,3025) ${filtro} GROUP BY 1 ORDER BY 1 DESC`,params),
   db.all(`SELECT COALESCE(resultado->'autoRevision'->>'motivo',resultado->'avisos'->0->>'texto',CASE WHEN estado='error' THEN 'Lectura fallida' ELSE 'Revisión de páginas' END) AS causa,
     count(*)::int AS total FROM facturas_recepciones WHERE estado IN('revision','paginas','error')
     AND creado>=NOW()-INTERVAL '7 days' AND id NOT IN(3147,3025) ${filtro} GROUP BY 1 ORDER BY total DESC,causa LIMIT 5`,params),
   db.all(`SELECT id,estado,resultado->'autoRegistro'->>'motivo' AS motivo,resultado->>'facturaId' AS compra
     FROM facturas_recepciones WHERE estado IN('registrado','duplicado','descartado') AND resultado->'autoRegistro' IS NOT NULL
     AND id NOT IN(3147,3025) ${filtro} ORDER BY actualizado DESC LIMIT 20`,params)
  ]);
  res.json({ok:true,semanas,causas,recientes});
 }));
 app.post(ruta+'/:id/deshacer',auth,wrap(async(req,res)=>{
  const id=req.params.id, locales=scope(req);
  if(!/^\d+$/.test(id)||protegida(id))return res.status(404).json({error:'Documento no disponible'});
  const resultado=await transaccion(async tx=>{
   const f=await tx.get(`SELECT r.* FROM facturas_recepciones r WHERE id=? AND ${AUTO_RECEPCIONES_ELEGIBLES} FOR UPDATE`,[id]);
   if(!f?.resultado?.autoRegistro||['pendiente','leyendo','revision'].includes(f.estado)||!f.original||locales.length&&!locales.includes(f.local))
    return 'El documento no está disponible para deshacer.';
   const compra=Number(f.resultado.facturaId);
   if(compra){
    const c=await tx.get(`SELECT f.*,${reservadaFactura} AS reservada FROM facturas f WHERE id=? FOR UPDATE`,[compra]);
    const hayVinculos=await tx.get(`SELECT 1 FROM facturas WHERE factura_mensual_id=? OR conciliado_con=? UNION ALL
      SELECT 1 FROM banco_conciliaciones WHERE factura_id=? LIMIT 1`,[compra,String(compra),compra]);
    if(!c||c.reservada||(locales.length&&!locales.includes(c.local))||c.pagado||c.factura_mensual_id)
     return 'La compra ya tiene pagos o queda fuera de tus locales.';
    if(c.conciliado_con){
     const albaranes=await tx.all("SELECT id FROM facturas WHERE tipo='albaran' AND conciliado_con=? ORDER BY id",[String(compra)]);
     const previstos=f.resultado.autoRegistro.albaranes?.ids||[];
     if(!albaranes.length||albaranes.length!==previstos.length||albaranes.some(a=>!previstos.some(id=>String(id)===String(a.id))))
      return 'Los vínculos de esta compra han cambiado. Revísalos antes de deshacer.';
     const pagos=await tx.get('SELECT 1 FROM banco_conciliaciones WHERE factura_id=? LIMIT 1',[compra]);
     if(pagos)return 'La compra ya tiene conciliación bancaria.';
     await conciliarDocumentos({transaccion:fn=>fn(tx),puedeAcceder:local=>!locales.length||locales.includes(local),
      autor:actor(req),ahora:()=>new Date().toISOString(),
      comprobarReservadas:async(db,ids)=>!!await db.get(`SELECT 1 FROM facturas f WHERE id=ANY(?) AND ${reservadaFactura} LIMIT 1`,[ids])},
     compra,[],{anteriores:albaranes.map(a=>Number(a.id))});
    }else if(hayVinculos)return 'La compra ya tiene pagos o vínculos. Revísala antes de deshacer.';
    await tx.run("UPDATE facturas SET dup_estado='duplicado',sheet_synced=0 WHERE id=?",[compra]);
   }
   const {autoRegistro,planAuto,...previo}=f.resultado;
   await tx.run(`UPDATE facturas_recepciones SET estado='revision',resultado=?::jsonb,actualizado=NOW() WHERE id=?`,
    [JSON.stringify({...previo,autoAnulado:{...autoRegistro,compra,autorAnulacion:actor(req),fechaAnulacion:new Date().toISOString()},
     autoRevision:pendiente('lectura','Registro automático deshecho. Abre el original para decidir.')}),id]);
   return null;
  });
  if(resultado)return res.status(409).json({error:resultado});
  res.json({ok:true});
 }));
 app.get(ruta+'/reglas',auth,wrap(async(req,res)=>{
  res.json({ok:true,data:await db.all('SELECT id,nif,datos,autor,creado FROM compras_reglas_aprendidas WHERE retirado IS NULL ORDER BY id DESC')});
 }));
 app.put(ruta+'/reglas/:id',auth,wrap(async(req,res)=>{
  if(scope(req).length)return res.status(403).json({error:'Editar reglas compartidas requiere acceso a todos los locales'});
  const {local,receptor,codigo,direccion,tipo,patron,ivas}=req.body||{};
  if(!TITULARES_LOCALES[receptor]?.includes(local)||!['albaran','factura','ticket','otro','abono'].includes(tipo)
    ||typeof patron!=='string'||!patron.includes('#')||patron.length>100||!/^[A-Z# ./_:-]+$/.test(patron)
    ||!Array.isArray(ivas)||ivas.some(v=>!Number.isFinite(v)||v<0||v>100)
    ||[codigo,direccion].some(v=>typeof v!=='string'||v.length>150))return res.status(400).json({error:'Comprueba el local, el tipo, el patrón y los tipos de IVA'});
  const id=await transaccion(async tx=>{
   const antes=await tx.run('UPDATE compras_reglas_aprendidas SET retirado=NOW() WHERE id=? AND retirado IS NULL RETURNING nif',[req.params.id]);
   if(!antes)return null;
   return tx.run('INSERT INTO compras_reglas_aprendidas(nif,datos,autor) VALUES (?,?::jsonb,?) RETURNING id',
    [antes.nif,JSON.stringify({local,receptor,codigo,direccion,tipo,patron,ivas}),actor(req)]);
  });
  if(!id)return res.status(409).json({error:'La regla ha cambiado'});
  res.json({ok:true,id:id.id});
 }));
 app.delete(ruta+'/reglas/:id',auth,wrap(async(req,res)=>{
  if(scope(req).length)return res.status(403).json({error:'Borrar reglas compartidas requiere acceso a todos los locales'});
  const fila=await db.run('UPDATE compras_reglas_aprendidas SET retirado=NOW() WHERE id=? AND retirado IS NULL RETURNING id',[req.params.id]);
  if(!fila)return res.status(409).json({error:'La regla ha cambiado'});
  res.json({ok:true});
 }));
}

export async function guardarReglaRecepcion(db,{datos,local,autor,id}){
 if(protegida(id))return;
 const receptor=normNif(datos.nif_receptor), nif=normNif(datos.nif_proveedor);
 if(!nif||TITULARES_LOCALES[nif]||!TITULARES_LOCALES[receptor]?.includes(local))return;
 const regla={local,receptor,tipo:datos.tipo,codigo:String(datos.codigo_cliente||''),direccion:String(datos.direccion_entrega||''),
  patron:patronNumero(datos.numero_factura),ivas:[...new Set((datos.iva_desglose||[]).map(r=>Number(r.tipo)))],recepcionId:id};
 if(!regla.patron.includes('#'))return;
 const json=JSON.stringify(regla);
 await db.run(`INSERT INTO compras_reglas_aprendidas(nif,datos,autor)
  SELECT ?,?::jsonb,? WHERE NOT EXISTS(SELECT 1 FROM compras_reglas_aprendidas WHERE datos=?::jsonb)`,[nif,json,autor,json]);
}
