import { albaranParaFactura, cotejarNumeros, facturaVinculable } from './albaranes-vinculos.js';
const fallo=(status,mensaje)=>{throw Object.assign(new Error(mensaje),{status});};

/** Relación bilateral y auditoría en una sola transacción; nunca vincula propuestas sola. */
export async function conciliarDocumentos({transaccion,puedeAcceder,autor,ahora,comprobarReservadas, candidatasExactas, programarSheets = true},facturaId,albaranes, { anteriores, quitar, agregar } = {}) {
 const id=Number(facturaId);
 if(!Number.isSafeInteger(id)||id<=0)fallo(400,'Factura no válida.');
 if(!candidatasExactas && (!Array.isArray(albaranes)||albaranes.length>200||albaranes.some(v=>!['number','string'].includes(typeof v)||!Number.isSafeInteger(Number(v))||Number(v)<=0)))fallo(400,'Selecciona albaranes válidos.');
 let ids=[...new Set((albaranes || []).map(Number))];
 let diferencia;
 return transaccion(async db=>{
  const f=await db.get('SELECT * FROM facturas WHERE id=? FOR UPDATE',[id]);
  if(!f)fallo(404,'Factura no encontrada');
  if(!puedeAcceder(f.local))fallo(403,'Sin acceso');
  if(!candidatasExactas && (f.tipo || "factura") !== "factura")fallo(400,"Solo una factura puede agrupar albaranes.");
  if(!facturaVinculable(f)) {
   if(candidatasExactas)return {ok:true, vinculados:0};
   fallo(409,'La factura no está disponible para vincular albaranes.');
  }
  if(await comprobarReservadas?.(db,[id])) {
   if(candidatasExactas)return {ok:true, vinculados:0};
   fallo(404,'La factura no está disponible.');
  }
  if(candidatasExactas){
   const candidata = await candidatasExactas(db,f);
   const { filas, descartados, referencias } = candidata;
   diferencia=candidata.diferencia;
   ids=cotejarNumeros(referencias == null ? f : {...f,referencias_albaranes:referencias},filas,descartados).coincidencias.filter(a=>!a.conciliado_con).map(a=>a.id);
   if(!ids.length)return {ok:true, vinculados:0};
  }
  // Bloquear también los antiguos: reemplazar o deshacer no debe dejar vínculos a medias.
  const filas=await db.all("SELECT * FROM facturas WHERE id=ANY(?) OR (tipo='albaran' AND conciliado_con=?) ORDER BY id FOR UPDATE",[quitar==null?ids:[quitar],String(id)]);
  const actuales=filas.filter(a=>a.tipo==='albaran' && String(a.conciliado_con)===String(id)).map(a=>Number(a.id));
  if(anteriores && (anteriores.length!==actuales.length || actuales.some(a=>!anteriores.includes(a))))
   fallo(409,'Han cambiado los vínculos. Vuelve a abrir la factura.');
  if(quitar!=null && !actuales.includes(quitar))fallo(409,'El vínculo ya ha cambiado. Vuelve a abrir el albarán.');
  if(quitar!=null)ids=actuales.filter(a=>a!==quitar);
  if(candidatasExactas || agregar)ids=[...new Set([...actuales,...ids])];
  if(ids.length>200)fallo(409,'La factura supera el límite de albaranes por vínculo.');
  if(await comprobarReservadas?.(db,[id,...filas.map(a=>a.id)]))fallo(404,'Alguno de los documentos no está disponible.');
  if(filas.some(a=>!puedeAcceder(a.local)))fallo(403,'Sin acceso a uno de los albaranes vinculados.');
  for(const aid of ids){
   const a=filas.find(row=>Number(row.id)===aid);
   if(!a)fallo(404,'Uno de los albaranes ya no existe. Actualiza la lista.');
   if(!puedeAcceder(a.local))fallo(403,'Sin acceso a uno de los albaranes.');
   if(a.dup_estado==='duda' && String(a.conciliado_con)!==String(id))fallo(409,'Un albarán está pendiente de revisar como duplicado.');
   if(a.tipo!=='albaran')fallo(400,'Solo se pueden vincular documentos de tipo albarán.');
   if(!actuales.includes(aid) && !albaranParaFactura(f,a,{permitirSinNif:!candidatasExactas}))
    fallo(400,'Comprueba el proveedor, el local, el titular y si es un albarán de devolución.');
   if(a.conciliado_con!=null&&String(a.conciliado_con)!==String(id))fallo(409,'Un albarán ya está conciliado con otra factura. Actualiza la lista.');
  }
  const fecha=ahora();
  await db.run('UPDATE facturas SET conciliado_con=NULL WHERE tipo=\'albaran\' AND conciliado_con=? AND NOT (id=ANY(?))',[String(id),ids]);
  await db.run('UPDATE facturas SET conciliado_con=?,conciliado_por=?,conciliado_en=? WHERE id=?',[ids.length?JSON.stringify(ids):null,ids.length?autor:null,ids.length?fecha:null,id]);
  if(ids.length)await db.run('UPDATE facturas SET conciliado_con=? WHERE id=ANY(?)',[String(id),ids]);
  await db.run('INSERT INTO fic_auditoria (entidad,entidad_id,accion,local,worker_id,autor,detalle,creado_en) VALUES (?,?,?,?,?,?,?,?)',['facturas',id,candidatasExactas?'conciliada_por_referencia':ids.length?'conciliada':'conciliacion_deshecha',f.local||null,null,autor,ids.length?JSON.stringify({albaranes:ids,antes:actuales,total:f.total,diferencia}):null,fecha]);
  if(programarSheets) await db.run('INSERT INTO config (key,value) VALUES (?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value',['facturas_anuales_reintentar',String(Date.now())]);
  return {ok:true,mensaje:ids.length?`${ids.length} albarán(es) vinculados.`:'Vinculación deshecha.'};
 });
}
