import {mandaEnContabilidad} from '../usuarios/contabilidad-global.js';
import {lecturaRecepcionAgotada} from './error-recepcion.js';
import {randomUUID} from 'node:crypto';
import { aplicarEvidenciaCompra, avisosEvidenciaCabecera, claseNoCompra } from './evidencia-cabecera.js';
import { aliasConMaestro, ALIAS_FICHA_SQL } from './proveedor-fiscal.js';
import {EMPRESA_EVENTOS,reglaImputacion,planRepartoCompra} from './imputacion-compras.js';
import {claveProveedor} from './categorias.js';
import {compararConConfirmada,localSeguro,marcasDelMaestro,motivoParaMirar,prepararLecturas} from './entrada-sola.js';
import {normNif,nifValido} from './emisor.js';
import {leerReglasLocal, entregaDeLecturas, recuperarEntregaPdf, proponerLocalCompra, TITULARES_LOCALES} from './reglas-local-compra.js';
import {conciliarDocumentos} from './conciliar-decision.js';
import {tipoPorTitulo} from './tipo-documento.js';
import {referenciasAlbaranValidas} from './referencias-albaran.js';
import {admiteTitularPorEntrega, cuadraFiscalAutomatico, decidirAutoRegistro, firmaPrevista, patronNumero, pendiente, protegida, planAlbaranesAuto, fechasAlbaranesImpresas} from './autoregistro.js';

import {contextoIdentidadAuto,emisorEurocompteEventos,emisorEurocompteVerificado,identificarAuto,inferirTitularSinNif} from './autoregistro-identidad.js';

async function leerIdentidadAuto(db){
 const [fichas,nuestras,eventos,aliasFichas]=await Promise.all([
  db.all(`SELECT proveedor,nif FROM facturas_proveedor_alias WHERE nif IS NOT NULL
    AND (clave NOT LIKE 'revision-nif-%' OR clave LIKE 'revision-nif-confirmado-%')
    UNION SELECT COALESCE(NULLIF(datos->>'razon_social',''),NULLIF(datos->>'proveedor',''),NULLIF(datos->>'nombre',''),clave),datos->>'nif' FROM facturas_proveedor_fichas
      WHERE datos->>'nif' IS NOT NULL`),
  db.all('SELECT DISTINCT empresa FROM facturas_locales WHERE empresa IS NOT NULL'),
  db.get("SELECT to_regclass('compras_otras_empresas') AS tabla").then(t=>t?.tabla
    ?db.get("SELECT nif FROM compras_otras_empresas WHERE clave='viva-la-pepa'"):null),
  db.all(ALIAS_FICHA_SQL),
 ]);
 const contexto=contextoIdentidadAuto(fichas,nuestras,eventos,[...aliasConMaestro(fichas),...aliasFichas]);
 return {...contexto,marcas:marcasDelMaestro(contexto.maestro)};
}

import {cotejarNumeros} from './albaranes-vinculos.js';

const origenDato = r => r.contraste?.primera || r.datos;
const segundaLectura = r => r.contraste?.segunda || r.segunda;
const cifSql = campo => `regexp_replace(upper(COALESCE(${campo},'')),'[^A-Z0-9]','','g')`;
const importesFiscales=['base_imponible','cuota_iva','porcentaje_iva','recargo_equivalencia','retencion','otros_cargos','total'];
const camposContrastados=new Set([...importesFiscales,'numero_factura','iva_desglose']);
function cabeceraContrastada(primera,segunda,tercera){
 if(!tercera)return null;
 const fiable=d=>d.numero_factura&&d.evidencia_total?.importe_texto&&d.cobertura?.documento_completo!==false
  && !['ilegible','recortada'].includes(d.calidad_imagen) && cuadraFiscalAutomatico(d)
  && !avisosEvidenciaCabecera({...d,_exigirEvidenciaCabecera:true}).some(a=>a.campo==='total');
 const firma=d=>JSON.stringify([d.tipo,d.numero_factura,...importesFiscales.map(k=>d[k]??null),d.iva_desglose||[]]);
 if(!fiable(tercera))return null;
 return [primera,segunda].find(d=>fiable(d)&&firma(d)===firma(tercera))||null;
}
const esAvisoDetalle = a => /^(?:lineas?|detalle|unidades|productos)(?:$|[_ -])/i.test(a.campo||a.clave||'');
const diaMadrid = fecha => new Intl.DateTimeFormat('sv-SE',{timeZone:'Europe/Madrid'}).format(new Date(fecha));
export const AUTO_RECEPCIONES_ELEGIBLES = `id NOT IN (3147,3025) AND NOT EXISTS (
 SELECT 1 FROM facturas_recepciones p WHERE p.id IN (3147,3025) AND p.hash=r.hash)`;

