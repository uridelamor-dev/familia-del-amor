import {leerNorma43,leerExtractoPdf,mapaFormatos,detectarPeriodoExtracto} from "./formatos.js";
import {localesDe} from '../usuarios/locales.js';
import {randomUUID} from 'node:crypto';
import {leerCSV,normalizarExtracto,hash,propuestas,gruposRecibo,grupoElegido,normalizarBusqueda,categorias} from './importacion.js';
import {instanteMadrid} from '../horarios/tiempo.js';
import {coberturaExtractos,finMesExtracto,validarPeriodoExtracto} from './cobertura.js';
export const BANCOS_SCHEMA=`
CREATE TABLE IF NOT EXISTS banco_cuentas(id SERIAL PRIMARY KEY,nombre TEXT NOT NULL,empresa TEXT NOT NULL,banco TEXT NOT NULL,ultimos4 TEXT NOT NULL,moneda TEXT NOT NULL DEFAULT 'EUR',mapa JSONB,creado_por TEXT,creado_en TIMESTAMPTZ DEFAULT now(),UNIQUE(empresa,banco,ultimos4));
CREATE TABLE IF NOT EXISTS banco_importaciones(id UUID PRIMARY KEY,cuenta_id INTEGER NOT NULL REFERENCES banco_cuentas(id),mes TEXT NOT NULL,archivo TEXT NOT NULL,contenido TEXT NOT NULL,hash TEXT NOT NULL,mapa JSONB NOT NULL,estado TEXT NOT NULL DEFAULT 'borrador',nuevos INTEGER DEFAULT 0,duplicados INTEGER DEFAULT 0,completo BOOLEAN NOT NULL DEFAULT false,autor TEXT,creado_en TIMESTAMPTZ DEFAULT now(),confirmado_en TIMESTAMPTZ);
CREATE INDEX IF NOT EXISTS banco_importaciones_mes ON banco_importaciones(cuenta_id,mes,estado);
ALTER TABLE banco_importaciones ADD COLUMN IF NOT EXISTS periodo_inicio DATE;
ALTER TABLE banco_importaciones ADD COLUMN IF NOT EXISTS periodo_fin DATE;
CREATE TABLE IF NOT EXISTS banco_movimientos(id BIGSERIAL PRIMARY KEY,cuenta_id INTEGER NOT NULL REFERENCES banco_cuentas(id),importacion_id UUID NOT NULL REFERENCES banco_importaciones(id),fecha DATE NOT NULL,concepto TEXT NOT NULL,importe BIGINT NOT NULL CHECK(importe<>0),saldo BIGINT,referencia TEXT,huella TEXT NOT NULL,categoria TEXT NOT NULL DEFAULT 'Por revisar',revisado BOOLEAN NOT NULL DEFAULT false,anulado BOOLEAN NOT NULL DEFAULT false);
CREATE UNIQUE INDEX IF NOT EXISTS banco_movimientos_activos ON banco_movimientos(cuenta_id,huella) WHERE NOT anulado;
CREATE INDEX IF NOT EXISTS banco_movimientos_fecha ON banco_movimientos(cuenta_id,fecha);
CREATE INDEX IF NOT EXISTS banco_movimientos_cargos_activos ON banco_movimientos(importe,cuenta_id) WHERE NOT anulado AND importe<0;
CREATE TABLE IF NOT EXISTS banco_conciliaciones(id BIGSERIAL PRIMARY KEY,movimiento_id BIGINT NOT NULL UNIQUE REFERENCES banco_movimientos(id),factura_id INTEGER NOT NULL UNIQUE,pago_anterior JSONB NOT NULL,autor TEXT,creado_en TIMESTAMPTZ DEFAULT now());
CREATE TABLE IF NOT EXISTS banco_auditoria(id BIGSERIAL PRIMARY KEY,accion TEXT NOT NULL,entidad TEXT NOT NULL,autor TEXT,detalle JSONB NOT NULL DEFAULT '{}',creado_en TIMESTAMPTZ DEFAULT now());
CREATE TABLE IF NOT EXISTS banco_recordatorios(mes TEXT PRIMARY KEY,estado TEXT NOT NULL,creado_en TIMESTAMPTZ DEFAULT now());
CREATE TABLE IF NOT EXISTS banco_config(id INTEGER PRIMARY KEY CHECK(id=1),primer_mes TEXT NOT NULL);
INSERT INTO banco_config(id,primer_mes) SELECT 1,to_char(date_trunc('month',now() AT TIME ZONE 'Europe/Madrid')+CASE WHEN extract(day FROM now() AT TIME ZONE 'Europe/Madrid')=1 THEN interval '0 months' ELSE interval '1 month' END,'YYYY-MM') ON CONFLICT DO NOTHING;`;
export const BANCOS_RECIBOS_SCHEMA = `
ALTER TABLE banco_conciliaciones DROP CONSTRAINT IF EXISTS banco_conciliaciones_movimiento_id_key;
CREATE INDEX IF NOT EXISTS banco_conciliaciones_por_movimiento ON banco_conciliaciones(movimiento_id);
`;
const RESERVADA = `EXISTS (SELECT FROM facturas_recepciones r WHERE r.id IN(3147,3025)
  AND (r.resultado->>'facturaId'=f.id::text OR (NULLIF(r.hash,'') IS NOT NULL AND r.hash=f.file_hash)))`;
