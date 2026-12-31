import {SQL_CONEXIONES,avisosConexion} from '../fidelizacion/avisos-conexion.js';
import {WA_TURNO,avisoFreno} from '../messaging/turno-campanas.js';
import { aPosicionales } from '../db/posicionales.js';
import {getDashboard} from '../dashboard/dashboard.service.js';
import {avisosDatos} from '../rrhh/avisos-datos.js';
import {localCoincideConReview} from '../reviews/reviews.service.js';
import {leerCopias} from '../copias/servicio.js';
import {avisoCopias} from '../copias/reglas.js';
import {ABIERTOS} from '../mantenimiento/estados.js';

export async function cargarAvisosFuente(client,fuente,{locales=[],hoy,whatsappConnected,precios}){
 const all=async(s,p=[])=>(await client.query(s,p)).rows;
 if(fuente==='rrhh'){
  const rows=await all(`SELECT u.id,u.username,u.nombre,u.local,u.activo,u.fecha_baja,u.telefono,u.puesto,u.fecha_nac,u.email,u.dni,
  a.direccion,a.iban,a.tipo_jornada,a.tipo_contrato,a.talla_camiseta,a.talla_sudadera
  FROM users u LEFT JOIN rrhh_datos_alta a ON a.worker_id=u.id
  WHERE u.rol IN ('trabajador','encargado') AND (NULLIF(u.fecha_alta,'') IS NULL OR u.fecha_alta <= $1)
   AND (cardinality($2::text[])=0 OR u.local=ANY($2))`,[hoy,locales]);
  return avisosDatos(rows,{privado:true,hoy}).map(a=>({...a,sev:['telefono','dni','tipo_contrato','tipo_jornada'].includes(a.campo)?'imp':'info',detalle:a.titulo,titulo:`${a.nombre}: ${a.titulo.toLowerCase()}`}));
 }
 if(fuente==='candidaturas'){
  // No tienen local asignado: solo responsables con ámbito global.
  if(locales.length)return [];
  return (await all("SELECT id,nombre,creado_en FROM hr_applications WHERE estado='nuevo'"))
   .map(r=>({id:`candidatura:${r.id}`,documento_id:r.id,titulo:`Candidatura pendiente: ${r.nombre||'Sin nombre'}`,detalle:'Revisar candidatura',sev:'info',desde:r.creado_en}));
 }
 if(fuente==='cambios'){
  return (await all(`SELECT c.id,c.local,c.lunes,c.respondido_en,LEAST(c.pide_dia,c.con_dia) AS dia,a.nombre AS uno,b.nombre AS otro
    FROM hor_cambios_turno c JOIN users a ON a.id=c.pide_id JOIN users b ON b.id=c.con_id
    WHERE c.estado='aceptado' AND LEAST(c.pide_dia,c.con_dia)>$1 AND (cardinality($2::text[])=0 OR c.local=ANY($2))`,[hoy,locales]))
   .map(r=>({id:`cambio:${r.id}`,documento_id:r.id,local:r.local,lunes:r.lunes,sev:'imp',titulo:`${r.uno} y ${r.otro} se cambian el turno`,detalle:`Hay que aprobarlo antes del ${r.dia.slice(8)}/${r.dia.slice(5,7)}`,desde:r.respondido_en}));
 }
 if(fuente==='facturas'){
  const rows=await all(`SELECT id,proveedor,numero_factura,local,revisar,iva_estado,dup_estado FROM facturas
   WHERE (cardinality($1::text[])=0 OR local=ANY($1)) AND (
    (NULLIF(TRIM(COALESCE(revisar,'')),'') IS NOT NULL AND revisar NOT IN ('[]','null'))
    OR iva_estado='revisar' OR dup_estado='duda')`,[locales]);
  return rows.map(r=>({id:`factura:${r.id}`,duplicado:r.dup_estado==='duda',documento_id:r.id,local:r.local,sev:'imp',titulo:`${r.proveedor||'Factura'}${r.numero_factura?' · '+r.numero_factura:''}`,detalle:[r.dup_estado==='duda'?'Posible duplicado':null,r.iva_estado==='revisar'?'Revisar IVA':null,r.revisar&&r.revisar!=='[]'?'Comprobar lectura':null].filter(Boolean).join(' · ')}));
 }
 if(fuente==='pendientes'){
  if(locales.length)return [];
  return (await all('SELECT id,proveedor,numero_factura,creado_en FROM facturas_pendientes'))
   .map(r=>({id:`pendiente:${r.id}`,documento_id:r.id,sev:'imp',titulo:`Asignar documento de ${r.proveedor||'proveedor pendiente'}`,detalle:r.numero_factura||'Falta asignar empresa y local',desde:r.creado_en}));
 }
 // Compara todos los locales a la vez: solo para quien los lleva todos.
 if(fuente==='precios')return precios?await precios():[];
 if(fuente==='inventario'){
  return (await all(`SELECT local,max(corte) AS ultimo FROM inv_recuentos WHERE estado='cerrado' AND (cardinality($1::text[])=0 OR local=ANY($1))
    GROUP BY local HAVING max(corte)<to_char($2::date-7,'YYYY-MM-DD')`,[locales,hoy]))
   .map(r=>({id:`inventario:${r.local}:${r.ultimo}`,local:r.local,sev:'info',titulo:`Toca contar el inventario de ${r.local.replace(/^La Tapeta - /,'')}`,detalle:`El último fue el ${r.ultimo.slice(8)}/${r.ultimo.slice(5,7)}`}));
 }
 if(fuente==='mantenimiento'){
  return (await all(`SELECT id,local,titulo,creado_en,fecha_objetivo,
    COUNT(*) OVER(PARTITION BY local,titulo) AS repetidas FROM maintenance_issues
    WHERE estado=ANY($1) AND (cardinality($2::text[])=0 OR local=ANY($2))`,[ABIERTOS,locales]))
    .map(r=>({id:`mantenimiento:${r.id}`,documento_id:r.id,local:r.local,titulo:r.titulo,detalle:r.fecha_objetivo&&r.fecha_objetivo<hoy?'Plazo de resolución vencido':'Incidencia pendiente',vencida:Boolean(r.fecha_objetivo&&r.fecha_objetivo<hoy),sev:Number(r.repetidas)>=3?'crit':'imp',desde:r.creado_en}));
 }
 if(fuente==='reviews'){
  const rows=await all("SELECT id,author,rating,location_name,fecha,creado_en FROM google_reviews r WHERE COALESCE(google_reply,'')='' AND COALESCE(fecha,creado_en)>=COALESCE((SELECT MAX(cutoff) FROM reviews_repaso),'') AND NOT EXISTS(SELECT 1 FROM reviews_repaso_items i WHERE i.review_id=r.id AND i.state='omitir')");
  return rows.filter(r=>!locales.length||locales.some(l=>localCoincideConReview(l,r.location_name))).map(r=>({id:`review:${r.id}`,documento_id:r.id,titulo:`Reseña de ${r.rating??'—'}★ · ${r.author||'Cliente'}`,detalle:'Pendiente de responder',local:locales.find(l=>localCoincideConReview(l,r.location_name))||r.location_name,sev:Number(r.rating)>0&&Number(r.rating)<=2?'imp':'info',desde:r.fecha||r.creado_en}));
 }
 if(fuente==='clientes'){
  // Lo mismo que «Pendientes» de Conversaciones, sin leer todos los mensajes (esa lista tarda segundos y esto va cada minuto).
  return (await all(`WITH abiertas AS (
    SELECT a.jid,a.motivo,a.resumen,a.abierta_en AS desde FROM wa_atencion a
     WHERE a.estado IN ('pendiente','en_curso') AND (a.motivo<>'sin_respuesta' OR a.estado='en_curso')
    UNION ALL
    SELECT c.jid,COALESCE(c.pausa_motivo,'manual'),'',NULLIF(c.pausado_en::text,'')::timestamptz FROM wa_clientes c
     WHERE c.estado_ia='pausada' AND (COALESCE(c.pausado_por,'')<>'sara' OR c.pausa_motivo='pidio_persona')
   ), una AS (SELECT DISTINCT ON (jid) * FROM (SELECT COALESCE(b.telefono_jid,x.jid) AS jid,x.motivo,x.resumen,x.desde,b.nombre AS chat,COALESCE(b.interno,false) AS interno
     FROM abiertas x LEFT JOIN wa_bandeja_chats b ON b.jid=x.jid) t ORDER BY jid,(resumen<>'') DESC,desde)
   SELECT u.jid,u.motivo,u.resumen,u.desde,COALESCE(NULLIF(trim(l.nombre),''),NULLIF(trim(c.nombre),''),NULLIF(trim(u.chat),'')) AS nombre
   FROM una u LEFT JOIN wa_clientes c ON c.jid=u.jid
   LEFT JOIN LATERAL (SELECT concat_ws(' ',nombre,apellidos) AS nombre FROM leads WHERE u.jid LIKE '%@s.whatsapp.net' AND right(regexp_replace(telefono,'[^0-9]','','g'),9)=right(split_part(u.jid,'@',1),9) LIMIT 1) l ON true
   WHERE NOT u.interno AND u.jid ~ '^[0-9]+@(s[.]whatsapp[.]net|lid)$'
    AND NOT EXISTS (SELECT 1 FROM whatsapp_messages i WHERE i.jid=u.jid AND i.tipo='interno')`))
   .map(r=>{const queja=/^Queja de la visita/.test(r.resumen||'');
    return {id:`cliente:${r.jid}`,jid:r.jid,queja,sev:queja?'crit':'imp',titulo:r.nombre||(r.jid.endsWith('@lid')?'Cliente de WhatsApp':'+'+r.jid.split('@')[0]),
     detalle:String(r.resumen||(r.motivo==='pidio_persona'?'Ha pedido hablar con una persona':'')).slice(0,140),desde:r.desde};});
 }
 if(fuente==='dudas'){
  return (await all(`SELECT d.*,u.nombre,u.local FROM (SELECT DISTINCT ON (worker_id,tipo) id,worker_id,tipo,dicho,hasta,creado_en FROM rrhh_pendientes_dichos ORDER BY worker_id,tipo,id DESC) d
    JOIN users u ON u.id=d.worker_id WHERE d.dicho='no_se' AND d.hasta IS NULL AND COALESCE(u.activo,1)=1 AND (NULLIF(u.fecha_baja,'') IS NULL OR u.fecha_baja>=$1)
    AND CASE d.tipo WHEN 'horas' THEN NOT EXISTS(SELECT 1 FROM hor_contratos c WHERE c.worker_id=u.id AND (c.hasta IS NULL OR c.hasta>=$1))
      WHEN 'telefono' THEN COALESCE(u.telefono,'')='' WHEN 'nombre' THEN position(' ' in trim(COALESCE(u.nombre,'')))=0 ELSE TRUE END`,[hoy]))
   .map(r=>({id:`duda:${r.worker_id}:${r.tipo}`,local:r.local,sev:'imp',titulo:r.nombre,detalle:{sigue:'¿Trabaja ahora aquí?',horas:'Horas de contrato',telefono:'Móvil',nombre:'Nombre completo',inicio:'Primer día de trabajo'}[r.tipo]||'',desde:r.creado_en}));
 }
 if(fuente==='copias'){const a=avisoCopias(await leerCopias(client));return a?[a]:[];}
 if(fuente==='preguntas'){
  return (await all(`SELECT q.movimiento_id AS id,q.creado_en,m.concepto,m.importe::text AS importe,to_char(m.fecha,'DD/MM/YYYY') AS fecha
    FROM banco_preguntas q JOIN banco_movimientos m ON m.id=q.movimiento_id WHERE q.resuelta_en IS NULL AND NOT m.anulado`))
   .map(r=>({id:`pregunta:${r.id}`,sev:'imp',titulo:String(r.concepto||'Movimiento').slice(0,90),detalle:`${(Number(r.importe)/100).toLocaleString('es-ES',{minimumFractionDigits:2})} € · ${r.fecha}`,desde:r.creado_en}));
 }
 if(fuente==='fidelizacion'){
  const conexion=avisosConexion(await all(SQL_CONEXIONES,[locales]));
  const freno=locales.length?null:avisoFreno((await all('SELECT value FROM config WHERE key=$1',[WA_TURNO]))[0]?.value);
  return freno?[freno,...conexion]:conexion;
 }
 if(fuente==='riesgos'){
  // Conservar los riesgos críticos de negocio que ya detectaba el panel general.
  let fallo=false;
  const consultar=async(sql,params=[])=>{try{return await all(aPosicionales(sql),params);}catch(e){fallo=true;throw e;}};
  const d=await getDashboard({all:consultar,get:async(s,p)=>(await consultar(s,p))[0]},{now:hoy,whatsappConnected});
  if(fallo)throw Error('No se pudieron comprobar todos los riesgos');
  const texto=s=>String(s||'').replace(/<[^>]*>/g,'').replace(/&quot;/g,'"').replace(/&#39;/g,"'").replace(/&lt;/g,'<').replace(/&gt;/g,'>').replace(/&amp;/g,'&');
  return (d.preocupaciones||[]).filter(a=>a.sev==='crit'&&!['whatsapp','mantenimiento'].includes(a.go)).map(a=>({
   id:'riesgo:'+a.tipo+':'+a.titulo.replace(/\d+/g,'#'),titulo:texto(a.titulo),detalle:texto(a.decision||a.narrativa),sev:'crit',view:a.go==='marketing'?'reviews':a.go,
   departamento:a.go==='facturas'?'Contabilidad':a.go==='marketing'?'Marketing':'Dirección'
  }));
 }
 if(fuente==='whatsapp')return whatsappConnected?[]:[{id:'whatsapp:conexion',sev:'crit',titulo:'WhatsApp está desconectado',detalle:'Sara no puede recibir ni enviar mensajes. Revisa la conexión.'}];
 return [];
}