const claveAjustesTrabajador='compras_registro_trabajador';
export async function ajustesRegistroTrabajador(db){
 const fila=await db.get('SELECT value FROM config WHERE key=?',[claveAjustesTrabajador]);
 if(!fila)return {activo:true,maximo:30,amplio:false};
 try{
  const {activo,maximo,amplio}=JSON.parse(fila.value);
  if(typeof activo==='boolean'&&Number.isInteger(maximo)&&maximo>=1&&maximo<=500)return {activo,maximo,amplio:amplio===true};
 }catch{}
 return {activo:false,maximo:30,amplio:false};
}

// El trabajador de recepciones mantiene el bloqueo compartido hasta guardar su resultado.
// Reservar antes de escribir conserva el tope incluso si la aplicación se detiene entre ambas operaciones.
export async function reservarRegistroTrabajador(db,id,ahora=new Date()){
 if(protegida(id))return 'No se puede registrar esta recepción automáticamente.';
 const {activo,maximo}=await ajustesRegistroTrabajador(db);
 if(!activo)return 'El registro automático está desactivado.';
 const prefijo='compras_registro_cupo:'+diaMadrid(ahora)+':';
 const clave=prefijo+id;
 if(await db.get('SELECT 1 FROM config WHERE key=?',[clave]))return null;
 const usados=await db.get('SELECT COUNT(*)::int AS total FROM config WHERE key LIKE ?',[prefijo+'%']);
 if(usados.total>=maximo)return 'Se alcanzó el límite diario de registro automático.';
 await db.run('INSERT INTO config(key,value) VALUES (?,?) ON CONFLICT(key) DO NOTHING',[clave,ahora.toISOString()]);
 return null;
}

export function registroSeguroTrabajador(plan,{primera,segunda,maestro,reglasEntrega,recibida,imputacion,posibleDuplicado=false}){
 if(plan.accion!=='registrar'||plan.eventos||plan.comun||plan.imputacion||imputacion?.modo==='comun'||
    posibleDuplicado||!maestro||plan.altaProveedor||plan.sinNif||plan.albaranes?.referenciaConDiferencia)return false;
 const d=plan.datos;
 if(!primera||!segunda||[d,primera,segunda].some(x=>x.total==null||x.total===''||!Number.isFinite(Number(x.total))))return false;
 const nif=d.nif_receptor;
 if(!nif||normNif(primera.nif_receptor)!==nif||normNif(segunda.nif_receptor)!==nif||
    !nifValido(d.nif_proveedor)||normNif(primera.evidencia_emisor?.nif_literal||primera.nif_proveedor)!==d.nif_proveedor||
    normNif(segunda.evidencia_emisor?.nif_literal||segunda.nif_proveedor)!==d.nif_proveedor)return false;
 const limite=new Date(recibida);
 limite.setUTCMonth(limite.getUTCMonth()-6);
 if(![primera.fecha,segunda.fecha].every(f=>/^\d{4}-\d{2}-\d{2}$/.test(f||'')&&Date.parse(f)>=+limite&&f===d.fecha))return false;
 const destinos=[primera,segunda].map(lectura=>proponerLocalCompra({nif_receptor:nif,direccion_entrega:lectura.direccion_entrega},reglasEntrega));
 return destinos.every(p=>p?.local===plan.local)&&cuadraFiscalAutomatico(d);
}