const FACTURA_CONCILIABLE = `COALESCE(f.dup_estado,'') NOT IN ('duda','duplicado')
  AND (f.dup_de IS NULL OR f.dup_estado IN ('distinta','informativa')) AND NOT ${RESERVADA}
  AND COALESCE(f.pago_origen,'')<>'banco' AND COALESCE(f.pago_medio,'')<>'efectivo'
  AND NOT EXISTS(SELECT 1 FROM banco_conciliaciones x WHERE x.factura_id=f.id)`;
const REFERENCIA = movimiento => `(
  length(regexp_replace(upper(COALESCE(f.numero_factura,'')),'[^A-Z0-9]','','g'))>=6
  AND (regexp_replace(upper(COALESCE(${movimiento}.referencia,'')),'[^A-Z0-9]','','g') =
        regexp_replace(upper(f.numero_factura),'[^A-Z0-9]','','g')
    OR upper(${movimiento}.concepto) ~ ('(^|[^A-Z0-9])' ||
      regexp_replace(upper(f.numero_factura),'[^A-Z0-9]','','g') || '([^A-Z0-9]|$)')))`;
const CANDIDATAS_EXACTAS = `SELECT f.id,f.proveedor,f.numero_factura,f.fecha,f.total,f.tipo,f.pagado,${REFERENCIA('m')} AS ref_exacta
  FROM facturas f WHERE f.empresa=c.empresa AND f.total>0 AND f.total=-m.importe::numeric/100
    AND COALESCE(f.tipo,'')<>'albaran' AND ${FACTURA_CONCILIABLE}
    AND (f.tipo IS DISTINCT FROM 'ticket' OR f.fecha BETWEEN (m.fecha-3)::text AND (m.fecha+3)::text)
  ORDER BY f.id LIMIT 2`;
const PROPUESTA_CLARA = `SELECT jsonb_build_object('id',f.id,'proveedor',f.proveedor,'numero',f.numero_factura) AS propuesta
  FROM candidatos f
  WHERE f.tipo='factura' AND COALESCE(f.pagado,0)=0 AND f.ref_exacta AND f.fecha<=m.fecha::text
    AND (SELECT count(*) FROM candidatos)=1
    AND NOT EXISTS (
      SELECT 1 FROM banco_movimientos otro JOIN banco_cuentas cuenta_otra ON cuenta_otra.id=otro.cuenta_id
      WHERE otro.id<>m.id AND NOT otro.anulado AND otro.importe<0 AND otro.importe=m.importe
      AND cuenta_otra.empresa=c.empresa AND ${REFERENCIA('otro')}
    )`;
const candidatosPorCargo = `LEFT JOIN LATERAL (
    WITH candidatos AS (${CANDIDATAS_EXACTAS}) SELECT
      (SELECT count(*)::int FROM candidatos) AS cantidad,
      (${PROPUESTA_CLARA}) AS propuesta
  ) p ON m.importe<0 AND NOT m.revisado AND x.factura_id IS NULL`;