export async function planRecepcionAuto(db,f,{ahora=new Date(),reservadaFactura='FALSE',identidades,amplio,excluir,sinRegla}={}){
 const r=f.resultado||{}, primeraOriginal=origenDato(r), segundaOriginal=segundaLectura(r);
 if(protegida(f.id)||(f.hash&&await db.get('SELECT 1 FROM facturas_recepciones WHERE id IN (3147,3025) AND hash=? LIMIT 1',[f.hash])))
  return pendiente('protegido');
 if(r.autoAnulado)return pendiente('lectura','Hay una decisión manual de deshacer el registro');
 if(r.esperaConfirmacion||r.nifProvisional||r.aprobacion||r.resolucion)
  return pendiente('lectura','Hay una decisión de Contabilidad en curso');
 if(f.estado==='paginas')return pendiente('paginas');
 if(!f.original&&!f.tiene_original)return pendiente('sin_original');
 if(f.estado==='error' && !primeraOriginal)return lecturaRecepcionAgotada(r,f.intentos,f.error)
  ?pendiente('foto','Pide una copia legible del original')
  :{accion:'reintentar',codigo:'lectura',motivo:'Reintentar la lectura guardada'};
 if(!primeraOriginal || !segundaOriginal)return pendiente('lectura','Falta contrastar la lectura del original');
 // «Casi todas solas» viene apagado: se enciende en Ajustes después de mirar el ensayo.
 if(amplio==null)amplio=(await ajustesRegistroTrabajador(db)).amplio;
 let primera=aplicarEvidenciaCompra(primeraOriginal);
 let segunda=aplicarEvidenciaCompra(segundaOriginal);
 const clase=claseNoCompra(primera);
 if(clase && clase===claseNoCompra(segunda) && !r.avisos?.some(a=>['paginas_ausentes','varias_facturas'].includes(a.codigo)))
  return {accion:'descartar',codigo:'informativo',motivo:clase,datos:{...primera,_claseNoCompra:clase}};
 let tercera=r.contraste?.tercera&&aplicarEvidenciaCompra(r.contraste.tercera);
 let contexto=identidades||await leerIdentidadAuto(db);
 const sinArreglar=primera;
 let notas=[];
 if(amplio)({primera,segunda,tercera,contexto,notas}=prepararLecturas({primera,segunda,tercera,contexto,recibida:diaMadrid(f.creado)}));
 const cabecera=cabeceraContrastada(primera,segunda,tercera);
 const datos=aplicarEvidenciaCompra({...primera,...r.datos,...Object.fromEntries(['titulo_documento','direccion_entrega','pedido_por','codigo_cliente']
  .filter(k=>primera[k]!=null&&primera[k]!=='').map(k=>[k,primera[k]]))});
 // Lo arreglado manda sobre la lectura guardada; lo que no se ha tocado queda como estaba.
 if(primera!==sinArreglar)for(const k of ['proveedor','nif_proveedor','evidencia_emisor','fecha','base_imponible','cuota_iva','porcentaje_iva','iva_desglose'])
  if(JSON.stringify(primera[k])!==JSON.stringify(sinArreglar[k]))datos[k]=primera[k];
 if(cabecera){
  for(const campo of camposContrastados)datos[campo]=cabecera[campo]??null;
  datos.evidencia_total=cabecera.evidencia_total;
 }
 const entrega=entregaDeLecturas(primera,segunda,tercera,r.datos);
 if(entrega)datos.direccion_entrega=entrega;
 const lecturas=[primera,segunda,r.datos,r.contraste?.tercera];
 const verificado=emisorEurocompteVerificado(f.id,lecturas)||emisorEurocompteEventos(f.id,lecturas);
 const eventos=verificado?.nif_receptor===contexto.nifEventos
  ? {nif:contexto.nifEventos,nombre:EMPRESA_EVENTOS} : null;
 const identidad=verificado
  ? {proveedor:verificado.proveedor,nif:verificado.nif_proveedor,receptor:verificado.nif_receptor,maestro:true,eventos}
  : identificarAuto(primera,segunda,contexto,[r.contraste?.tercera,r.datos].find(d=>
     /eurocompte/i.test(d?.evidencia_emisor?.nombre_literal||d?.proveedor||'') && normNif(d?.evidencia_emisor?.nif_literal||d?.nif_proveedor)==='B17972860')||r.datos);
 const nif=identidad.nif;
 const [ficha,reglasEntrega]=await Promise.all([
  db.get('SELECT datos FROM facturas_proveedor_fichas WHERE clave=?',[claveProveedor(identidad.proveedor)]),
  leerReglasLocal(db.get)
 ]);
 const sinNifAcreditado=!nif&&!identidad.corrupcionEmisor
  &&primera.evidencia_emisor?.nif_literal===null&&segunda.evidencia_emisor?.nif_literal===null
  &&primera.calidad_imagen==='legible'&&segunda.calidad_imagen==='legible';
 const tipo=tipoPorTitulo(datos);
 const titular=identidad.receptor||(admiteTitularPorEntrega(tipo)&&!identidad.receptorConflictivo
  ?inferirTitularSinNif(datos,f.canal,f.local,reglasEntrega):'');
 const recuperada=!entrega?await recuperarEntregaPdf(db,f,titular,reglasEntrega):null;
 if(recuperada?.entrega)datos.direccion_entrega=recuperada.entrega;
 if(recuperada?.avisoTitular)return pendiente('receptor',recuperada.avisoTitular);
 const localImpreso=datos.direccion_entrega?proponerLocalCompra({...datos,nif_receptor:titular},reglasEntrega):null;
 const imputacion=reglaImputacion({ficha:ficha?.datos,nif,titular});
 const [maestro,reglas,historial]=await Promise.all([
  nif?db.get(`SELECT 1 FROM facturas_proveedor_alias WHERE ${cifSql('nif')}=?
    UNION ALL SELECT 1 FROM facturas_proveedor_fichas WHERE ${cifSql("datos->>'nif'")}=? LIMIT 1`,[nif,nif]):null,
  db.get("SELECT to_regclass('compras_reglas_aprendidas') AS tabla").then(r=>r?.tabla
   ?db.all('SELECT id,datos FROM compras_reglas_aprendidas WHERE nif=? AND retirado IS NULL ORDER BY id',[nif]):[]),
  db.all(`SELECT f.id,f.numero_factura,f.fecha,f.tipo,f.local,f.empresa,f.total,f.dup_estado,${reservadaFactura} AS reservada,
    COALESCE(NULLIF(r.resultado->'datos'->>'nif_receptor',''),l.cif) AS receptor,r.resultado->'datos'->>'codigo_cliente' AS codigo
    FROM facturas f LEFT JOIN facturas_locales l ON l.local=f.local
    LEFT JOIN LATERAL(SELECT resultado FROM facturas_recepciones WHERE resultado->>'facturaId'=f.id::text ORDER BY id DESC LIMIT 1) r ON TRUE
    WHERE (${cifSql('f.nif')}=? AND ?<>'' OR ${cifSql('f.nif')}='' AND LOWER(TRIM(f.proveedor))=LOWER(TRIM(?)))
    AND COALESCE(f.dup_estado,'') NOT IN ('duplicado','duplicada','informativa') ${excluir?'AND f.id<>'+Number(excluir):''}
    ORDER BY f.id DESC`,[nif,nif,identidad.proveedor||''])
 ]);
 const memoria=reglas.map(({id,datos})=>({...datos,id})).filter(x=>!sinRegla||String(x.recepcionId)!==String(sinRegla));
 const fiables=historial.filter(h=>!h.reservada&&!protegida(h.id)&&h.dup_estado!=='duda');
 const altaProveedor=Boolean((!maestro&&!identidad.maestro&&nif&&identidad.alta)||sinNifAcreditado);
 const plan=decidirAutoRegistro({...f,datos,segunda:cabecera?{...cabecera,fecha:segunda.fecha,proveedor:segunda.proveedor}:segunda,avisos:r.avisos,original:Boolean(f.original??f.tiene_original),
  creado:diaMadrid(f.creado)},{
   hoy:diaMadrid(ahora),identidad,maestro:!!maestro,altaProveedor,sinNifAcreditado,imputacion,reglasEntrega,amplio,
   reglas:memoria,historial:fiables,duplicados:fiables,
   patrones:[...fiables.filter(h=>h.tipo===tipo).map(h=>patronNumero(h.numero_factura)),...memoria.filter(r=>r.tipo===tipo).map(r=>r.patron)]
 });
 if(plan.codigo==='venta_propia' && ['4795','5163','4796','4971'].includes(String(f.id)))
  return pendiente('emisor','Comprueba el nombre de Eurocompte en el original.');
 if(datos.direccion_entrega){
  plan.direccionEntrega=datos.direccion_entrega;
  if(localImpreso?.local&&localImpreso.local===plan.local)plan.motivoLocal=localImpreso.motivo;
 }
 const faltaEntrega=recuperada?.legible&&!datos.direccion_entrega&&TITULARES_LOCALES[titular]?.length>1;
 if(faltaEntrega&&(plan.codigo==='local'||plan.accion==='registrar'&&!(amplio&&localSeguro(plan.reglaLocal))))
  return {...pendiente('local','El original no indica dirección de entrega'),identidadLote:plan.identidadLote};
 if(plan.accion!=='registrar')return plan;
 // Las dos lecturas dicen lo mismo y las cuentas salen: un aviso sobre cómo se llama el total o el título ya no aporta nada.
 const igualYCuadra=amplio&&cuadraFiscalAutomatico(plan.datos)&&cuadraFiscalAutomatico({...segunda,tipo:plan.datos.tipo})&&Number(plan.datos.total)===Number(segunda.total);
 const avisos=(r.avisos||[]).filter(a=>{
  const campo=a.campo||a.clave;
  if(igualYCuadra&&(['total','base_imponible','cuota_iva','porcentaje_iva','iva_desglose'].includes(campo)||campo==='titulo_documento'&&tipoPorTitulo(primera)===tipoPorTitulo(segunda)))return false;
  if(['nota_manuscrita','titulo_combinado'].includes(a.codigo))return true;
  if(campo==='fecha'||campo==='local'||campo==='numero_factura')return false;
  if(esAvisoDetalle(a))return false;
  if(cabecera&&camposContrastados.has(campo)&&(a.codigo==='fiscal'||/lecturas|evidencia del total|importe literal/i.test(a.texto||'')))return false;
  if(['nif_proveedor','proveedor','emisor'].includes(campo)&&(identidad.maestro||maestro||altaProveedor))return false;
  if(['nif_receptor','receptor','empresa'].includes(campo)&&plan.datos.nif_receptor)return false;
  return campo!=='tipo'||tipoPorTitulo(datos)===datos.tipo;
 });
 if(cabecera)plan.motivo+=' · número y cuadro fiscal confirmados en dos lecturas del original';
 if(avisos.length)return {...pendiente('lectura',avisos[0].texto),campo:avisos[0].campo||avisos[0].clave,
  identidadLote:plan.identidadLote,local:plan.local,motivoLocal:plan.motivoLocal,direccionEntrega:plan.direccionEntrega};
 const detalle=(r.avisos||[]).find(esAvisoDetalle);
 if(detalle)plan.datos._detallePorRevisar=String(detalle.texto||'Comprueba el detalle impreso.').slice(0,350);
 if(plan.comun){
  const resuelto=await planRepartoCompra(db,{d:plan.datos,regla:imputacion});
  if(!resuelto)return pendiente('reparto');
  plan.imputacion=resuelto;
  plan.motivo+=' · reparto '+(resuelto.criterio==='ventas'?'por ventas de '+resuelto.mes:'a partes iguales');
 }
 if(plan.eventos)return plan;
 const numeroComparable=v=>String(v||'').toUpperCase().replace(/[^A-Z0-9]/g,'');
 const posibleDuplicado=historial.some(h=>numeroComparable(h.numero_factura)===numeroComparable(plan.datos.numero_factura));
 plan.trabajadorSeguro=registroSeguroTrabajador(plan,{primera,segunda,maestro:!!maestro&&identidad.maestro,
  reglasEntrega,recibida:diaMadrid(f.creado),imputacion,posibleDuplicado});
 if(notas.length)plan.motivo+=' · '+notas.join(' · ');
 const referencias=referenciasAlbaranValidas(plan.datos.referencias_albaranes);
 if(plan.datos.tipo==='factura'&&(referencias.length||fechasAlbaranesImpresas(plan.datos).length)) {
  const cuenta=await db.get('SELECT empresa FROM facturas_locales WHERE local=?',[plan.local]);
  if(!cuenta)return pendiente('local','El local de entrega no tiene titular dado de alta');
  const albaranes=await db.all(`SELECT f.*,${reservadaFactura} AS reservada FROM facturas f WHERE f.local=? AND f.empresa=? AND f.tipo='albaran' AND ${cifSql('f.nif')}=?`,[plan.local,cuenta.empresa,nif]);
  const uniones=planAlbaranesAuto({...plan.datos,nif,local:plan.local,empresa:cuenta.empresa},albaranes.filter(a=>!protegida(a.id)),new Set(),{admitirFaltantes:true});
  if(uniones?.accion==='revisar'){
   const exactas=cotejarNumeros({...plan.datos,nif,local:plan.local,empresa:cuenta.empresa},albaranes.filter(a=>!protegida(a.id)));
   plan.trabajadorSeguro=false;
   plan.albaranes={ids:exactas.coincidencias.map(a=>a.id),referenciaConDiferencia:true};
   plan.motivo+=' · revisa la diferencia entre factura y entregas';
  } else if(uniones){
   plan.albaranes=uniones;
   if(uniones.faltantes?.length)plan.motivo+=' · quedan '+uniones.faltantes.length+' albaranes por llegar';
  }
 }
 if(amplio){
  plan.paraMirar=motivoParaMirar(plan,{primera,segunda,tercera,maestro:!!maestro&&identidad.maestro,posibleDuplicado,historial:fiables,cuadra:cuadraFiscalAutomatico});
  plan.trabajadorSeguro=!plan.paraMirar;
 }
 return plan;
}

export async function planPendientesAuto(tx,{locales=[],bloquear=false,...opciones}={}){
  const fila=await tx.all(`SELECT r.id,r.hash,r.local,r.canal,r.nombre,r.mime,r.estado,r.intentos,r.creado,r.resultado,r.error, r.original IS NOT NULL AS tiene_original,r.xmin::text AS version
   FROM facturas_recepciones r WHERE estado IN ('revision','paginas','error') AND ${AUTO_RECEPCIONES_ELEGIBLES}
   ${locales.length?'AND r.local=ANY(?::text[])':''} ORDER BY id ${bloquear?'FOR UPDATE':''}`,locales.length?[locales]:[]);
  const identidades=await leerIdentidadAuto(tx);
  if(opciones.amplio==null)opciones.amplio=(await ajustesRegistroTrabajador(tx)).amplio;
  const casos=[];
  const porIdentidad=new Map();
  for(const f of fila){
   let p=await planRecepcionAuto(tx,f,{...opciones,identidades});
   if(p.local && locales.length&&!locales.includes(p.local))p=pendiente('local','El destino queda fuera de tus locales');
   const caso={id:f.id,version:f.version,nombre:f.nombre,mime:f.mime,...p};
   casos.push(caso);
   if(caso.identidadLote&&['registrar','revisar'].includes(caso.accion)){
    const clave=caso.identidadLote;
    if(!porIdentidad.has(clave))porIdentidad.set(clave,[]);
    porIdentidad.get(clave).push(caso);
   }
  }
  for(const grupo of porIdentidad.values()){
   if(grupo.length<2)continue;
   grupo.sort((a,b)=>Number(b.accion==='registrar')-Number(a.accion==='registrar')
    ||Number(b.mime==='application/pdf')-Number(a.mime==='application/pdf')||Number(a.id)-Number(b.id));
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
 const resumir=filas=>({
  ...Object.fromEntries(['registrar','duplicado','descartar','reintentar','provisional','revisar'].map(accion=>[accion,filas.filter(f=>f.accion===accion).length])),
  repartir:filas.filter(f=>f.accion==='registrar'&&f.imputacion).length,
  eventos:filas.filter(f=>f.accion==='registrar'&&f.eventos).length,
 });
 app.get(ruta+'/vista-previa',auth,wrap(async(req,res)=>{
  const filas=await revisar(db,req);
  res.setHeader('Cache-Control','private, no-store');
  const motivos=new Map();
  for(const f of filas){
   const clave=JSON.stringify([f.accion,f.motivo]);
   if(!motivos.has(clave))motivos.set(clave,{accion:f.accion,motivo:f.motivo,total:0});
   motivos.get(clave).total++;
  }
  res.json({ok:true,huella:firmaPrevista(filas),resumen:resumir(filas),
   total:filas.length,motivos:[...motivos.values()].filter(m=>m.accion==='revisar'||m.accion==='reintentar').sort((a,b)=>b.total-a.total).slice(0,5),
   enlaces:filas.filter(f=>f.accion==='registrar').reduce((n,f)=>n+(f.albaranes?.ids.length||0),0),
   data:filas.map(({id,nombre,accion,motivo,local,motivoLocal,direccionEntrega,compraId,albaranes,imputacion,eventos})=>({id,nombre,accion,motivo,local,motivoLocal,direccionEntrega,compraId,albaranes,imputacion,eventos}))});
 }));
 app.post(ruta+'/aplicar',auth,wrap(async(req,res)=>{
  const enviados=req.body?.descartes??[];
  if(!Array.isArray(enviados)||enviados.some(id=>!/^\d+$/.test(String(id))))
   return res.status(400).json({error:'Comprueba las recepciones marcadas para descartar.'});
  const descartes=new Set(enviados.map(String));
  const resultado=await conBloqueo(()=>transaccion(async tx=>{
   const filas=await revisar(tx,req,true);
   if(req.body?.huella!==firmaPrevista(filas))return null;
   const descartables=new Set(filas.filter(f=>f.accion==='descartar').map(f=>String(f.id)));
   if([...descartes].some(id=>!descartables.has(id)))return null;
   const seleccion=filas.map(f=>f.accion==='descartar'&&!descartes.has(String(f.id))
    ? {...f,...pendiente('emisor','Posible documento emitido por el grupo. Pendiente de decisión manual.')} : f);
   for(const f of seleccion){
    if(f.accion==='revisar') {
     if(f.codigo!=='protegido'&&f.campo)await tx.run(`UPDATE facturas_recepciones SET
       resultado=COALESCE(resultado,'{}'::jsonb)||?::jsonb WHERE id=? AND estado='revision'`,
      [JSON.stringify({autoRevision:{codigo:f.codigo,campo:f.campo,motivo:f.motivo}}),f.id]);
     continue;
    }
    const auto={accion:f.accion,codigo:f.codigo,motivo:f.motivo,autor:actor(req),fecha:new Date().toISOString(),
     compraId:f.compraId,local:f.local,albaranes:f.albaranes,imputacion:f.imputacion,eventos:f.eventos,recepcionOriginal:f.recepcionOriginal};
    const encolar=['registrar','reintentar'].includes(f.accion);
    await tx.run(`UPDATE facturas_recepciones SET estado=?,error=NULL,local=COALESCE(?,local),
      resultado=COALESCE(resultado,'{}'::jsonb)||?::jsonb${f.accion==='reintentar'?`||jsonb_build_object('autoReintentos',GREATEST(COALESCE((resultado->>'autoReintentos')::int,0),intentos-1)+1)`:''},proximo=NOW(),${encolar?'intentos=0,':''} actualizado=NOW() WHERE id=?`,
     [encolar?'pendiente':f.accion==='duplicado'?'duplicado':f.accion==='provisional'?'provisional':'descartado',f.local??null,
      JSON.stringify({autoRegistro:auto,...(f.accion==='registrar'?{planAuto:{datos:f.datos,local:f.local}}:f.accion==='provisional'?{datos:f.datos}:{})}),f.id]);
   }
   return resumir(seleccion);
  }));
  if(!resultado)return res.status(409).json({error:'Los documentos cambiaron. Abre otra vez la vista previa.'});
  res.json({ok:true,resumen:resultado});
 }));
 app.put(ruta+'/ajustes',auth,wrap(async(req,res)=>{
  if(!mandaEnContabilidad(req.user))return res.status(403).json({error:'Solo Dirección o quien lleva toda la contabilidad puede cambiar el registro automático.'});
  const {activo,maximo,amplio}=req.body||{};
  if(typeof activo!=='boolean'||amplio!==undefined&&typeof amplio!=='boolean'||!Number.isInteger(maximo)||maximo<1||maximo>500)
   return res.status(400).json({error:'Indica un límite de 1 a 500 documentos al día.'});
  await transaccion(async tx=>{
   const antes=await ajustesRegistroTrabajador(tx);
   const despues={activo,maximo,amplio:amplio??antes.amplio};
   await tx.run('INSERT INTO config(key,value) VALUES (?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value',
    [claveAjustesTrabajador,JSON.stringify(despues)]);
   await tx.run('INSERT INTO config(key,value) VALUES (?,?)',['compras_registro_ajustes:'+randomUUID(),
    JSON.stringify({autor:actor(req),antes,despues})]);
  });
  res.json({ok:true});
 }));
 // El ensayo: pasa por las reglas nuevas lo que ya confirmó una persona y dice en qué se habría equivocado. No escribe nada.
 app.get(ruta+'/ensayo',auth,wrap(async(req,res)=>{
  if(!mandaEnContabilidad(req.user))return res.status(403).json({error:'Solo Dirección o quien lleva toda la contabilidad.'});
  const hasta=/^\d+$/.test(String(req.query.hasta||''))?Number(req.query.hasta):2147483647, amplio=req.query.amplio!=='0';
  const filas=await db.all(`SELECT r.id,r.hash,r.local,r.canal,r.nombre,r.mime,r.creado,r.resultado,TRUE AS tiene_original FROM facturas_recepciones r
   WHERE r.estado='registrado' AND r.id<? AND r.resultado->'revisionPrevia'->'contraste'->'segunda' IS NOT NULL AND r.resultado->>'facturaId' IS NOT NULL
   AND ${AUTO_RECEPCIONES_ELEGIBLES} ORDER BY r.id DESC LIMIT 40`,[hasta]);
  const identidades=await leerIdentidadAuto(db), data=[];
  for(const f of filas){
   const v=f.resultado.revisionPrevia, final=await db.get('SELECT nif,proveedor,numero_factura,total::float AS total,base_imponible::float AS base_imponible,fecha,tipo,local,dup_estado FROM facturas WHERE id=?',[Number(f.resultado.facturaId)]);
   if(!final)continue;
   // Se le enseña lo mismo que se leyó aquel día, sin la decisión de la persona ni la regla que aprendió de ella.
   const plan=await planRecepcionAuto(db,{...f,estado:'revision',original:null,resultado:{contraste:v.contraste,avisos:v.avisos}},{reservadaFactura,identidades,amplio,excluir:f.resultado.facturaId,sinRegla:f.id});
   const solo=plan.accion==='registrar'&&plan.trabajadorSeguro;
   data.push({id:f.id,compra:f.resultado.facturaId,proveedor:final.proveedor,solo,accion:plan.accion,motivo:plan.paraMirar||plan.motivo,distinto:plan.accion==='registrar'?compararConConfirmada(plan,final):null});
  }
  res.setHeader('Cache-Control','private, no-store');
  res.json({ok:true,siguiente:filas.length===40?filas.at(-1).id:null,data});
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
     FROM facturas_recepciones WHERE estado IN('registrado','duplicado','descartado','provisional') AND resultado->'autoRegistro' IS NOT NULL
     AND id NOT IN(3147,3025) ${filtro} ORDER BY actualizado DESC LIMIT 20`,params)
  ]);
  res.json({ok:true,semanas,causas,recientes,ajustes:mandaEnContabilidad(req.user)?await ajustesRegistroTrabajador(db):null});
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
  const {local,receptor,codigo,direccion,tipo,patron,ivas,recordarTitular}=req.body||{};
  if(!TITULARES_LOCALES[receptor]?.includes(local)||!['albaran','factura','ticket','otro','abono'].includes(tipo)
    ||typeof patron!=='string'||!patron.includes('#')||patron.length>100||!/^[A-Z# ./_:-]+$/.test(patron)
    ||!Array.isArray(ivas)||ivas.some(v=>!Number.isFinite(v)||v<0||v>100)
    ||[codigo,direccion].some(v=>typeof v!=='string'||v.length>150))return res.status(400).json({error:'Comprueba el local, el tipo, el patrón y los tipos de IVA'});
  const id=await transaccion(async tx=>{
   const antes=await tx.run('UPDATE compras_reglas_aprendidas SET retirado=NOW() WHERE id=? AND retirado IS NULL RETURNING nif,datos',[req.params.id]);
   if(!antes)return null;
   return tx.run('INSERT INTO compras_reglas_aprendidas(nif,datos,autor) VALUES (?,?::jsonb,?) RETURNING id',
    [antes.nif,JSON.stringify({...antes.datos,local,receptor,codigo,direccion,tipo,patron,ivas,recordarTitular:recordarTitular??antes.datos.recordarTitular}),actor(req)]);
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

export async function guardarReglaRecepcion(db,{datos,local,autor,id,recordarTitular=false,imputacion}){
 if(protegida(id))return;
 const receptor=normNif(datos.nif_receptor), nif=normNif(datos.nif_proveedor);
 if(!nif||TITULARES_LOCALES[nif]||!TITULARES_LOCALES[receptor]?.includes(local))return;
 const regla={local,receptor,tipo:datos.tipo,codigo:String(datos.codigo_cliente||''),direccion:String(datos.direccion_entrega||''),
  patron:patronNumero(datos.numero_factura),ivas:[...new Set((datos.iva_desglose||[]).map(r=>Number(r.tipo)))],recepcionId:id,recordarTitular,imputacion};
 if(!regla.patron.includes('#'))return;
 const json=JSON.stringify(regla);
 await db.run(`INSERT INTO compras_reglas_aprendidas(nif,datos,autor)
  SELECT ?,?::jsonb,? WHERE NOT EXISTS(SELECT 1 FROM compras_reglas_aprendidas WHERE datos=?::jsonb)`,[nif,json,autor,json]);
}