const error=(texto,status=400)=>Object.assign(Error(texto),{status});
const mesValido=m=>/^20\d{2}-(0[1-9]|1[0-2])$/.test(String(m||''));
const entero=v=>Number.isSafeInteger(Number(v))&&Number(v)>0?Number(v):0;
async function transaccion(pool,fn){const c=await pool.connect();try{await c.query('BEGIN');const r=await fn(c);await c.query('COMMIT');return r;}catch(e){await c.query('ROLLBACK');throw e;}finally{c.release();}}
const auditar=(c,accion,id,autor,detalle={})=>c.query('INSERT INTO banco_auditoria(accion,entidad,autor,detalle) VALUES($1,$2,$3,$4)',[accion,String(id),autor,JSON.stringify(detalle)]);
export function registrarBancos(app,{pool,auth}) {
 const autenticar=auth(['direccion','contabilidad']);
 const permiso=(req,res,next)=>autenticar(req,res,()=>{
  if(localesDe(req.user).length)return res.status(403).json({ok:false,error:'Bancos requiere acceso contable global. Pide a Dirección que revise tus permisos.'});
  return next();
 });
 const wrap=fn=>async(req,res)=>{try{res.json({ok:true,...await fn(req)});}catch(e){if(e.code==='40001'||e.code==='23505')return res.status(409).json({ok:false,error:'Los datos cambiaron. Actualiza y vuelve a comprobar las coincidencias.'});if(e.code==='P3001')return res.status(409).json({ok:false,error:e.message});console.error('[Bancos]',e.message);res.status(e.status||500).json({ok:false,error:e.status?e.message:'No se pudo completar la operación. No repitas sin actualizar el panel.'});}};
 const ruta='/api/bancos';
 app.get(ruta,permiso,wrap(async()=>({cuentas:(await pool.query('SELECT * FROM banco_cuentas ORDER BY nombre')).rows,empresas:(await pool.query("SELECT DISTINCT empresa FROM facturas_locales WHERE NULLIF(trim(empresa),'') IS NOT NULL ORDER BY empresa")).rows.map(r=>r.empresa),categorias,recordatorio:(await pool.query('SELECT mes,estado FROM banco_recordatorios ORDER BY mes DESC LIMIT 1')).rows[0]||null})));
 app.post(ruta+'/cuentas',permiso,wrap(async req=>{
  const {nombre,empresa,banco,ultimos4}=req.body||{};
  if(!String(nombre||'').trim()||String(nombre).length>100||!['Sabadell','CaixaBank','BBVA','Santander','Otro banco'].includes(banco)||!/^\d{4}$/.test(String(ultimos4||'')))throw error('Indica nombre, banco y los últimos cuatro dígitos de la cuenta.');
  if(!(await pool.query('SELECT 1 FROM facturas_locales WHERE empresa=$1',[empresa])).rows.length)throw error('Elige una empresa de la configuración de locales.');
  const r=await pool.query('INSERT INTO banco_cuentas(nombre,empresa,banco,ultimos4,creado_por) VALUES($1,$2,$3,$4,$5) ON CONFLICT(empresa,banco,ultimos4) DO NOTHING RETURNING id',[nombre.trim(),empresa,banco,ultimos4,req.user.username]);
  if(!r.rows.length)throw error('Esa cuenta ya está registrada.',409);return {id:r.rows[0].id};
 }));
 app.post(ruta+'/columnas',permiso,wrap(async req=>{
  try {const filas=leerCSV(req.body?.texto,req.body?.separador);return {filas:filas.slice(0,35),total:filas.length,periodo:detectarPeriodoExtracto(filas.slice(0,20).map(f=>f.join(';')).join('\n'))};}catch(e){throw error(e.message);}
 }));
 app.post(ruta+'/formato',permiso,wrap(async req=>{
  const id=entero(req.body?.cuenta_id), formato=req.body?.formato, datos=req.body?.datos;
  if (typeof datos!=="string" || datos.length>5600000) throw error("El archivo supera el tamaño permitido.");
  const cuenta=(await pool.query("SELECT ultimos4 FROM banco_cuentas WHERE id=$1",[id])).rows[0];
  if (!cuenta) throw error("Selecciona una cuenta.");
  try {
   if(formato==="norma43")return {...leerNorma43(datos,cuenta.ultimos4,{conPeriodo:true}),mapa:mapaFormatos};
   if(formato==="pdf")return {...await leerExtractoPdf(Buffer.from(datos,"base64"),{conPeriodo:true}),mapa:mapaFormatos};
  } catch(e) {throw error(e.message);}
  throw error("Formato desconocido.");
 }));
 app.post(ruta+'/previsualizar',permiso,wrap(async req=>{
  const {texto,mapa,cuenta_id,archivo}=req.body||{};
  if(!(await pool.query('SELECT id FROM banco_cuentas WHERE id=$1',[entero(cuenta_id)])).rows.length)throw error('Selecciona cuenta.');
  let periodo;
  try { periodo=validarPeriodoExtracto(req.body?.desde,req.body?.hasta); } catch(e){throw error(e.message);}
  const {desde,hasta}=periodo, mes=desde.slice(0,7);
  let n;try{n=normalizarExtracto(texto,mapa||{});}catch(e){throw error(e.message);}
  for(const m of n.movimientos)if(m.fecha<desde||m.fecha>hasta)n.errores.push({fila:m.fila,error:'La fecha no pertenece al periodo del extracto.'});
  const fechas=n.movimientos.map(m=>m.fecha).sort();
  const rango={primeraFecha:fechas[0],ultimaFecha:fechas.at(-1)};
  if(n.errores.length)return {...rango,errores:n.errores.slice(0,50),totalErrores:n.errores.length};
  const existentes=new Set((await pool.query('SELECT huella FROM banco_movimientos WHERE cuenta_id=$1 AND NOT anulado AND huella=ANY($2::text[])',[cuenta_id,n.movimientos.map(m=>m.huella)])).rows.map(r=>r.huella));
  const nuevos=n.movimientos.filter(m=>!existentes.has(m.huella)),id=randomUUID();
  await pool.query('INSERT INTO banco_importaciones(id,cuenta_id,mes,archivo,contenido,hash,mapa,autor,periodo_inicio,periodo_fin) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)',[id,cuenta_id,mes,String(archivo||'extracto.csv').split(/[\\/]/).pop().slice(0,150),texto,hash(texto),JSON.stringify(mapa),req.user.username,desde,hasta]);
  const solapados=(await pool.query(`SELECT periodo_inicio::text AS desde,periodo_fin::text AS hasta
    FROM banco_importaciones WHERE cuenta_id=$1 AND estado='confirmada'
    AND periodo_inicio<=$3::date AND periodo_fin>=$2::date ORDER BY periodo_inicio`,[cuenta_id,desde,hasta])).rows;
  const muestra=n.movimientos.slice(0,10).map(m=>({...m,yaImportado:existentes.has(m.huella)}));
  return {id,desde,hasta,...rango,solapados,total:n.movimientos.length,nuevos:nuevos.length,duplicados:n.movimientos.length-nuevos.length,repetidos:n.repetidos,entradas:nuevos.filter(m=>m.importe>0).reduce((a,b)=>a+b.importe,0),salidas:-nuevos.filter(m=>m.importe<0).reduce((a,b)=>a+b.importe,0),muestra};
 }));
 app.post(ruta+'/confirmar',permiso,wrap(async req=>transaccion(pool,async c=>{
  if(!/^[0-9a-f-]{36}$/.test(String(req.body?.id||'')))throw error('Importación no válida.');
  const imp=(await c.query('SELECT * FROM banco_importaciones WHERE id=$1 FOR UPDATE',[req.body.id])).rows[0];
  if(!imp)throw error('Importación no encontrada.',404);
  if(imp.estado==='confirmada')return {nuevos:imp.nuevos,duplicados:imp.duplicados};
  if(imp.estado!=='borrador')throw error('La importación está anulada. Prepara una nueva.',409);
  if(!imp.periodo_inicio||!imp.periodo_fin)throw error('Indica el periodo en una nueva vista previa.',409);
  // Serializa dos extractos solapados de una misma cuenta.
  await c.query('SELECT id FROM banco_cuentas WHERE id=$1 FOR UPDATE',[imp.cuenta_id]);
  const n=normalizarExtracto(imp.contenido,imp.mapa);if(n.errores.length)throw error('El archivo contiene errores.');
  let nuevos=0;
  for(const m of n.movimientos){const r=await c.query('INSERT INTO banco_movimientos(cuenta_id,importacion_id,fecha,concepto,importe,saldo,referencia,huella) VALUES($1,$2,$3,$4,$5,$6,$7,$8) ON CONFLICT(cuenta_id,huella) WHERE NOT anulado DO NOTHING RETURNING id',[imp.cuenta_id,imp.id,m.fecha,m.concepto,m.importe,m.saldo,m.referencia,m.huella]);nuevos+=r.rows.length;}
  const duplicados=n.movimientos.length-nuevos;
  const periodo=(await c.query('SELECT periodo_inicio::text AS desde,periodo_fin::text AS hasta FROM banco_importaciones WHERE id=$1',[imp.id])).rows[0];
  const completo=periodo.desde===imp.mes+'-01'&&periodo.hasta===finMesExtracto(imp.mes);
  await c.query("UPDATE banco_importaciones SET estado='confirmada',nuevos=$2,duplicados=$3,completo=$4,confirmado_en=now() WHERE id=$1",[imp.id,nuevos,duplicados,completo]);
  await c.query('UPDATE banco_cuentas SET mapa=$2 WHERE id=$1',[imp.cuenta_id,JSON.stringify(imp.mapa)]);
  await auditar(c,'importar',imp.id,req.user.username,{nuevos,duplicados});return {nuevos,duplicados};
 })));
 app.post(ruta+'/anular-importacion',permiso,wrap(async req=>transaccion(pool,async c=>{
  if(!/^[0-9a-f-]{36}$/.test(String(req.body?.id||'')))throw error('Importación no válida.');
  const imp=(await c.query('SELECT * FROM banco_importaciones WHERE id=$1 FOR UPDATE',[req.body.id])).rows[0];if(!imp)throw error('Importación no encontrada.',404);
  await c.query('SELECT id FROM banco_cuentas WHERE id=$1 FOR UPDATE',[imp.cuenta_id]);
  await c.query('SELECT id FROM banco_movimientos WHERE importacion_id=$1 ORDER BY id FOR UPDATE',[imp.id]);
  if((await c.query('SELECT x.id FROM banco_conciliaciones x JOIN banco_movimientos m ON m.id=x.movimiento_id WHERE m.importacion_id=$1',[imp.id])).rows.length)throw error('Deshaz primero las conciliaciones de este extracto.',409);
  await c.query('UPDATE banco_movimientos SET anulado=true WHERE importacion_id=$1',[imp.id]);
  await c.query("UPDATE banco_importaciones SET estado='anulada',completo=false WHERE id=$1",[imp.id]);
  await auditar(c,'anular_importacion',imp.id,req.user.username);return {};
 })));
 app.get(ruta+'/movimientos',permiso,wrap(async req=>{
  const cuenta=entero(req.query.cuenta),mes=req.query.mes;if(!cuenta||!mesValido(mes))throw error('Selecciona cuenta y mes.');
  const desde=mes+'-01',params=[cuenta,desde];
  const data=(await pool.query(`SELECT m.*,m.fecha::text AS fecha,c.empresa,x.factura_id,x.facturas_ids,
    COALESCE(p.cantidad,0)>0 AS coincidencia_exacta,COALESCE(p.cantidad,0) AS coincidencias,p.propuesta AS propuesta_clara
    FROM banco_movimientos m JOIN banco_cuentas c ON c.id=m.cuenta_id
    LEFT JOIN LATERAL (SELECT MIN(b.factura_id) AS factura_id, array_agg(b.factura_id ORDER BY b.factura_id) AS facturas_ids
      FROM banco_conciliaciones b WHERE b.movimiento_id=m.id) x ON TRUE
    ${candidatosPorCargo}
    WHERE NOT m.anulado AND m.cuenta_id=$1 AND m.fecha >= $2::date AND m.fecha < $2::date+interval '1 month'
    ORDER BY m.fecha DESC,m.id DESC LIMIT 10000`,params)).rows;
  const importaciones=(await pool.query(`SELECT id,archivo,estado,nuevos,duplicados,completo,confirmado_en,
    periodo_inicio::text AS desde,periodo_fin::text AS hasta FROM banco_importaciones
    WHERE cuenta_id=$1 AND estado IN ('confirmada','anulada') AND
      (mes=$2 OR periodo_inicio<=$3::date AND periodo_fin>=$4::date) ORDER BY confirmado_en DESC`,[cuenta,mes,finMesExtracto(mes),desde])).rows;
  const periodos=(await pool.query(`SELECT periodo_inicio::text AS desde,periodo_fin::text AS hasta
    FROM banco_importaciones WHERE cuenta_id=$1 AND estado='confirmada' AND periodo_fin>=$2::date AND periodo_inicio<=$3::date`,
  [cuenta,desde,finMesExtracto(mes)])).rows;
  const hoy=instanteMadrid(new Date()).fecha;
  return {data,importaciones,cobertura:coberturaExtractos(periodos,desde,[finMesExtracto(mes),hoy].sort()[0])};
 }));
 app.get(ruta+'/propuestas/:id',permiso,wrap(async req=>{
  const m=(await pool.query('SELECT m.*,m.fecha::text AS fecha,c.empresa,c.nombre AS cuenta FROM banco_movimientos m JOIN banco_cuentas c ON c.id=m.cuenta_id WHERE NOT m.anulado AND m.id=$1',[entero(req.params.id)])).rows[0];
  if(!m)throw error('Movimiento no encontrado.',404);
  const f=(await pool.query(`SELECT f.*, ${RESERVADA} AS reservada FROM facturas f WHERE empresa=$1
    AND total>0 AND total<=$2::numeric/100 AND COALESCE(tipo,'')<>'albaran'
    AND (total=$2::numeric/100 OR vencimiento BETWEEN ($3::date-3)::text AND ($3::date+3)::text)
    AND ${FACTURA_CONCILIABLE}
    ORDER BY (f.total=$2::numeric/100) DESC,fecha DESC LIMIT 1000`,[m.empresa,-Number(m.importe),m.fecha])).rows;
  const plantillas=(await pool.query(`SELECT proveedor,nif,dia,cuenta,centimos FROM facturas_recurrentes
    WHERE empresa=$1 AND desde<=left($2,7) AND (hasta IS NULL OR hasta>left($2,7)) AND centimos=$3
    AND lower(trim(cuenta))=lower(trim($4))`,[m.empresa,m.fecha,-Number(m.importe),m.cuenta])).rows;
  const recurrentes=plantillas.filter(p=>propuestas(m,[{empresa:m.empresa,tipo:"factura",nif:p.nif,proveedor:p.proveedor,total:Number(p.centimos)/100}])
    .some(x=>x.puntuacion>1) && Math.abs(Number(m.fecha.slice(8))-Number(p.dia))<=3).map(p=>p.proveedor);
  return {data:propuestas(m,f),grupos:gruposRecibo(m,f),recurrentes};
 }));
 app.get(ruta+'/buscar-facturas/:id',permiso,wrap(async req=>{
  const m=(await pool.query(`SELECT m.importe,c.empresa FROM banco_movimientos m JOIN banco_cuentas c ON c.id=m.cuenta_id
    WHERE m.id=$1 AND NOT m.anulado AND NOT EXISTS(SELECT 1 FROM banco_conciliaciones b WHERE b.movimiento_id=m.id)`,
    [entero(req.params.id)])).rows[0];
  if (!m || Number(m.importe)>=0) throw error('Selecciona un cargo sin conciliar.',404);
  const {q,importe,desde,hasta}=req.query || {};
  const texto=normalizarBusqueda(String(q||'').slice(0,120));
  const dinero=importe==null||importe==='' ? null : Number(importe);
  if(dinero!==null&&(!Number.isSafeInteger(dinero)||dinero<=0))throw error('Indica un importe válido.');
  if(desde||hasta)try {validarPeriodoExtracto(desde||'2000-01-01',hasta||'2099-12-31');}catch(e){throw error(e.message);}
  const consulta = `translate(lower(concat_ws(' ',f.proveedor,f.numero_factura,f.nif,f.local)),
    'áàäéèëíìïóòöúùüñç','aaaeeeiiiooouuunc')`;
  const {rows}=await pool.query(`SELECT f.id,f.proveedor,f.numero_factura,f.local,f.fecha,f.total,f.tipo,f.pagado
    FROM facturas f WHERE f.empresa=$1 AND f.total>0 AND COALESCE(f.tipo,'')<>'albaran' AND ${FACTURA_CONCILIABLE}
    AND ($2::text='' OR strpos(${consulta},$2)>0)
    AND ($3::numeric IS NULL OR f.total=$3::numeric/100)
    AND ($4::text IS NULL OR f.fecha >= $4) AND ($5::text IS NULL OR f.fecha <= $5)
    ORDER BY (f.total=$6::numeric/100) DESC, f.fecha DESC NULLS LAST, f.id DESC LIMIT 31`,
    [m.empresa,texto,dinero,desde||null,hasta||null,-Number(m.importe)]);
  return {data:rows.slice(0,30),mas:rows.length>30};
 }));
 async function conciliar(c,req,{movimiento_id,factura_ids,manual=false}) {
  const m=(await c.query('SELECT m.*,m.fecha::text AS fecha,c.empresa FROM banco_movimientos m JOIN banco_cuentas c ON c.id=m.cuenta_id WHERE NOT m.anulado AND m.id=$1 FOR UPDATE OF m',[entero(movimiento_id)])).rows[0];
  const entrada=factura_ids;
  const ids=Array.isArray(entrada)?[...new Set(entrada.map(entero))]:[];
  if (!m || !ids.length || ids.length>100 || ids.includes(0)) throw error('Movimiento o facturas no encontrados.',404);
  const fs=(await c.query(`SELECT f.*, ${RESERVADA} AS reservada FROM facturas f WHERE id=ANY($1) ORDER BY id FOR UPDATE`,[ids])).rows;
  if((await c.query('SELECT id FROM banco_conciliaciones WHERE movimiento_id=$1 OR factura_id=ANY($2)',[m.id,ids])).rows.length)
    throw error('Ya hay una conciliación. Actualiza antes de continuar.',409);
  if(fs.length!==ids.length || (ids.length===1 ? !propuestas(m,fs).length : !(manual ? grupoElegido(m,fs) : gruposRecibo(m,fs).some(g=>g.ids.length===ids.length))))
    throw error('Comprueba que las facturas sean del mismo titular y que el importe cuadre. En un cargo agrupado deben ser del mismo proveedor.');
  for(const f of fs) {
    const anterior=Object.fromEntries(['pagado','fecha_pago','pago_origen','pago_automatico','pago_medio','pago_justificante','pago_registrado_por','pago_revision'].map(k=>[k,f[k]]));
    await c.query('INSERT INTO banco_conciliaciones(movimiento_id,factura_id,pago_anterior,autor) VALUES($1,$2,$3,$4)',[m.id,f.id,JSON.stringify(anterior),req.user.username]);
    await c.query(`UPDATE facturas SET pagado=1,fecha_pago=$2,pago_origen='banco',pago_medio='banco',
      pago_justificante=$3,pago_registrado_por=$4,pago_revision=NULL WHERE id=$1`,[f.id,m.fecha,'Movimiento bancario #'+m.id,req.user.username]);
  }
  await c.query("UPDATE banco_movimientos SET categoria='Pago a proveedor',revisado=true WHERE id=$1",[m.id]);
  await auditar(c,'conciliar',m.id,req.user.username,{factura_id:ids[0],factura_ids:ids});
  return {};
 }

 app.post(ruta+'/conciliar',permiso,wrap(async req=>transaccion(pool,c=>conciliar(c,req,{
  movimiento_id:req.body?.movimiento_id,factura_ids:req.body?.factura_ids??[req.body?.factura_id],manual:req.body?.manual===true
 }))));
 app.post(ruta+'/conciliar-claras',permiso,wrap(async req=>transaccion(pool,async c=>{
  await c.query('SET TRANSACTION ISOLATION LEVEL SERIALIZABLE');
  const ids=req.body?.pares;
  if(!Array.isArray(ids)||!ids.length||ids.length>50)throw error('Selecciona entre 1 y 50 coincidencias.');
  const pares=ids.map(p=>({movimiento_id:entero(p?.movimiento_id),factura_id:entero(p?.factura_id)}))
    .sort((a,b)=>a.movimiento_id-b.movimiento_id);
  if(pares.some(p=>!p.movimiento_id||!p.factura_id)||
      new Set(pares.map(p=>p.movimiento_id)).size!==pares.length ||
      new Set(pares.map(p=>p.factura_id)).size!==pares.length)throw error('Cada cargo y cada factura solo se pueden seleccionar una vez.');
  for(const p of pares){
    const ficha=(await c.query(`SELECT p.propuesta FROM banco_movimientos m JOIN banco_cuentas c ON c.id=m.cuenta_id
      LEFT JOIN LATERAL (SELECT min(b.factura_id) AS factura_id FROM banco_conciliaciones b WHERE b.movimiento_id=m.id) x ON TRUE
      ${candidatosPorCargo} WHERE m.id=$1 AND NOT m.anulado FOR UPDATE OF m`,[p.movimiento_id])).rows[0];
    if(ficha?.propuesta?.id!==p.factura_id)throw error('Una coincidencia cambió. No se guardó ninguna. Actualiza la lista.',409);
    await conciliar(c,req,{movimiento_id:p.movimiento_id,factura_ids:[p.factura_id]});
  }
  return {conciliados:pares.length};
 })));
 app.post(ruta+'/desconciliar',permiso,wrap(async req=>transaccion(pool,async c=>{
  const id=entero(req.body?.id);
  const m=(await c.query('SELECT fecha::text FROM banco_movimientos WHERE id=$1 AND NOT anulado FOR UPDATE',[id])).rows[0];
  const xs=(await c.query('SELECT * FROM banco_conciliaciones WHERE movimiento_id=$1 ORDER BY factura_id FOR UPDATE',[id])).rows;
  if(!m||!xs.length)throw error('No hay conciliación.',409);
  let restauradas=0;
  for(const x of xs){
    const f=(await c.query(`SELECT f.*, ${RESERVADA} AS reservada FROM facturas f WHERE id=$1 FOR UPDATE`,[x.factura_id])).rows[0];
    if (f?.reservada) throw error('La conciliación contiene un documento reservado.',409);
    if(!f || f.pago_origen!=='banco' || Number(f.pagado)!==1 || f.fecha_pago!==m.fecha ||
      f.pago_justificante!=='Movimiento bancario #'+id) continue;
    const p=x.pago_anterior;
    await c.query(`UPDATE facturas SET pagado=$2,fecha_pago=$3,pago_origen=$4,pago_automatico=$5,
      pago_medio=$6,pago_justificante=$7,pago_registrado_por=$8,pago_revision=$9 WHERE id=$1`,
      [f.id,p.pagado,p.fecha_pago,p.pago_origen,p.pago_automatico,p.pago_medio??null,p.pago_justificante??null,p.pago_registrado_por??null,p.pago_revision??null]);
    restauradas++;
  }
  await c.query('DELETE FROM banco_conciliaciones WHERE movimiento_id=$1',[id]);
  await c.query("UPDATE banco_movimientos SET categoria='Por revisar',revisado=false WHERE id=$1",[id]);
  await auditar(c,'desconciliar',id,req.user.username,{factura_ids:xs.map(x=>x.factura_id),restauradas});
  return {advertencia:restauradas===xs.length?null:'Los estados modificados después de la conciliación se han conservado.'};
 })));
 app.post(ruta+'/clasificar',permiso,wrap(async req=>transaccion(pool,async c=>{
  const {id,categoria}=req.body||{};if(!categorias.includes(categoria))throw error('Categoría no válida.');
  const r=await c.query('SELECT id FROM banco_movimientos WHERE id=$1 AND NOT anulado FOR UPDATE',[entero(id)]);if(!r.rows.length)throw error('Movimiento no encontrado.',404);
  if((await c.query('SELECT id FROM banco_conciliaciones WHERE movimiento_id=$1',[id])).rows.length)throw error('Deshaz la conciliación antes de cambiar la categoría.',409);
  await c.query('UPDATE banco_movimientos SET categoria=$2,revisado=$3 WHERE id=$1',[id,categoria,categoria!=='Por revisar']);await auditar(c,'clasificar',id,req.user.username,{categoria});return {};
 })));
}
export function crearRecordatorioBancos({pool,enviar,listo}) {
 return async (ahora=new Date())=>{
  const {fecha,hora}=instanteMadrid(ahora);if(hora<'10:00:00'||hora>='21:00:00'||!listo())return;
  const mes=fecha.slice(0,7);
  const cfg=(await pool.query('SELECT primer_mes FROM banco_config WHERE id=1')).rows[0];if(!cfg||mes<cfg.primer_mes)return;
  const prev=new Date(mes+'-01T12:00:00Z');prev.setUTCMonth(prev.getUTCMonth()-1);const anterior=prev.toISOString().slice(0,7);
  // Se recupera al reconectar aunque el servidor estuviera apagado el día 1.
  const r=await pool.query("INSERT INTO banco_recordatorios(mes,estado) VALUES($1,'enviando') ON CONFLICT DO NOTHING RETURNING mes",[mes]);if(!r.rows.length)return;
  const nombre=prev.toLocaleDateString('es-ES',{month:'long',year:'numeric',timeZone:'Europe/Madrid'});
  const base="https://familiadelamor.org/panel/#bancos/subir?mes="+anterior;
  try{
   const cuentas=(await pool.query("SELECT id,nombre,empresa FROM banco_cuentas ORDER BY empresa,nombre")).rows;
   const enlaces=cuentas.length ? cuentas.map(c=>c.empresa+" · "+c.nombre+"\n"+base+"&cuenta="+c.id).join("\n\n") : base;
   await enviar('645619572',`Hola, Silvia 👋\n\nYa puedes subir los movimientos bancarios de *${nombre}*.\n\n1. Descarga el extracto completo del mes en Excel o CSV, por cada cuenta y titular fiscal.\n2. Entra en *Contabilidad → Bancos* y elige el titular fiscal y su cuenta.\n3. Sube el archivo, indica las fechas desde y hasta, revisa la vista previa y confirma.\n\nEl panel detectará coincidencias ya importadas. Revisa las propuestas antes de marcar facturas como pagadas.\n\n${enlaces}\n\nSi ya lo has subido, no hace falta repetirlo.`);await pool.query("UPDATE banco_recordatorios SET estado='enviado' WHERE mes=$1",[mes]);}
  catch(e){await pool.query("UPDATE banco_recordatorios SET estado='revisar' WHERE mes=$1",[mes]);throw e;}
 };
}
