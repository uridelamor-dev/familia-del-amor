import {EMPRESA_EVENTOS} from '../facturas/imputacion-compras.js';
import {REGLAS_CONCILIACION_SCHEMA, reglaTpv, reglaFactura, registrarResultadoRegla, corregirReglaDeMovimiento, combinacionExactaUnica, sinAvisosParaAutomatico, validarCriterioConciliacion, sugerenciaReglaEditada} from './reglas-conciliacion.js';
import {leerNorma43,leerExtractoPdf,mapaFormatos,detectarPeriodoExtracto} from "./formatos.js";
import {mandaEnContabilidad,puedeAccederBancos} from '../usuarios/contabilidad-global.js';
import {randomUUID} from 'node:crypto';
import {leerCSV,normalizarExtracto,huellasYaImportadas,hash,propuestas,gruposRecibo,propuestasAltaConfianza,proveedorEnConcepto,diasHabilesEntre,grupoElegido,normalizarBusqueda,categorias} from './importacion.js';
import {estadoPropuestaNomina,destinoTitularGrupo} from '../rrhh/nominas-banco.js';
import {instanteMadrid} from '../horarios/tiempo.js';
import {CLASIFICACION_SCHEMA,repartoManual,categoriasMovimiento,conLocal,conPeriodo,criterioRegla,gastos,
 modelos,REPARTIR_NOMINAS,repartirPorCoste,sePuedeBuscarFactura,sugerenciaMovimiento,traspaso,referenciaTpv,buscarOpuestoPorConcepto,proveedorFijo,tipoFijo,datosNomina,periodoRemesaSalarial,planClasificacionConocida} from './clasificacion.js';
import {canonizarLocal} from '../facturas/local-canonico.js';
import {TITULARES_LOCALES} from '../facturas/reglas-local-compra.js';
import {normNif} from '../facturas/emisor.js';
import {periodoPago} from '../facturas/pago-empresa.js';
import {bancosAdmitidos,comprobarSaldos,detectarExtracto} from './deteccion.js';

import {FACTURAS_PENDIENTES_SCHEMA,tiposFacturaPendiente,tipoFacturaPendiente} from './facturas-pendientes.js';
import {coberturaExtractos,finMesExtracto,validarPeriodoExtracto,INICIO_HISTORIAL} from './cobertura.js';
import {extractosQueFaltan,cuentasSinAlta,mensajeExtractos,mesAnterior,diasDeAviso,CUENTAS_ESPERADAS} from './recordatorio.js';
import {repartirTareas,facturasParaPedir,mensajeFacturas,INICIO_PEDIR_FACTURAS,unMesDespues,grupoIgual,seRecuerda} from './tareas.js';
import {reciboConAbonos,faltaEnRecibo} from './recibo-abonos.js';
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
CREATE TABLE IF NOT EXISTS banco_cargos_resumen(
  movimiento_id BIGINT PRIMARY KEY REFERENCES banco_movimientos(id),
  principal_id BIGINT NOT NULL REFERENCES banco_movimientos(id)
);
CREATE INDEX IF NOT EXISTS banco_cargos_resumen_principal ON banco_cargos_resumen(principal_id);
CREATE TABLE IF NOT EXISTS banco_auditoria(id BIGSERIAL PRIMARY KEY,accion TEXT NOT NULL,entidad TEXT NOT NULL,autor TEXT,detalle JSONB NOT NULL DEFAULT '{}',creado_en TIMESTAMPTZ DEFAULT now());
CREATE TABLE IF NOT EXISTS banco_recordatorios(mes TEXT PRIMARY KEY,estado TEXT NOT NULL,creado_en TIMESTAMPTZ DEFAULT now());
CREATE TABLE IF NOT EXISTS banco_preguntas(movimiento_id BIGINT PRIMARY KEY REFERENCES banco_movimientos(id),autor TEXT NOT NULL,creado_en TIMESTAMPTZ NOT NULL DEFAULT now(),resuelta_en TIMESTAMPTZ,resuelta_por TEXT);
CREATE TABLE IF NOT EXISTS banco_respuestas(clave TEXT PRIMARY KEY,categoria TEXT NOT NULL,local TEXT,autor TEXT NOT NULL,actualizado_en TIMESTAMPTZ NOT NULL DEFAULT now());
CREATE TABLE IF NOT EXISTS banco_config(id INTEGER PRIMARY KEY CHECK(id=1),primer_mes TEXT NOT NULL);
INSERT INTO banco_config(id,primer_mes) SELECT 1,to_char(date_trunc('month',now() AT TIME ZONE 'Europe/Madrid')+CASE WHEN extract(day FROM now() AT TIME ZONE 'Europe/Madrid')=1 THEN interval '0 months' ELSE interval '1 month' END,'YYYY-MM') ON CONFLICT DO NOTHING;
${CLASIFICACION_SCHEMA}
ALTER TABLE banco_reglas_concepto ADD COLUMN IF NOT EXISTS automatico BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE banco_reglas_concepto ADD COLUMN IF NOT EXISTS local TEXT;
ALTER TABLE banco_reglas_concepto ADD COLUMN IF NOT EXISTS modelo TEXT;
${FACTURAS_PENDIENTES_SCHEMA}
${REGLAS_CONCILIACION_SCHEMA}
ALTER TABLE banco_movimientos ADD COLUMN IF NOT EXISTS fecha_valor DATE;
ALTER TABLE banco_importaciones ADD COLUMN IF NOT EXISTS formato TEXT;
ALTER TABLE banco_importaciones ADD COLUMN IF NOT EXISTS huella_plantilla TEXT;
CREATE TABLE IF NOT EXISTS banco_plantillas (
 banco TEXT NOT NULL,formato TEXT NOT NULL,huella TEXT NOT NULL,mapa JSONB NOT NULL,autor TEXT NOT NULL,
 actualizado TIMESTAMPTZ NOT NULL DEFAULT now(),PRIMARY KEY (banco,formato,huella)
);`;
export const BANCOS_RECIBOS_SCHEMA = `
ALTER TABLE banco_conciliaciones DROP CONSTRAINT IF EXISTS banco_conciliaciones_movimiento_id_key;
CREATE INDEX IF NOT EXISTS banco_conciliaciones_por_movimiento ON banco_conciliaciones(movimiento_id);
`;
const RESERVADA = `EXISTS (SELECT FROM facturas_recepciones r WHERE r.id IN(3147,3025)
  AND (r.resultado->>'facturaId'=f.id::text OR (NULLIF(r.hash,'') IS NOT NULL AND r.hash=f.file_hash)))`;
const TICKETS_CONCILIADOS = `EXISTS(SELECT 1 FROM facturas t JOIN banco_conciliaciones b ON b.factura_id=t.id
  WHERE t.factura_mensual_id=f.id)`;
const FACTURA_CONCILIABLE = `f.factura_mensual_id IS NULL AND COALESCE(f.dup_estado,'') NOT IN ('duda','duplicado')
  AND (f.dup_de IS NULL OR f.dup_estado IN ('distinta','informativa')) AND NOT ${RESERVADA}
  AND COALESCE(f.pago_origen,'')<>'banco' AND COALESCE(f.pago_medio,'')<>'efectivo'
  AND NOT EXISTS(SELECT 1 FROM banco_conciliaciones x WHERE x.factura_id=f.id) AND NOT ${TICKETS_CONCILIADOS}`;
const VENTANA_FACTURA = fecha => `f.fecha<=${fecha}::date::text AND
 (f.fecha>=(${fecha}::date-90)::text OR f.vencimiento BETWEEN (${fecha}::date-90)::text AND (${fecha}::date+30)::text)`;
const NO_DESCARTADA = movimiento => `NOT EXISTS(SELECT 1 FROM banco_propuestas_descartadas p
 WHERE p.movimiento_id=${movimiento} AND p.factura_id=f.id)`;
const titularesValidos = empresa => `(f.empresa=${empresa} OR EXISTS(
 SELECT 1 FROM facturas_repercusiones r CROSS JOIN LATERAL jsonb_array_elements(r.reparto) p
 WHERE r.compra_id=f.id AND p->>'empresa'=${empresa} AND p->>'puntos'='10000'))`;
const reglasConcepto = async db => (await db.query('SELECT id,patron,signo,categoria,automatico,local,modelo FROM banco_reglas_concepto ORDER BY length(patron) DESC,id')).rows;
const reglasEditadas = async db => (await db.query(`SELECT clave,nombre,criterio FROM banco_reglas_conciliacion
 WHERE criterio IS NOT NULL AND NOT pausada AND archivada_en IS NULL ORDER BY length(criterio->>'patron') DESC,clave`)).rows;
const REFERENCIA = movimiento => `(
  length(regexp_replace(upper(COALESCE(f.numero_factura,'')),'[^A-Z0-9]','','g'))>=6
  AND (regexp_replace(upper(COALESCE(${movimiento}.referencia,'')),'[^A-Z0-9]','','g') =
        regexp_replace(upper(f.numero_factura),'[^A-Z0-9]','','g')
    OR upper(${movimiento}.concepto) ~ ('(^|[^A-Z0-9])' ||
      regexp_replace(upper(f.numero_factura),'[^A-Z0-9]','','g') || '([^A-Z0-9]|$)')))`;
// Una factura «pagada» sin prueba sigue esperando su cargo: la mayoría se marcó pagada al
// migrar el histórico, o por una regla automática, y con `pagado=0` como condición el banco no
// encontraba NINGUNA (dic 2026: 145 cargos con su factura exacta y cero propuestas). Lo que ya
// tiene justificante del banco (`pago_origen='banco'`) o se pagó en efectivo sigue fuera.
const PAGO_SIN_JUSTIFICAR = (f) => `(COALESCE(${f}.pagado,0)=0 OR ${f}.pago_origen='migracion_historico' OR COALESCE(${f}.pago_automatico,0)=1)`;
const CANDIDATAS_EXACTAS = `SELECT f.id,f.proveedor,f.numero_factura,f.fecha,f.total,f.tipo,f.pagado,${REFERENCIA('m')} AS ref_exacta
  FROM facturas f WHERE ${titularesValidos('c.empresa')} AND f.total>0 AND f.total=-m.importe::numeric/100
    AND COALESCE(f.tipo,'')<>'albaran' AND ${PAGO_SIN_JUSTIFICAR('f')} AND ${FACTURA_CONCILIABLE}
    AND ${VENTANA_FACTURA('m.fecha')} AND ${NO_DESCARTADA('m.id')}
    AND (f.tipo IS DISTINCT FROM 'ticket' OR f.fecha BETWEEN (m.fecha-3)::text AND (m.fecha+3)::text)
  ORDER BY f.id LIMIT 2`;
const PROPUESTA_CLARA = `SELECT jsonb_build_object('id',f.id,'proveedor',f.proveedor,'numero',f.numero_factura,'tipo',f.tipo,'fecha',f.fecha) AS propuesta
  FROM candidatos f
  WHERE f.tipo='factura' AND f.ref_exacta AND f.fecha<=m.fecha::text
    AND (SELECT count(*) FROM candidatos)=1
    AND NOT EXISTS (
      SELECT 1 FROM banco_movimientos otro JOIN banco_cuentas cuenta_otra ON cuenta_otra.id=otro.cuenta_id
      WHERE otro.id<>m.id AND NOT otro.anulado AND otro.importe<0 AND otro.importe=m.importe
      AND cuenta_otra.empresa=c.empresa AND ${REFERENCIA('otro')}
    )`;
const candidatosPorCargo = `LEFT JOIN LATERAL (
    WITH candidatos AS (${CANDIDATAS_EXACTAS}) SELECT
      (SELECT count(*)::int FROM candidatos) AS cantidad,
      EXISTS(SELECT 1 FROM candidatos f WHERE f.tipo='ticket' AND f.fecha=m.fecha::text) AS ticket_del_dia,
      (${PROPUESTA_CLARA}) AS propuesta
  ) p ON m.importe<0 AND NOT m.revisado AND NOT m.sin_factura AND m.traspaso_con IS NULL AND x.factura_id IS NULL
     AND NULLIF(trim(m.clasificacion_nota),'') IS NULL`;
const noConciliado = alias => `NOT EXISTS(SELECT 1 FROM banco_conciliaciones b WHERE b.movimiento_id=${alias}.id)
 AND NOT EXISTS(SELECT 1 FROM banco_cargos_resumen r WHERE r.movimiento_id=${alias}.id)`;
const error=(texto,status=400)=>Object.assign(Error(texto),{status});
const mesValido=m=>/^20\d{2}-(0[1-9]|1[0-2])$/.test(String(m||''));
const entero=v=>Number.isSafeInteger(Number(v))&&Number(v)>0?Number(v):0;
const entreEmpresasDocumentadas=new Map([
 [985,2295],[2295,985],[512,2206],[2206,512],[281,3],[3,281],
]);
async function transaccion(pool,fn){const c=await pool.connect();try{await c.query('BEGIN');const r=await fn(c);await c.query('COMMIT');return r;}catch(e){await c.query('ROLLBACK');throw e;}finally{c.release();}}
const auditar=(c,accion,id,autor,detalle={})=>c.query('INSERT INTO banco_auditoria(accion,entidad,autor,detalle) VALUES($1,$2,$3,$4)',[accion,String(id),autor,JSON.stringify(detalle)]);
async function repetidosEnCuenta(db, cuenta, desde, hasta, movimientos) {
 const {rows}=await db.query(`SELECT fecha::text,concepto,importe,saldo,referencia,huella
  FROM banco_movimientos WHERE cuenta_id=$1 AND NOT anulado AND fecha BETWEEN $2::date AND $3::date ORDER BY id`,
  [cuenta,desde,hasta]);
 return huellasYaImportadas(movimientos,rows);
}
async function periodosConfirmados(db, cuenta, desde, hasta) {
 const {rows}=await db.query(`SELECT periodo_inicio::text AS desde,periodo_fin::text AS hasta
   FROM banco_importaciones WHERE cuenta_id=$1 AND estado='confirmada'
   AND periodo_inicio<=$3::date AND periodo_fin>=$2::date ORDER BY periodo_inicio`,[cuenta,desde,hasta]);
 return rows;
}
const periodoYaImportado = (periodos, desde, hasta) =>
 coberturaExtractos(periodos,desde,hasta,{desdeHistorial:desde}).every(p=>p.cubierto);
const avisoPeriodoImportado = "Este periodo ya está cubierto por extractos confirmados de esta cuenta.";

export function registrarBancos(app,{pool,auth,estadoNominas,costesNominas,recalculoNominas=true}) {
 const autenticar=auth(['direccion','contabilidad']);
 const permiso=(req,res,next)=>autenticar(req,res,()=>{
  if(req.user.rol!=='direccion'&&!puedeAccederBancos(req.user))return res.status(403).json({ok:false,error:'Bancos requiere acceso contable global. Pide a Dirección que revise tus permisos.'});
  return next();
 });
 const wrap=fn=>async(req,res,next)=>{try{res.json({ok:true,...await fn(req)});}catch(e){if(e.code==='40001'||e.code==='23505')return res.status(409).json({ok:false,error:'Los datos cambiaron. No se ha guardado nada.',accion:'Actualiza y vuelve a comprobar las coincidencias.'});if(e.code==='P3001')return res.status(409).json({ok:false,error:e.message});if(e.status&&e.status<500)return res.status(e.status).json({ok:false,error:e.message});console.error('[Bancos]',e.message);next(e);}}; // 5xx → manejador estándar (referencia E-XXXXX)
 const ruta='/api/bancos';
 const titularesGrupo=async db=>(await db.query('SELECT empresa FROM banco_cuentas UNION SELECT empresa FROM facturas_locales WHERE empresa IS NOT NULL')).rows.map(r=>r.empresa);
 const hayEmpresaEventos=async()=>{
  const tabla=(await pool.query("SELECT to_regclass('compras_otras_empresas') AS tabla")).rows[0];
  return tabla?.tabla&&!!(await pool.query("SELECT 1 FROM compras_otras_empresas WHERE clave='viva-la-pepa'")).rows.length;
 };
 app.get(ruta,permiso,wrap(async()=>({otrasEmpresas:await hayEmpresaEventos()?[EMPRESA_EVENTOS]:[],cuentas:(await pool.query('SELECT * FROM banco_cuentas ORDER BY nombre')).rows,empresas:(await pool.query("SELECT DISTINCT empresa FROM facturas_locales WHERE NULLIF(trim(empresa),'') IS NOT NULL ORDER BY empresa")).rows.map(r=>r.empresa),
  // Qué empresa es titular de cada local (la misma tabla que usa Compras): con un local elegido
  // arriba, Bancos enseña solo las cuentas de su empresa (dic 2026).
  empresasPorLocal:(await pool.query("SELECT DISTINCT local, local_contable, empresa FROM facturas_locales WHERE NULLIF(trim(empresa),'') IS NOT NULL")).rows,categorias,importacionAutomatica:true,conciliacionPorBloques:true,bancosAdmitidos,tiposFacturaPendiente,clasificacion:{salidas:categoriasMovimiento(-1),entradas:categoriasMovimiento(1),conLocal:[...conLocal],conPeriodo:[...conPeriodo],modelos},recordatorio:(await pool.query('SELECT mes,estado FROM banco_recordatorios WHERE left(mes,2)=$1 ORDER BY mes DESC LIMIT 1',['20'])).rows[0]||null})));
 app.get(ruta+'/anos',permiso,wrap(async()=>({data:(await pool.query(`
  SELECT DISTINCT extract(year FROM fecha)::int AS ano FROM banco_movimientos WHERE NOT anulado
  UNION SELECT DISTINCT extract(year FROM periodo_inicio)::int AS ano FROM banco_importaciones WHERE estado='confirmada' AND periodo_inicio IS NOT NULL
  ORDER BY ano DESC`)).rows.map(f=>f.ano)})));
 app.get(ruta+'/estado',permiso,wrap(async req=>{
  const mes=req.query.mes;
  if(!mesValido(mes))throw error('Selecciona un mes válido.');
  const {rows}=await pool.query(`SELECT m.cuenta_id,to_char(m.fecha,'YYYY-MM') AS mes,COUNT(*)::int AS total,
   COUNT(*) FILTER(WHERE (m.revisado AND m.categoria<>'Pago a proveedor') OR m.traspaso_con IS NOT NULL OR NOT (${noConciliado('m')}))::int AS resueltos
   FROM banco_movimientos m WHERE NOT m.anulado AND m.fecha >= $1::date
   AND m.fecha < $1::date+interval '1 year' GROUP BY m.cuenta_id,to_char(m.fecha,'YYYY-MM')`,[mes.slice(0,4)+'-01-01']);
  const ano=mes.slice(0,4);
  const hoy=instanteMadrid(new Date()).fecha;
  const periodos=(await pool.query(`SELECT c.id AS cuenta_id,i.periodo_inicio::text AS desde,i.periodo_fin::text AS hasta
    FROM banco_cuentas c LEFT JOIN banco_importaciones i ON i.cuenta_id=c.id AND i.estado='confirmada'
      AND i.periodo_inicio<$1::date+interval '1 year' AND i.periodo_fin>=$1::date`,[ano+'-01-01'])).rows;
  const cuentas=new Map(), existentes=new Map(rows.map(r=>[r.cuenta_id+'|'+r.mes,r]));
  for(const p of periodos) {
    if(!cuentas.has(p.cuenta_id))cuentas.set(p.cuenta_id,[]);
    if(p.desde&&p.hasta)cuentas.get(p.cuenta_id).push(p);
  }
  for(const [cuenta_id,ps] of cuentas) for(let m=1;m<=12;m++) {
    const mes=ano+'-'+String(m).padStart(2,'0'), desde=mes+'-01';
    if(desde>hoy)break;
    const hasta=[finMesExtracto(mes),hoy].sort()[0];
    const clave=cuenta_id+'|'+mes;
    const fila=existentes.get(clave)||{cuenta_id,mes,total:0,resueltos:0};
    fila.sin_extracto=coberturaExtractos(ps,desde,hasta).filter(p=>!p.cubierto)
      .reduce((n,p)=>n+Math.round((Date.parse(p.hasta)-Date.parse(p.desde))/86400000)+1,0);
    existentes.set(clave,fila);
  }
  return {data:[...existentes.values()]};
 }));
 // Línea temporal de extractos: por cuenta, desde el primer extracto hasta hoy, qué tramos
 // tenemos y cuáles faltan. Solo lee. Los huecos anteriores al inicio del historial se marcan
 // aparte para no confundirlos con lo que de verdad hay que subir.
 app.get(ruta+'/cobertura',permiso,wrap(async()=>{
  const hoy=instanteMadrid(new Date()).fecha;
  const filas=(await pool.query(`SELECT c.id AS cuenta_id,i.periodo_inicio::text AS desde,i.periodo_fin::text AS hasta
    FROM banco_cuentas c LEFT JOIN banco_importaciones i ON i.cuenta_id=c.id AND i.estado='confirmada'
      AND i.periodo_inicio IS NOT NULL AND i.periodo_fin IS NOT NULL ORDER BY c.id,i.periodo_inicio`)).rows;
  const porCuenta=new Map();
  for(const f of filas){ if(!porCuenta.has(f.cuenta_id))porCuenta.set(f.cuenta_id,[]); if(f.desde&&f.hasta)porCuenta.get(f.cuenta_id).push({desde:f.desde,hasta:f.hasta}); }
  const data=[...porCuenta].map(([cuenta_id,ps])=>{
   if(!ps.length)return {cuenta_id,desde:null,hasta:null,tramos:[]};
   const desde=ps.map(p=>p.desde).sort()[0];
   const tramos=coberturaExtractos(ps,desde,hoy,{desdeHistorial:desde}).map(t=>({...t,obligatorio:t.cubierto||t.hasta>=INICIO_HISTORIAL}));
   const cubiertos=tramos.filter(t=>t.cubierto);
   return {cuenta_id,desde,hasta:cubiertos.at(-1)?.hasta||null,tramos};
  });
  const cuentasRows=(await pool.query('SELECT id,empresa,banco FROM banco_cuentas')).rows;
  return {data,hoy,inicioHistorial:INICIO_HISTORIAL,sinAlta:cuentasSinAlta(cuentasRows),esperadas:CUENTAS_ESPERADAS.length};
 }));
 app.post(ruta+'/cuentas',permiso,wrap(async req=>{
  const {nombre,empresa,banco,ultimos4}=req.body||{};
  if(!String(nombre||'').trim()||String(nombre).length>100||!bancosAdmitidos.includes(banco)||!/^\d{4}$/.test(String(ultimos4||'')))throw error('Indica nombre, banco y los últimos cuatro dígitos de la cuenta.');
  if(!(empresa===EMPRESA_EVENTOS&&await hayEmpresaEventos())&&!(await pool.query('SELECT 1 FROM facturas_locales WHERE empresa=$1',[empresa])).rows.length)throw error('Elige una empresa de la configuración de locales.');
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
 const lecturaAutomatica=async(body)=>{
  const formato=String(body?.formato||'csv').toLowerCase();
  if(!['csv','txt','xls','xlsx','pdf','norma43'].includes(formato))throw error('Formato de extracto no válido.');
  const [cuentas,plantillas]=await Promise.all([
   pool.query('SELECT id,nombre,empresa,banco,ultimos4 FROM banco_cuentas'),
   pool.query('SELECT banco,formato,huella,mapa FROM banco_plantillas WHERE formato=$1',[formato]),
  ]);
  return detectarExtracto(body.texto,{cuentas:cuentas.rows,cuentaId:entero(body.cuenta_id),formato,plantillas:plantillas.rows});
 };
 app.post(ruta+'/detectar',permiso,wrap(async req=>lecturaAutomatica(req.body||{})));
 app.get(ruta+'/plantillas',permiso,wrap(async()=>({data:(await pool.query(
  'SELECT banco,formato,huella,mapa,actualizado FROM banco_plantillas ORDER BY banco,formato,actualizado DESC')).rows})));
 app.post(ruta+'/plantillas/borrar',permiso,wrap(async req=>{
  const {banco,formato,huella}=req.body||{};
  if(!bancosAdmitidos.includes(banco)||!/^[a-f0-9]{64}$/.test(huella||''))throw error('Plantilla no válida.');
  await pool.query('DELETE FROM banco_plantillas WHERE banco=$1 AND formato=$2 AND huella=$3',[banco,formato,huella]);
  return {};
 }));
 app.post(ruta+'/previsualizar',permiso,wrap(async req=>{
  const {texto,cuenta_id,archivo,auto}=req.body||{};
  let mapa=req.body?.mapa||{}, deteccion=null;
  if(!(await pool.query('SELECT id FROM banco_cuentas WHERE id=$1',[entero(cuenta_id)])).rows.length)throw error('Selecciona cuenta.');
  if(auto===true){
    deteccion=await lecturaAutomatica(req.body);
    if(!deteccion.cuenta||deteccion.cuenta.estado!=='identificada')throw error('Comprueba la cuenta y el titular que indica el extracto.');
    if(req.body?.revisado!==true&&!deteccion.confianza)throw error('Revisa las columnas que señalan dudas.');
    if(req.body?.revisado===true){
      const cambiaCabecera=Number(mapa.cabecera)!==deteccion.mapa?.cabecera;
      mapa={...deteccion.mapa,...mapa,fin:cambiaCabecera?undefined:deteccion.mapa?.fin,conservarVacias:true};
    }else mapa=deteccion.mapa;
  }
  let n;try{n=normalizarExtracto(texto,mapa);}catch(e){throw error(e.message);}
  const fechas=n.movimientos.map(m=>m.fecha).sort();
  const rango={primeraFecha:fechas[0],ultimaFecha:fechas.at(-1)};
  let periodo;
  try { periodo=validarPeriodoExtracto(auto===true?rango.primeraFecha:req.body?.desde,auto===true?rango.ultimaFecha:req.body?.hasta); }
  catch(e){if(!n.errores.length)throw error(e.message);}
  if(periodo&&auto!==true)for(const m of n.movimientos)if(m.fecha<periodo.desde||m.fecha>periodo.hasta)
    n.errores.push({fila:m.fila,error:'La fecha no pertenece al periodo del extracto.'});
  const saldo=comprobarSaldos(n.movimientos);
  if(auto===true&&mapa.saldo>=0&&saldo?.cuadra!==true)
    n.errores.push({fila:'—',error:'El saldo no cuadra con los importes o falta el saldo de alguna operación.'});
  if(n.errores.length)return {...rango,errores:n.errores.slice(0,50),totalErrores:n.errores.length};
  const {desde,hasta}=periodo, mes=desde.slice(0,7);
  const solapados=await periodosConfirmados(pool,cuenta_id,desde,hasta);
  // Si solo faltaban los días sin movimientos de los extremos, volver a subirlo sirve para cerrarlos.
  const finMes=finMesExtracto(hasta.slice(0,7)),cierra=auto===true&&finMes<instanteMadrid(new Date()).fecha&&
   !periodoYaImportado(await periodosConfirmados(pool,cuenta_id,desde.slice(0,8)+'01',finMes),desde.slice(0,8)+'01',finMes);
  if(!cierra&&periodoYaImportado(solapados,desde,hasta))return {desde,hasta,solapados,bloqueado:true,razon:avisoPeriodoImportado};
  const existentes=await repetidosEnCuenta(pool,cuenta_id,desde,hasta,n.movimientos);
  const nuevos=n.movimientos.filter(m=>!existentes.has(m.huella)),id=randomUUID();
  await pool.query('INSERT INTO banco_importaciones(id,cuenta_id,mes,archivo,contenido,hash,mapa,autor,periodo_inicio,periodo_fin,formato,huella_plantilla) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)',[id,cuenta_id,mes,String(archivo||'extracto.csv').split(/[\\/]/).pop().slice(0,150),texto,hash(texto),JSON.stringify(mapa),req.user.username,desde,hasta,deteccion?.formato??null,deteccion?.huella??null]);
  const muestra=(n.movimientos.length>10?[...n.movimientos.slice(0,5),...n.movimientos.slice(-5)]:n.movimientos).map(m=>({...m,yaImportado:existentes.has(m.huella)}));
  return {id,desde,hasta,...rango,solapados,saldo,periodoDeclarado:deteccion?.periodoDeclarado||null,total:n.movimientos.length,nuevos:nuevos.length,duplicados:n.movimientos.length-nuevos.length,repetidos:n.repetidos,entradas:nuevos.filter(m=>m.importe>0).reduce((a,b)=>a+b.importe,0),salidas:-nuevos.filter(m=>m.importe<0).reduce((a,b)=>a+b.importe,0),muestra};
 }));
 app.post(ruta+'/confirmar',permiso,wrap(async req=>{
 const importada=await transaccion(pool,async c=>{
  if(!/^[0-9a-f-]{36}$/.test(String(req.body?.id||'')))throw error('Importación no válida.');
  const imp=(await c.query('SELECT *,periodo_inicio::text AS desde,periodo_fin::text AS hasta FROM banco_importaciones WHERE id=$1 FOR UPDATE',[req.body.id])).rows[0];
  if(!imp)throw error('Importación no encontrada.',404);
  if(imp.estado==='confirmada')return {nuevos:imp.nuevos,duplicados:imp.duplicados};
  if(imp.estado!=='borrador')throw error('La importación está anulada. Prepara una nueva.',409);
  if(!imp.periodo_inicio||!imp.periodo_fin)throw error('Indica el periodo en una nueva vista previa.',409);
  // Serializa dos extractos solapados de una misma cuenta.
  await c.query('SELECT id FROM banco_cuentas WHERE id=$1 FOR UPDATE',[imp.cuenta_id]);
  // El archivo solo dice qué días hubo movimientos. Si la persona confirma que es el mes entero, los
  // días sin movimientos de los extremos quedan cubiertos y no se le vuelven a pedir.
  let {desde,hasta}=imp;
  if(req.body?.periodo){
   let p;try{p=validarPeriodoExtracto(req.body.periodo.desde,req.body.periodo.hasta);}catch(e){throw error(e.message);}
   if(p.desde>desde||p.hasta<hasta||p.hasta>=instanteMadrid(new Date()).fecha||p.desde.slice(0,7)!==desde.slice(0,7)||p.hasta.slice(0,7)!==hasta.slice(0,7))
    throw error('El periodo no corresponde a este extracto.');
   ({desde,hasta}=p);
   await c.query('UPDATE banco_importaciones SET periodo_inicio=$2::date,periodo_fin=$3::date WHERE id=$1',[imp.id,desde,hasta]);
  }
  const solapados=await periodosConfirmados(c,imp.cuenta_id,desde,hasta);
  if(periodoYaImportado(solapados,desde,hasta))throw error(avisoPeriodoImportado,409);
  const n=normalizarExtracto(imp.contenido,imp.mapa);if(n.errores.length)throw error('El archivo contiene errores.');
  const existentes=await repetidosEnCuenta(c,imp.cuenta_id,desde,hasta,n.movimientos);
  let nuevos=0;
  for(const m of n.movimientos.filter(m=>!existentes.has(m.huella))){const r=await c.query('INSERT INTO banco_movimientos(cuenta_id,importacion_id,fecha,concepto,importe,saldo,referencia,huella,fecha_valor) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9) ON CONFLICT(cuenta_id,huella) WHERE NOT anulado DO NOTHING RETURNING id',[imp.cuenta_id,imp.id,m.fecha,m.concepto,m.importe,m.saldo,m.referencia,m.huella,m.fecha_valor??null]);nuevos+=r.rows.length;}
  const duplicados=n.movimientos.length-nuevos;
  const completo=desde===imp.mes+'-01'&&hasta===finMesExtracto(imp.mes);
  await c.query("UPDATE banco_importaciones SET estado='confirmada',nuevos=$2,duplicados=$3,completo=$4,confirmado_en=now() WHERE id=$1",[imp.id,nuevos,duplicados,completo]);
  await c.query('UPDATE banco_cuentas SET mapa=$2 WHERE id=$1',[imp.cuenta_id,JSON.stringify(imp.mapa)]);
  if(imp.formato&&imp.huella_plantilla)await c.query(`INSERT INTO banco_plantillas(banco,formato,huella,mapa,autor)
   SELECT banco,$2,$3,$4,$5 FROM banco_cuentas WHERE id=$1
   ON CONFLICT(banco,formato,huella) DO UPDATE SET mapa=excluded.mapa,autor=excluded.autor,actualizado=NOW()`,
   [imp.cuenta_id,imp.formato,imp.huella_plantilla,JSON.stringify(imp.mapa),req.user.username]);

  await auditar(c,'importar',imp.id,req.user.username,{nuevos,duplicados});return {nuevos,duplicados};
 });
 if(importada.nuevos>0){
  try{await ejecutarAutomaticosDeImportacion(req.body.id);}
  catch(e){console.error('[Bancos] automatización detenida:',e.message);
   importada.aviso='El extracto se importó. Las reglas automáticas requieren revisión.';}
 }
 return importada;
 }));
 app.post(ruta+'/anular-importacion',permiso,wrap(async req=>transaccion(pool,async c=>{
  if(!/^[0-9a-f-]{36}$/.test(String(req.body?.id||'')))throw error('Importación no válida.');
  const imp=(await c.query('SELECT * FROM banco_importaciones WHERE id=$1 FOR UPDATE',[req.body.id])).rows[0];if(!imp)throw error('Importación no encontrada.',404);
  await c.query('SELECT id FROM banco_cuentas WHERE id=$1 FOR UPDATE',[imp.cuenta_id]);
  await c.query('SELECT id FROM banco_movimientos WHERE importacion_id=$1 ORDER BY id FOR UPDATE',[imp.id]);
  if((await c.query(`SELECT m.id FROM banco_movimientos m WHERE m.importacion_id=$1 AND NOT (${noConciliado('m')})`,[imp.id])).rows.length)throw error('Deshaz primero las conciliaciones de este extracto.',409);
  if((await c.query('SELECT id FROM banco_movimientos WHERE importacion_id=$1 AND traspaso_con IS NOT NULL LIMIT 1',[imp.id])).rows.length)
    throw error('Desvincula primero los traspasos de este extracto.',409);
  await c.query('UPDATE banco_movimientos SET anulado=true WHERE importacion_id=$1',[imp.id]);
  await c.query("UPDATE banco_importaciones SET estado='anulada',completo=false WHERE id=$1",[imp.id]);
  await auditar(c,'anular_importacion',imp.id,req.user.username);return {};
 })));
 app.get(ruta+'/facturas-por-reclamar',permiso,wrap(async req=>{
  const mes=req.query.mes,cuenta=req.query.cuenta?entero(req.query.cuenta):null;
  if(!mesValido(mes)||req.query.cuenta&&!cuenta)throw error('Selecciona un mes y una cuenta válidos.');
  const {rows}=await pool.query(`SELECT r.*,m.cuenta_id,m.fecha::text AS fecha,m.importe,c.empresa,c.banco,c.ultimos4
   FROM banco_facturas_pendientes r JOIN banco_movimientos m ON m.id=r.movimiento_id
   JOIN banco_cuentas c ON c.id=m.cuenta_id
   WHERE r.periodo<=$1 AND ($2::integer IS NULL OR m.cuenta_id=$2) AND r.estado IN ('pendiente','reclamada')
    AND NOT m.anulado AND m.traspaso_con IS NULL AND ${noConciliado('m')}
   ORDER BY r.periodo,m.fecha,m.id`,[mes,cuenta]);
  return {data:rows};
 }));
 app.post(ruta+'/factura-por-reclamar',permiso,wrap(req=>transaccion(pool,async c=>{
  const id=entero(req.body?.id),estado=req.body?.estado;
  if(!id||!['pendiente','reclamada','recibida','retirada'].includes(estado))throw error('Indica el movimiento y el estado de la factura.');
  const m=(await c.query(`SELECT m.*,cuenta.empresa FROM banco_movimientos m JOIN banco_cuentas cuenta ON cuenta.id=m.cuenta_id
   WHERE m.id=$1 AND NOT m.anulado AND m.importe<0 FOR UPDATE OF m`,[id])).rows[0];
  if(!m)throw error('Cargo no encontrado.',404);
  if(m.traspaso_con||!(await c.query(`SELECT 1 FROM banco_movimientos m WHERE m.id=$1 AND ${noConciliado('m')}`,[id])).rows.length)
   throw error('El cargo ya está vinculado.',409);
  const categoria=sugerenciaMovimiento(m)?.categoria||m.categoria;
  if(referenciaTpv(m)||estadoPropuestaNomina(m)||entreEmpresasDocumentadas.has(id)||
     ['Nómina',gastos[0],gastos[2],gastos[3],gastos[4],gastos[5],'Transferencia entre cuentas',traspaso].includes(categoria)||
     (await estadoNominas?.([m],req.user))?.has(String(id)))throw error('Este cargo no corresponde a una factura de proveedor.');
  if(estado==='retirada'){
   await c.query("UPDATE banco_facturas_pendientes SET estado='retirada',actualizado_en=now() WHERE movimiento_id=$1",[id]);
   await auditar(c,'retirar_aviso_factura',id,req.user.username);
   return {};
  }
  const proveedor=String(req.body.proveedor||'').trim(),tipo=req.body.tipo,periodo=req.body.periodo;
  const local=req.body.local?canonizarLocal(req.body.local):null;
  if(!proveedor||proveedor.length>150||!tiposFacturaPendiente.includes(tipo)||!mesValido(periodo))
   throw error('Indica el proveedor, el tipo de gasto y el mes de la factura.');
  if(req.body.local&&(!local||!(await c.query(`SELECT 1 FROM facturas_locales
   WHERE empresa=$1 AND COALESCE(NULLIF(local_contable,''),local)=$2`,[m.empresa,local])).rows.length))
   throw error('Elige un local de este titular o deja el local sin asignar.');
  await c.query(`INSERT INTO banco_facturas_pendientes (movimiento_id,proveedor,tipo,periodo,local,estado)
   VALUES($1,$2,$3,$4,$5,$6) ON CONFLICT(movimiento_id) DO UPDATE SET proveedor=excluded.proveedor,
    tipo=excluded.tipo,periodo=excluded.periodo,local=excluded.local,estado=excluded.estado,actualizado_en=now()`,
   [id,proveedor,tipo,periodo,local,estado]);
  await auditar(c,'seguimiento_factura',id,req.user.username,{proveedor,tipo,periodo,local,estado});
  return {};
 })));
 app.get(ruta+'/movimientos',permiso,wrap(req=>movimientosDelMes(entero(req.query.cuenta),req.query.mes,req.user)));
 async function movimientosDelMes(cuenta,mes,usuario){
  if(!cuenta||!mesValido(mes))throw error('Selecciona cuenta y mes.');
  const desde=mes+'-01',params=[cuenta,desde];
  const data=(await pool.query(`SELECT m.*,m.fecha::text AS fecha,c.empresa,x.factura_id,x.facturas_ids,grupo.principal_id AS resumen_id,
    auto.id AS automatico_id, auto.regla AS regla_automatica,
    CASE WHEN aviso.movimiento_id IS NOT NULL AND aviso.estado<>'retirada' THEN to_jsonb(aviso) END AS aviso_factura,
    COALESCE(p.cantidad,0)>0 AS coincidencia_exacta,COALESCE(p.cantidad,0) AS coincidencias,p.propuesta AS propuesta_clara,COALESCE(p.ticket_del_dia,false) AS ticket_del_dia
    FROM banco_movimientos m JOIN banco_cuentas c ON c.id=m.cuenta_id
    LEFT JOIN banco_cargos_resumen grupo ON grupo.movimiento_id=m.id
    LEFT JOIN banco_facturas_pendientes aviso ON aviso.movimiento_id=m.id
    LEFT JOIN LATERAL (SELECT MIN(b.factura_id) AS factura_id, array_agg(b.factura_id ORDER BY b.factura_id) AS facturas_ids
      FROM banco_conciliaciones b WHERE b.movimiento_id=COALESCE(grupo.principal_id,m.id)) x ON TRUE
    ${candidatosPorCargo}
    LEFT JOIN banco_automaticos auto ON auto.deshecho_en IS NULL AND (auto.movimiento=m.id OR auto.opuesto=m.id)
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
  const [reglas,editadas,comercios,nominas]=await Promise.all([
    reglasConcepto(pool),reglasEditadas(pool),pool.query('SELECT comercio,local FROM banco_comercios_tpv'),
    pool.query('SELECT empresa,nombre,local FROM banco_nominas_local')
  ]);
  const localesTpv=new Map(comercios.rows.map(x=>[x.comercio,x.local]));
  const localesNomina=new Map(nominas.rows.map(n=>[JSON.stringify([n.empresa,n.nombre]),n.local]));
  const manuales=new Map(data.map(m=>[String(m.id),sugerenciaReglaEditada(m,editadas)]));
  const buscarOpuesto=data.filter(m=>!m.revisado&&!m.factura_id&&!m.traspaso_con&&
   (manuales.get(String(m.id))?.criterio.destino||(buscarOpuestoPorConcepto(m)?traspaso:null))===traspaso);
  const pares=buscarOpuesto.length?(await pool.query(`SELECT m.id AS movimiento_id,o.id,o.cuenta_id,o.fecha::text AS fecha,
    o.importe,c.empresa,c.banco,c.ultimos4,COUNT(*) OVER(PARTITION BY m.id) AS candidatos,
    NOT EXISTS (SELECT 1 FROM banco_movimientos t WHERE t.id<>m.id AND t.cuenta_id<>o.cuenta_id AND t.importe=m.importe
      AND t.fecha BETWEEN o.fecha-3 AND o.fecha+3 AND NOT t.anulado AND NOT t.revisado
      AND t.traspaso_con IS NULL AND ${noConciliado('t')}) AS inversa_unica FROM banco_movimientos m
    JOIN banco_movimientos o ON o.cuenta_id<>m.cuenta_id AND o.importe=-m.importe
      AND o.fecha BETWEEN m.fecha-3 AND m.fecha+3
    JOIN banco_cuentas c ON c.id=o.cuenta_id
    WHERE m.id=ANY($1::bigint[]) AND NOT o.anulado AND o.traspaso_con IS NULL
      AND (NOT o.revisado OR o.categoria='Transferencia entre cuentas')
      AND ${noConciliado('o')}`,[buscarOpuesto.map(x=>x.id)])).rows:[];
  const parejas=new Map(pares.filter(p=>Number(p.candidatos)===1&&p.inversa_unica).map(p=>[String(p.movimiento_id),p]));
  const otrosIds=data.map(m=>entreEmpresasDocumentadas.get(Number(m.id))).filter(Boolean);
  const otras=otrosIds.length?(await pool.query(`SELECT o.id,o.cuenta_id,o.fecha::text AS fecha,o.importe,c.empresa,c.banco,c.ultimos4
   FROM banco_movimientos o JOIN banco_cuentas c ON c.id=o.cuenta_id
   WHERE o.id=ANY($1::bigint[]) AND NOT o.anulado AND NOT o.revisado AND o.traspaso_con IS NULL AND ${noConciliado('o')}`,[otrosIds])).rows:[];
  const otrasPorId=new Map(otras.map(m=>[Number(m.id),m]));
  const enlazados=data.filter(m=>m.traspaso_con).map(m=>m.traspaso_con);
  const vinculados=new Map(enlazados.length?(await pool.query(`SELECT o.id,o.cuenta_id,o.fecha::text AS fecha,
   o.importe,c.banco,c.ultimos4 FROM banco_movimientos o JOIN banco_cuentas c ON c.id=o.cuenta_id
   WHERE o.id=ANY($1::bigint[])`,[enlazados])).rows.map(p=>[String(p.id),p]):[]);
  const posiblesTraspasos=new Set(buscarOpuesto.map(x=>String(x.id)));
  const titulares=data.some(m=>/^(?:TRANSF|TRANSFERENCIA)/i.test(m.concepto))?
   await titularesGrupo(pool):[];
  const remesas=await estadoNominas?.(data,usuario)||new Map();
  for(const m of data){
    const estado=remesas.get(String(m.id));
    if(estado&&typeof estado==='object')m.nomina_propuesta=estado;
    m.revision_nomina=m.nomina_propuesta?.titulo||estado||estadoPropuestaNomina(m);
    m.sugerencia=m.factura_id||m.revisado?null:sugerenciaMovimiento(m,reglas);
    const tpv=referenciaTpv(m);
    if(tpv){
     m.fecha_venta_tpv=tpv.fecha;
     const local=m.clasificacion_local||localesTpv.get(tpv.comercio)||null;
     if(!m.revisado&&!m.factura_id)m.sugerencia={...tpv,local};
     if(local){
      const nombre=local.replace(/^La Tapeta - /,'');
      m.concepto_visible=(tpv.tipo==='cobros-tpv'?'Abono TPV':'Comisión TPV')+' ('+nombre+')';
     }
    }
    const nomina=datosNomina(m);
    if(nomina&&m.sugerencia?.categoria==='Sueldos y nóminas'){
     m.sugerencia.local=canonizarLocal(m.nomina_propuesta?.local)||localesNomina.get(JSON.stringify([m.empresa,nomina.nombre]))||null;
     m.sugerencia.periodo=nomina.periodo;
    }
    const remesa=periodoRemesaSalarial(m);
    if(remesa&&!m.revisado&&!m.factura_id&&!m.traspaso_con){
     m.revision_nomina=m.revision_nomina||'Remesa de nóminas';
     m.sugerencia={categoria:gastos[2],periodo:remesa};
    }
    const fijo=proveedorFijo(m);
    m.fijo=!m.factura_id&&!m.traspaso_con?fijo:null;
    if(fijo)m.tipo_suministro=tipoFacturaPendiente(fijo);
    if(m.fijo)m.tipo_fijo=tipoFijo(m.fijo);
    if(m.traspaso_con)m.pareja=vinculados.get(String(m.traspaso_con))||null;
    if(posiblesTraspasos.has(String(m.id))){
     m.pareja=parejas.get(String(m.id))||null;
     m.sugerencia=m.pareja?{categoria:traspaso}:null;
     m.transferencia_pendiente=!m.pareja;
    }
    const titularDestino=destinoTitularGrupo(m,titulares);
    const otra=otrasPorId.get(entreEmpresasDocumentadas.get(Number(m.id)))||m.pareja;
    if(!m.revisado&&!m.factura_id&&!m.traspaso_con&&otra?.empresa&&otra.empresa!==m.empresa&&
       Number(otra.importe)===-Number(m.importe)&&Math.abs(Date.parse(otra.fecha)-Date.parse(m.fecha))<=3*86400000){
     m.entre_empresas={pareja:otra,subtipo:'Pendiente de identificar',subtipos:['Préstamo','Pago de factura de Oficina','Devolución','Otro']};
     m.pareja=null;m.sugerencia=null;m.transferencia_pendiente=false;
    }
    if(!m.revisado&&!m.factura_id&&!m.traspaso_con&&titularDestino&&!m.entre_empresas){
     m.entre_empresas={destino:titularDestino,pareja:null,subtipo:'Pendiente de identificar',subtipos:['Préstamo','Pago de factura de Oficina','Devolución','Otro']};
     m.sugerencia=null;m.transferencia_pendiente=false;
    }
    if(m.entre_empresas){m.revision_nomina=null;m.nomina_propuesta=null;}
    const regla=manuales.get(String(m.id));
    if(regla&&!m.revisado&&!m.factura_id&&!m.traspaso_con&&regla.criterio.destino!==traspaso){
     m.sugerencia={categoria:regla.criterio.destino==='Factura de proveedor'?'Pago a proveedor':regla.criterio.destino,regla:regla.clave};
     m.regla_sombra=regla.nombre;
    }
    if(m.revision_nomina||m.entre_empresas||posiblesTraspasos.has(String(m.id))||(regla&&regla.criterio.destino!=='Factura de proveedor')||!sePuedeBuscarFactura(m,reglas))
     Object.assign(m,{coincidencias:0,coincidencia_exacta:false,propuesta_clara:null,ticket_del_dia:false});
  }
  const resumenCategorias=(await pool.query(`SELECT categoria,COALESCE(parte->>'local',clasificacion_local) AS local,clasificacion_modelo AS modelo,
    CASE WHEN importe<0 THEN 'salida' ELSE 'entrada' END AS signo,COUNT(*)::int AS movimientos,
    SUM(COALESCE((parte->>'importe')::bigint,importe))::text AS importe FROM banco_movimientos
    LEFT JOIN LATERAL jsonb_array_elements(clasificacion_reparto) AS parte ON true
    WHERE cuenta_id=$1 AND NOT anulado AND revisado AND traspaso_con IS NULL
    AND categoria NOT IN ('Traspaso interno','Transferencia entre cuentas')
    AND fecha >= $2::date AND fecha < $2::date+interval '1 month'
    GROUP BY categoria,local,clasificacion_modelo,signo ORDER BY categoria,local,modelo,signo`,params)).rows;
  const tpvDiario=(await pool.query(`SELECT clasificacion_fecha::text AS fecha,clasificacion_local AS local,
    BOOL_AND(concepto ~* '^[[:space:]]*(ON|C[.])[[:space:]]') AS fecha_venta,
    SUM(CASE WHEN importe>0 THEN importe ELSE 0 END)::text AS abonos,
    SUM(CASE WHEN importe<0 THEN -importe ELSE 0 END)::text AS comisiones
    FROM banco_movimientos WHERE cuenta_id=$1 AND NOT anulado AND revisado AND clasificacion_comercio IS NOT NULL
      AND clasificacion_fecha >= $2::date AND clasificacion_fecha < $2::date+interval '1 month'
    GROUP BY clasificacion_fecha,clasificacion_local ORDER BY clasificacion_fecha DESC,clasificacion_local`,params)).rows;
  const cierre=(await pool.query('SELECT autor,cerrado_en FROM banco_cierres_conciliacion WHERE cuenta_id=$1 AND mes=$2',[cuenta,mes])).rows[0]||null;
  return {data,importaciones,resumenCategorias,tpvDiario,cierre,cobertura:coberturaExtractos(periodos,desde,[finMesExtracto(mes),hoy].sort()[0])};
 }
 async function propuestasDelMes(db,cuenta,mes,contexto){
  if(!cuenta||!mesValido(mes))throw error('Selecciona cuenta y mes.');
  const [movs,reglas,editadas]=await Promise.all([
   db.query(`SELECT m.*,m.fecha::text AS fecha,c.empresa
    FROM banco_movimientos m JOIN banco_cuentas c ON c.id=m.cuenta_id
    WHERE m.cuenta_id=$1 AND NOT m.anulado AND m.importe<0
      AND m.fecha >= $2::date AND m.fecha < $2::date+interval '1 month'
      AND ${noConciliado('m')}
    ORDER BY m.id`,[cuenta,mes+'-01']),
   reglasConcepto(db),reglasEditadas(db)
  ]);
  const nominas=await estadoNominas?.(movs.rows)||new Map();
  const titulares=await titularesGrupo(db);
  const filas=movs.rows.filter(m=>{
   const editada=sugerenciaReglaEditada(m,editadas);
   return !entreEmpresasDocumentadas.has(Number(m.id))&&!destinoTitularGrupo(m,titulares)&&!nominas.has(String(m.id))&&!estadoPropuestaNomina(m)&&!m.clasificacion_nota?.trim()&&!buscarOpuestoPorConcepto(m)&&(!editada||editada.criterio.destino==='Factura de proveedor')&&sePuedeBuscarFactura(m,reglas);
  });
  if(!filas.length)return [];
  const [facturas,descartes,gruposDescartados]=await Promise.all([
   db.query(`SELECT f.* FROM facturas f WHERE ${titularesValidos('$1')} AND (f.total>0 OR f.total<0 AND f.tipo='factura')
    AND COALESCE(f.tipo,'')<>'albaran' AND ${PAGO_SIN_JUSTIFICAR('f')} AND ${FACTURA_CONCILIABLE}
    AND (f.fecha>=($2::date-90)::text OR f.vencimiento>=($2::date-90)::text)
    AND f.fecha<=($2::date+interval '2 months')::date::text`,[filas[0].empresa,mes+'-01']),
   db.query('SELECT movimiento_id,factura_id FROM banco_propuestas_descartadas WHERE movimiento_id=ANY($1::bigint[])',
    [filas.map(m=>m.id)]),
   db.query('SELECT movimiento_id,facturas FROM banco_grupos_descartados WHERE movimiento_id=ANY($1::bigint[])',
    [filas.map(m=>m.id)])
  ]);
  const porMovimiento=new Map(filas.map(m=>[Number(m.id),m]));
  for(const d of descartes.rows){
   const m=porMovimiento.get(Number(d.movimiento_id));
   (m.descartadas??=new Set()).add(Number(d.factura_id));
  }
  for(const d of gruposDescartados.rows){
   const m=porMovimiento.get(Number(d.movimiento_id));
   (m.gruposDescartados??=new Set()).add(d.facturas);
  }
  const conAbonos=facturas.rows.map(f=>f.empresa===filas[0].empresa?f:
   {...f,empresa_original:f.empresa,empresa:filas[0].empresa});
  // Los abonos solo entran en su propia regla: ni en las demás ni en los automáticos.
  const elegibles=conAbonos.filter(f=>Number(f.total)>0);
  const porFactura=new Map(conAbonos.map(f=>[Number(f.id),f]));
  if(contexto)Object.assign(contexto,{elegibles,conAbonos,porFactura,filas});
  return propuestasAltaConfianza(filas,elegibles,m=>reciboConAbonos(m,conAbonos)).filter(p=>p.ids.every(id=>{
   const f=porFactura.get(id);
   return f&&!f.revisar&&!f.pago_revision&&!f.iva_aviso;
  })).map(p=>{
   const regla=p.conAbonos?null:reglaFactura(porMovimiento.get(p.movimiento_id),p.ids.map(id=>porFactura.get(id)),p);
   const avisos_documentos=p.ids.filter(id=>{
    const f=porFactura.get(id);
    return f.lineas_aviso||['dudas','descuadre'].includes(f.lineas_estado);
   });
   const documentos=p.ids.map(id=>{const f=porFactura.get(id);return {id,fecha:f.fecha,vencimiento:f.vencimiento};});
   return {...p,documentos,nivel:'propuesta',avisos_documentos,regla:sugerenciaReglaEditada(porMovimiento.get(p.movimiento_id),editadas)?.clave||regla?.clave||null};
  });
 }
 app.get(ruta+'/propuestas-lote',permiso,wrap(async req=>({
  data:await propuestasDelMes(pool,entero(req.query.cuenta),req.query.mes)
 })));
 app.post(ruta+'/propuestas-lote',permiso,wrap(async req=>transaccion(pool,async c=>{
  await c.query('SET TRANSACTION ISOLATION LEVEL SERIALIZABLE');
  const {cuenta,mes,seleccion}=req.body||{};
  if(!Array.isArray(seleccion)||!seleccion.length||seleccion.length>100)
   throw error('Selecciona entre 1 y 100 propuestas.');
  const nuevos=new Map((await propuestasDelMes(c,entero(cuenta),mes)).map(p=>[p.movimiento_id,p]));
  const usados=new Set();
  for(const fila of [...seleccion].sort((a,b)=>a.movimiento_id-b.movimiento_id)){
   const id=entero(fila.movimiento_id),p=nuevos.get(id);
   const ids=Array.isArray(fila.ids)?fila.ids.map(entero).sort((a,b)=>a-b):[];
   if(!p||usados.has(id)||ids.join(',')!==p.ids.join(','))
    throw error('Ha cambiado una propuesta. Actualiza la lista antes de confirmar.',409);
   usados.add(id);
   await conciliar(c,req,{movimiento_id:id,factura_ids:p.ids,propuesta:p});
  }
  return {conciliados:usados.size};
 })));
 const actorAutomatico={user:{username:'Automatización bancaria'}};
 const datosPreviosMovimiento=m=>Object.fromEntries(
  ['categoria','revisado','sin_factura','traspaso_con','clasificacion_local','clasificacion_periodo',
   'clasificacion_modelo','clasificacion_nota','clasificacion_fecha','clasificacion_comercio','clasificacion_reparto'].map(k=>[k,m[k]]));
 async function permitirAutomatico(c,cuenta,importe,hoy){
  const estado=(await c.query('SELECT maximo_automatico,automatizacion_pausada FROM banco_cuentas WHERE id=$1 FOR UPDATE',[cuenta])).rows[0];
  if(!estado||estado.automatizacion_pausada)return false;
  const {rows:[uso]}=await c.query(`WITH dias AS (
    SELECT (creado_en AT TIME ZONE 'Europe/Madrid')::date AS fecha,COUNT(*)::int AS n,SUM(ABS(importe)) AS total
    FROM banco_automaticos WHERE (cuenta_id=$1 OR opuesto IN (SELECT id FROM banco_movimientos WHERE cuenta_id=$1)) AND creado_en>=($2::date-28) AND deshecho_en IS NULL GROUP BY 1)
    SELECT COALESCE(SUM(total) FILTER(WHERE fecha=$2::date),0) AS total,
    COALESCE(SUM(n) FILTER(WHERE fecha=$2::date),0) AS numero,
    COALESCE(AVG(n) FILTER(WHERE fecha<$2::date),0) AS media FROM dias`,[cuenta,hoy]);
  if(Number(uso.total)+Math.abs(importe)<=Number(estado.maximo_automatico)&&
     Number(uso.numero)+1<=Math.max(20,Math.ceil(Number(uso.media)*3)))return true;
  await c.query("UPDATE banco_cuentas SET automatizacion_pausada='Límite diario de importe o volumen superado' WHERE id=$1",[cuenta]);
  await auditar(c,'pausar_automaticos',cuenta,actorAutomatico.user.username,{hoy,importe});
  return false;
 }
 async function registrarAutomatico(c,m,regla,motivo,detalle,opuesto=null){
  await c.query(`INSERT INTO banco_automaticos(movimiento,opuesto,cuenta_id,regla,importe,motivo,detalle,anterior)
   VALUES($1,$2,$3,$4,$5,$6,$7,$8)`,
   [m.id,opuesto?.id||null,m.cuenta_id,regla,m.importe,motivo,JSON.stringify(detalle),
    JSON.stringify([datosPreviosMovimiento(m),...(opuesto?[datosPreviosMovimiento(opuesto)]:[])])]);
  await auditar(c,'conciliacion_automatica',m.id,actorAutomatico.user.username,{regla,motivo,...detalle});
 }
 async function repartoDeNomina(db,m,periodo,{provisional=true,usarCostes=true}={}){
  const costes=usarCostes?await costesNominas?.(m.empresa,periodo)||[]:[];
  const validos=costes.filter(c=>Number.isSafeInteger(c.coste)&&c.coste>0&&canonizarLocal(c.local))
    .map(c=>({...c,local:canonizarLocal(c.local)}));
  if(validos.length)return {reparto:repartirPorCoste(Number(m.importe),validos),provisional:false};
  if(!provisional)return null;
  const {rows}=await db.query('SELECT cif FROM facturas_locales WHERE empresa=$1 AND cif IS NOT NULL',[m.empresa]);
  const titulares=[...new Set(rows.map(f=>normNif(f.cif)))];
  if(titulares.length!==1||titulares[0]!=='B70799135')return null;
  return {reparto:repartirPorCoste(Number(m.importe),TITULARES_LOCALES.B70799135.map(local=>({local,coste:1}))),provisional:true};
 }
 async function clasificacionesConocidas(db,{cuenta=null,mes=null,importacion=null,soloRegla=null,grupo=null,guardar=false,usuario}) {
  const {rows}=await db.query(`SELECT m.*,m.fecha::text AS fecha,bc.empresa
    FROM banco_movimientos m JOIN banco_cuentas bc ON bc.id=m.cuenta_id
    WHERE ($1::int IS NULL OR m.cuenta_id=$1) AND ($2::text IS NULL OR to_char(m.fecha,'YYYY-MM')=$2)
      AND ($3::uuid IS NULL OR m.importacion_id=$3) AND NOT m.anulado AND NOT m.revisado
      AND NOT m.sin_factura AND m.traspaso_con IS NULL AND ${noConciliado('m')}
      AND bc.automatizacion_pausada IS NULL
      AND NOT EXISTS (SELECT 1 FROM banco_automaticos a WHERE a.movimiento=m.id OR a.opuesto=m.id)
      AND NOT EXISTS (SELECT 1 FROM banco_cierres_conciliacion k WHERE k.cuenta_id=m.cuenta_id AND k.mes=to_char(m.fecha,'YYYY-MM'))
    ORDER BY m.id ${guardar?'FOR UPDATE OF m':''}`,[cuenta,mes,importacion]);
  const comercios=await db.query('SELECT comercio,local FROM banco_comercios_tpv');
  const nominas=await db.query('SELECT empresa,nombre,local FROM banco_nominas_local');
  const reglas=await reglasConcepto(db);
  const pausadas=new Set((await db.query('SELECT clave FROM banco_reglas_conciliacion WHERE pausada OR archivada_en IS NOT NULL')).rows.map(r=>r.clave));
  const contexto={
   comercios:new Map(comercios.rows.map(f=>[f.comercio,f.local])),
   nominas:new Map(nominas.rows.map(f=>[JSON.stringify([f.empresa,f.nombre]),f.local])),
   reglas
  };
  const nominasCotejadas=grupo==='nominas'&&rows.length ? await estadoNominas?.(rows,usuario) : null;
  const repartos=new Map();
  const data=[];
  for(const m of rows){
   let plan=planClasificacionConocida(m,contexto);
   if(grupo==='efectivo'&&!plan&&Number(m.importe)>0&&sugerenciaMovimiento(m)?.categoria==='Ingreso de efectivo'&&!m.clasificacion_nota?.trim()){
    const {rows:centros}=await db.query('SELECT local FROM facturas_locales WHERE empresa=$1',[m.empresa]);
    const texto=' '+normalizarBusqueda(m.concepto)+' ';
    const candidatos=[...new Set(centros.map(c=>canonizarLocal(c.local)).filter(l=>{
     const lugar=l&&normalizarBusqueda(l.split(' - ').at(-1));
     return lugar&&texto.includes(' '+lugar+' ');
    }))];
    if(candidatos.length===1)plan={clave:'clasificacion:ingreso-caja',categoria:'Ingreso de efectivo',
      local:candidatos[0],periodo:m.fecha.slice(0,7),motivo:'Ingreso de caja · sucursal indicada en el concepto'};
   }
   const cotejada=nominasCotejadas?.get(String(m.id));
   const remesa=grupo==='nominas'&&periodoRemesaSalarial(m);
   const individual=grupo==='nominas'&&Number(m.importe)<0&&datosNomina(m);
   const periodo=remesa||individual?.periodo||(cotejada?.cuadreExacto?cotejada.periodo:null);
   if(mesValido(periodo)&&!m.clasificacion_nota?.trim()&&!m.clasificacion_reparto&&(!plan||plan.categoria===gastos[2])){
    const local=canonizarLocal(cotejada?.cuadreExacto?cotejada.local:null)||(!remesa&&plan?.local)||null;
    if(local){
     const recibo=cotejada?.cuadreExacto?{empleado:cotejada.nombre,periodo:cotejada.periodo,local}:undefined;
     plan={clave:'clasificacion:nomina',categoria:gastos[2],local,periodo,motivo:'Nómina individual · local del empleado',recibo};
    }else{
     const claveReparto=JSON.stringify([m.empresa,periodo,Number(m.importe),Boolean(remesa)]);
     if(!repartos.has(claveReparto))repartos.set(claveReparto,await repartoDeNomina(db,m,periodo,{usarCostes:Boolean(remesa)}));
     const reparto=repartos.get(claveReparto);
     if(reparto?.reparto.length)plan={clave:'clasificacion:nomina-repartida',categoria:gastos[2],local:null,periodo,
      motivo:remesa?(reparto.provisional?'Remesa de nóminas · faltan los costes del periodo':'Remesa de nóminas · costes salariales del periodo'):'Empleado sin identificar · reparto provisional',...reparto};
    }
   }
   if(!plan||pausadas.has(plan.clave)||(soloRegla&&plan.clave!==soloRegla))continue;
   if(grupo==='nominas' && plan.categoria!=='Sueldos y nóminas')continue;
   if(grupo==='efectivo' && plan.categoria!=='Ingreso de efectivo')continue;
   if(grupo==='fijos' && (!proveedorFijo(m)||!plan.clave.startsWith('clasificacion:concepto:')))continue;
   if(guardar){
    await db.query(`INSERT INTO banco_reglas_conciliacion(clave,nombre,solo_propuesta) VALUES($1,$2,true)
      ON CONFLICT(clave) DO NOTHING`,[plan.clave,plan.categoria]);
    const regla=(await db.query('SELECT pausada,archivada_en FROM banco_reglas_conciliacion WHERE clave=$1 FOR UPDATE',[plan.clave])).rows[0];
    if(regla.pausada||regla.archivada_en)continue;
    await db.query(`UPDATE banco_movimientos SET categoria=$2,revisado=true,clasificacion_local=$3,
      clasificacion_periodo=$4,clasificacion_modelo=$5,clasificacion_fecha=$6,clasificacion_comercio=$7,
      clasificacion_reparto=$8::jsonb,clasificacion_nota=$9 WHERE id=$1`,
    [m.id,plan.categoria,plan.local,plan.periodo,plan.modelo||null,plan.fecha||null,plan.comercio||null,
     plan.reparto?JSON.stringify(plan.reparto):null,plan.provisional?'Reparto provisional':null]);
    const {recibo,...clasificacion}=plan;
    await registrarAutomatico(db,m,plan.clave,'Clasificación de un movimiento identificado',
     {...clasificacion,recalculoPermitido:Boolean(remesa)&&plan.clave==='clasificacion:nomina-repartida'&&plan.provisional===true});
   }
   data.push({id:m.id,fecha:m.fecha,concepto:m.concepto,importe:m.importe,categoria:plan.categoria,local:plan.local,periodo:plan.periodo,modelo:plan.modelo,motivo:plan.motivo,reparto:plan.reparto,provisional:plan.provisional,recibo:plan.recibo});
  }
  return {total:data.length,data};
 }
 for(const metodo of ['get','post'])app[metodo](ruta+'/clasificaciones-conocidas',permiso,wrap(async req=>{
  const datos=metodo==='get'?req.query:req.body;
  const cuenta=entero(datos?.cuenta),mes=datos?.mes,grupo=datos?.grupo||null;
  if(!cuenta||!mesValido(mes))throw error('Selecciona cuenta y mes.');
  if(grupo&&!['nominas','efectivo','fijos'].includes(grupo))throw error('Grupo no disponible.');
  const conHuella=plan=>({...plan,huella:hash(JSON.stringify([cuenta,mes,grupo,plan.data]))});
  if(metodo==='get')return conHuella(await clasificacionesConocidas(pool,{cuenta,mes,grupo,usuario:req.user}));
  return transaccion(pool,async c=>{
   await c.query('SET TRANSACTION ISOLATION LEVEL SERIALIZABLE');
   const plan=conHuella(await clasificacionesConocidas(c,{cuenta,mes,grupo,usuario:req.user}));
   if(plan.huella!==datos.huella)throw error('Los movimientos han cambiado. Abre otra vez la vista previa.',409);
   return clasificacionesConocidas(c,{cuenta,mes,grupo,guardar:true,usuario:req.user});
  });
 }));
 async function actualizarRepartosProvisionales(){
  if(!recalculoNominas)return;
  return transaccion(pool,async db=>{
   const {rows}=await db.query(`SELECT m.*,m.fecha::text AS fecha,bc.empresa,a.id AS automatico_id,a.detalle
    FROM banco_automaticos a JOIN banco_movimientos m ON m.id=a.movimiento JOIN banco_cuentas bc ON bc.id=m.cuenta_id
    WHERE a.regla='clasificacion:nomina-repartida' AND a.deshecho_en IS NULL AND (a.detalle->>'provisional')='true'
      AND (a.detalle->>'recalculoPermitido')='true' AND a.importe=m.importe
      AND m.revisado AND NOT m.anulado AND m.categoria='Sueldos y nóminas' AND m.clasificacion_nota='Reparto provisional'
      AND m.clasificacion_periodo=a.detalle->>'periodo' AND m.clasificacion_reparto=a.detalle->'reparto'
      AND NOT EXISTS(SELECT 1 FROM banco_cierres_conciliacion k WHERE k.cuenta_id=m.cuenta_id AND k.mes=to_char(m.fecha,'YYYY-MM'))
    ORDER BY m.id FOR UPDATE OF a,m SKIP LOCKED`);
   for(const m of rows){
    if(!periodoRemesaSalarial(m))continue;
    const actualizado=await repartoDeNomina(db,m,m.clasificacion_periodo,{provisional:false});
    if(!actualizado?.reparto.length)continue;
    const recalculo={periodo:m.clasificacion_periodo,antes:m.clasificacion_reparto,despues:actualizado.reparto,
     fecha:new Date().toISOString()};
    await db.query("UPDATE banco_movimientos SET clasificacion_reparto=$2::jsonb,clasificacion_nota=NULL WHERE id=$1",[m.id,JSON.stringify(actualizado.reparto)]);
    await db.query("UPDATE banco_automaticos SET detalle=$2::jsonb WHERE id=$1",[m.automatico_id,JSON.stringify({...m.detalle,...actualizado,recalculo})]);
    await auditar(db,'recalcular_reparto_nomina',m.id,actorAutomatico.user.username,
     recalculo);
   }
  });
 }
 const reglaReferenciaExacta='conciliacion:referencia-exacta';
 async function planReferenciasExactas(db,{cuenta=null,mes=null,importacion=null,bloquear=false}) {
  const {rows}=await db.query(`SELECT m.*,m.fecha::text AS fecha,c.empresa,p.propuesta
   FROM banco_movimientos m JOIN banco_cuentas c ON c.id=m.cuenta_id
   LEFT JOIN LATERAL (SELECT NULL::int AS factura_id) x ON TRUE
   ${candidatosPorCargo}
   WHERE ($1::int IS NULL OR m.cuenta_id=$1) AND ($2::text IS NULL OR to_char(m.fecha,'YYYY-MM')=$2)
    AND ($3::uuid IS NULL OR m.importacion_id=$3) AND NOT m.anulado AND NOT m.revisado
    AND ${noConciliado('m')} AND p.propuesta IS NOT NULL AND c.automatizacion_pausada IS NULL
    AND NOT EXISTS(SELECT 1 FROM banco_automaticos a WHERE a.movimiento=m.id OR a.opuesto=m.id)
    AND NOT EXISTS(SELECT 1 FROM banco_cierres_conciliacion k WHERE k.cuenta_id=m.cuenta_id AND k.mes=to_char(m.fecha,'YYYY-MM'))
    AND NOT EXISTS(SELECT 1 FROM banco_reglas_conciliacion r WHERE r.clave=$4 AND (r.pausada OR r.archivada_en IS NOT NULL))
   ORDER BY m.id ${bloquear?'FOR UPDATE OF m':''}`,[cuenta,mes,importacion,reglaReferenciaExacta]);
  if(!rows.length)return [];
  const reglas=await reglasConcepto(db),editadas=await reglasEditadas(db),titulares=await titularesGrupo(db);
  const nominas=await estadoNominas?.(rows)||new Map();
  const facturas=new Map((await db.query('SELECT * FROM facturas WHERE id=ANY($1::int[])',
   [rows.map(m=>m.propuesta.id)])).rows.map(f=>[f.id,f]));
  const planes=[];
  for(const m of rows){
   const f=facturas.get(m.propuesta.id);
   if(!f||f.empresa!==m.empresa||!sinAvisosParaAutomatico(f)||['error','revisar'].includes(f.iva_estado)||
    entreEmpresasDocumentadas.has(Number(m.id))||destinoTitularGrupo(m,titulares)||buscarOpuestoPorConcepto(m)||
    nominas.has(String(m.id))||estadoPropuestaNomina(m)||!sePuedeBuscarFactura(m,reglas)||sugerenciaReglaEditada(m,editadas))continue;
   planes.push({m,f});
  }
  return planes;
 }
 function vistaReferenciasExactas(plan) {
  const data=plan.map(({m,f})=>({id:m.id,fecha:m.fecha,concepto:m.concepto,importe:m.importe,
   factura:f.id,proveedor:f.proveedor,numero:f.numero_factura}));
  return {data,total:data.length,huella:hash(JSON.stringify(data))};
 }
 async function aplicarReferenciasExactas(c,plan) {
  if(!plan.length)return 0;
  await c.query(`INSERT INTO banco_reglas_conciliacion(clave,nombre,solo_propuesta) VALUES($1,$2,true)
   ON CONFLICT(clave) DO NOTHING`,[reglaReferenciaExacta,'Factura e importe exactos']);
  const vigente=(await c.query('SELECT pausada,archivada_en FROM banco_reglas_conciliacion WHERE clave=$1 FOR UPDATE',[reglaReferenciaExacta])).rows[0];
  if(vigente.pausada||vigente.archivada_en)return 0;
  const hoy=instanteMadrid(new Date()).fecha;
  let total=0;
  for(const {m,f} of plan){
   if(!await permitirAutomatico(c,m.cuenta_id,Math.abs(Number(m.importe)),hoy))continue;
   const bloqueada=(await c.query('SELECT * FROM facturas WHERE id=$1 FOR UPDATE',[f.id])).rows[0];
   if(!bloqueada||!sinAvisosParaAutomatico(bloqueada)||bloqueada.empresa!==m.empresa||
    bloqueada.numero_factura!==f.numero_factura||Math.round(Number(bloqueada.total)*100)!==-Number(m.importe))continue;
   await conciliar(c,actorAutomatico,{movimiento_id:m.id,factura_ids:[f.id]});
   await registrarAutomatico(c,m,reglaReferenciaExacta,'Factura e importe exactos',{facturas:[f.id]});
   total++;
  }
  return total;
 }
 for(const metodo of ['get','post'])app[metodo](ruta+'/conciliaciones-exactas',permiso,wrap(async req=>{
  const datos=metodo==='get'?req.query:req.body;
  const cuenta=entero(datos?.cuenta),mes=datos?.mes;
  if(!cuenta||!mesValido(mes))throw error('Selecciona cuenta y mes.');
  if(metodo==='get')return vistaReferenciasExactas(await planReferenciasExactas(pool,{cuenta,mes}));
  return transaccion(pool,async c=>{
   await c.query('SET TRANSACTION ISOLATION LEVEL SERIALIZABLE');
   const plan=await planReferenciasExactas(c,{cuenta,mes,bloquear:true});
   if(vistaReferenciasExactas(plan).huella!==datos.huella)throw error('La lista cambió. Abre otra vez la vista previa.',409);
   return {total:await aplicarReferenciasExactas(c,plan)};
  });
 }));
 async function ejecutarAutomaticosDeImportacion(importacion){
  await transaccion(pool,async c=>{
   await c.query('SET TRANSACTION ISOLATION LEVEL SERIALIZABLE');
   await clasificacionesConocidas(c,{importacion,guardar:true});
   await aplicarReferenciasExactas(c,await planReferenciasExactas(c,{importacion,bloquear:true}));
  });
  if(!(await pool.query("SELECT 1 FROM banco_reglas_conciliacion WHERE estado='automatica' LIMIT 1")).rows.length)return;
  const {rows}=await pool.query(`SELECT m.id FROM banco_movimientos m WHERE m.importacion_id=$1
   AND NOT m.anulado AND NOT m.revisado ORDER BY m.id LIMIT 200`,[importacion]);
  for(const {id} of rows){
   await transaccion(pool,async c=>{
    await c.query('SET TRANSACTION ISOLATION LEVEL SERIALIZABLE');
    const m=(await c.query(`SELECT m.*,m.fecha::text AS fecha,bc.empresa,bi.confirmado_en
     FROM banco_movimientos m JOIN banco_cuentas bc ON bc.id=m.cuenta_id
     JOIN banco_importaciones bi ON bi.id=m.importacion_id
     WHERE m.id=$1 AND NOT m.anulado AND NOT m.revisado AND NOT m.sin_factura AND m.traspaso_con IS NULL
      AND ${noConciliado('m')} FOR UPDATE OF m`,[id])).rows[0];
    if(!m||m.clasificacion_nota?.trim()||sugerenciaReglaEditada(m,await reglasEditadas(c)))return;
    const mes=m.fecha.slice(0,7),hoy=instanteMadrid(new Date()).fecha;
    if((await c.query('SELECT 1 FROM banco_cierres_conciliacion WHERE cuenta_id=$1 AND mes=$2',[m.cuenta_id,mes])).rows.length)return;
    const tpv=referenciaTpv(m);
    let local=null,propuesta=null,contexto={},opuesto=null;
    let regla;
    if(tpv){
     local=(await c.query('SELECT local FROM banco_comercios_tpv WHERE comercio=$1',[tpv.comercio])).rows[0]?.local;
     regla=reglaTpv(m,local)?.clave;
    }else if(buscarOpuestoPorConcepto(m)){
     // Una transferencia necesita un único opuesto y la coincidencia inversa también ha de ser única.
     regla='traspaso';
    }else{
     propuesta=(await propuestasDelMes(c,m.cuenta_id,mes,contexto)).find(p=>p.movimiento_id===Number(m.id));
     regla=propuesta?.regla;
    }
    if(!regla)return;
    const activa=(await c.query(`SELECT clave FROM banco_reglas_conciliacion
      WHERE clave=$1 AND estado='automatica' AND criterio IS NULL AND NOT solo_propuesta AND NOT pausada AND archivada_en IS NULL AND activada_en<=$2 FOR UPDATE`,[regla,m.confirmado_en])).rows[0];
    if(!activa)return;
    const hist=(await c.query(`SELECT detalle FROM banco_reglas_conciliacion_eventos
     WHERE regla=$1 AND resultado='acierto' ORDER BY id DESC LIMIT 20`,[regla])).rows.map(r=>r.detalle);
    const importes=hist.map(h=>Number(h.importe)).filter(x=>Number.isSafeInteger(x)&&x>0);
    const importe=Math.abs(Number(m.importe));
    if(tpv){
     if(importes.length<20||importe<Math.min(...importes)||importe>Math.max(...importes)||
      !await permitirAutomatico(c,m.cuenta_id,importe,hoy))return;
     await c.query(`UPDATE banco_movimientos SET categoria=$2,revisado=true,clasificacion_local=$3,
      clasificacion_periodo=LEFT($4::text,7),clasificacion_fecha=$4::text::date,clasificacion_comercio=$5 WHERE id=$1`,
       [m.id,tpv.categoria,local,tpv.fecha,tpv.comercio]);
     await registrarAutomatico(c,m,regla,'Patrón exacto y dentro del rango observado',{local,comercio:tpv.comercio,fecha:tpv.fecha});
     return;
    }
    if(regla==='traspaso'){
     if(importes.length<20||importe<Math.min(...importes)||importe>Math.max(...importes)||
       !/^TRASPAS(?:O|OS)?/i.test(m.concepto))return;
     const opciones=await opuestosElegibles(c,m);
     if(opciones.length!==1)return;
     opuesto=opciones[0];
     if((await opuestosElegibles(c,opuesto)).length!==1)return;
     if((await c.query('SELECT 1 FROM banco_cierres_conciliacion WHERE cuenta_id=$1 AND mes=$2',
       [opuesto.cuenta_id,opuesto.fecha.slice(0,7)])).rows.length)return;
     for(const cuenta of [m.cuenta_id,opuesto.cuenta_id].sort((a,b)=>a-b))if(!await permitirAutomatico(c,cuenta,importe,hoy))return;
     await vincularTraspaso(c,m.id,opuesto.id);
     await registrarAutomatico(c,m,regla,'Pareja opuesta única comprobada en ambos sentidos',{opuesto:opuesto.id},opuesto);
     return;
    }
    if(!propuesta||propuesta.conAbonos||propuesta.diferencia!==0||!contexto.porFactura)return;
    const facturas=propuesta.ids.map(i=>contexto.porFactura.get(i));
    if(facturas.some(f=>!sinAvisosParaAutomatico(f)||!proveedorEnConcepto(m,f)||f.empresa!==m.empresa))return;
    if(regla==='transgourmet'){
     if(facturas.some(f=>diasHabilesEntre(f.vencimiento,m.fecha)>2))return;
    }else if(regla.startsWith('fijo:')){
     const patron=hist.filter(h=>Number(h.importe)===importe&&h.fecha&&[0,1,2,3].includes(h.desfase));
     if(hist.length<20||patron.length!==hist.length||new Set(patron.map(h=>h.fecha.slice(0,7))).size<3||
      facturas.length!==1||facturas[0].fecha.slice(0,7)!==mes||
      Math.abs(diasHabilesEntre(facturas[0].vencimiento,m.fecha)-patron[0].desfase)>1||
      patron.some(h=>h.desfase!==patron[0].desfase))return;
    }else return;
    const mismaEmpresaYProveedor=contexto.elegibles.filter(f=>!f.empresa_original&&f.empresa===m.empresa&&proveedorEnConcepto(m,f)&&f.fecha<=m.fecha);
    if(!combinacionExactaUnica(importe,mismaEmpresaYProveedor.map(f=>Math.round(Number(f.total)*100))))return;
    const otros=await c.query(`SELECT o.id FROM banco_movimientos o JOIN banco_cuentas c ON c.id=o.cuenta_id
     WHERE o.id<>$1 AND c.empresa=$2 AND o.importe=$3 AND NOT o.anulado AND NOT o.revisado AND ${noConciliado('o')} LIMIT 1`,
     [m.id,m.empresa,m.importe]);
    if(otros.rows.length||!await permitirAutomatico(c,m.cuenta_id,importe,hoy))return;
    await conciliar(c,actorAutomatico,{movimiento_id:id,factura_ids:propuesta.ids});
    await registrarAutomatico(c,m,regla,propuesta.motivo,{facturas:propuesta.ids});
   });
  }
 }
 async function opuestosElegibles(c,m){
  return (await c.query(`SELECT o.*,o.fecha::text AS fecha,cuenta.empresa FROM banco_movimientos o
   JOIN banco_cuentas cuenta ON cuenta.id=o.cuenta_id
   WHERE o.id<>$1 AND o.cuenta_id<>$2 AND o.importe=-$3::bigint AND o.fecha BETWEEN $4::date-3 AND $4::date+3
    AND NOT o.anulado AND NOT o.revisado AND NOT o.sin_factura AND o.traspaso_con IS NULL
    AND cuenta.empresa=$5 AND ${noConciliado('o')} ORDER BY o.id LIMIT 2 FOR UPDATE OF o`,[m.id,m.cuenta_id,m.importe,m.fecha,m.empresa])).rows;
 }
 async function vincularTraspaso(c,a,b){
  await c.query(`UPDATE banco_movimientos SET traspaso_con=CASE WHEN id=$1 THEN $2::bigint ELSE $1::bigint END,
   categoria=$3,revisado=true,sin_factura=true,clasificacion_local=NULL,clasificacion_periodo=NULL,
   clasificacion_modelo=NULL,clasificacion_nota=NULL WHERE id IN ($1,$2)`,[a,b,traspaso]);
 }
 app.get(ruta+'/propuestas/:id',permiso,wrap(async req=>{
  const m=(await pool.query(`SELECT m.*,m.fecha::text AS fecha,c.empresa,c.nombre AS cuenta FROM banco_movimientos m JOIN banco_cuentas c ON c.id=m.cuenta_id WHERE NOT m.anulado AND m.id=$1 AND ${noConciliado('m')}`,[entero(req.params.id)])).rows[0];
  if(!m)throw error('Movimiento no encontrado.',404);
  const reglas=await reglasConcepto(pool);
  const sugerencia=sugerenciaMovimiento(m,reglas);
  if(entreEmpresasDocumentadas.has(Number(m.id))||destinoTitularGrupo(m,await titularesGrupo(pool))||estadoPropuestaNomina(m)||(await estadoNominas?.([m]))?.has(String(m.id)))return {data:[],grupos:[],recurrentes:[],sugerencia,buscar:false};
  const fijo=proveedorFijo(m);
  if(fijo){
   const mes=m.fecha.slice(0,7);
   const {rows}=await pool.query(`SELECT f.*,
    (${FACTURA_CONCILIABLE} AND ${NO_DESCARTADA('$3')}) AS disponible
    FROM facturas f WHERE f.empresa=$1 AND f.tipo='factura' AND f.total>0
    AND (f.periodo_facturado=$2 OR f.fecha>=($2||'-01') AND f.fecha<(($2||'-01')::date+interval '2 months')::date::text)
    AND f.fecha<=$4 AND COALESCE(f.dup_estado,'') NOT IN ('duda','duplicado') AND NOT ${RESERVADA}
    ORDER BY f.fecha DESC,f.id DESC`,[m.empresa,mes,m.id,m.fecha]);
   const facturas=rows.filter(f=>periodoPago(f).mes===mes&&proveedorEnConcepto(m,f))
    .map(({id,local,fecha,numero_factura,total,pagado,disponible})=>({id,local,fecha,numero_factura,total,pagado,disponible}));
   const {rows:plantillas}=await pool.query(`SELECT proveedor,nif FROM facturas_recurrentes
    WHERE empresa=$1 AND desde<=$2 AND (hasta IS NULL OR hasta>$2)
    AND ($3::text IS NULL OR local=$3)`,[m.empresa,mes,m.clasificacion_local]);
   return {fijo:{proveedor:fijo,tipo:tipoFijo(fijo),facturas,
    plantilla:plantillas.some(p=>proveedorEnConcepto(m,p))},buscar:false};
  }
  if(!sePuedeBuscarFactura(m,reglas))return {data:[],grupos:[],recurrentes:[],sugerencia,buscar:false};
  const f=(await pool.query(`SELECT f.*, ${RESERVADA} AS reservada FROM facturas f WHERE ${titularesValidos('$1')}
    AND total>0 AND total<=($2::numeric+1)/100 AND COALESCE(tipo,'')<>'albaran'
    AND (total=$2::numeric/100 OR fecha>=($3::date-60)::text OR vencimiento BETWEEN ($3::date-7)::text AND $3::text)
    AND ${PAGO_SIN_JUSTIFICAR('f')} AND ${FACTURA_CONCILIABLE} AND ${VENTANA_FACTURA('$3')} AND ${NO_DESCARTADA('$4')}
    ORDER BY (f.total=$2::numeric/100) DESC,fecha DESC LIMIT 1000`,[m.empresa,-Number(m.importe),m.fecha,m.id])).rows;
  const plantillas=(await pool.query(`SELECT proveedor,nif,dia,cuenta,centimos FROM facturas_recurrentes
    WHERE empresa=$1 AND desde<=left($2,7) AND (hasta IS NULL OR hasta>left($2,7)) AND centimos=$3
    AND lower(trim(cuenta))=lower(trim($4))`,[m.empresa,m.fecha,-Number(m.importe),m.cuenta])).rows;
  const recurrentes=plantillas.filter(p=>propuestas(m,[{empresa:m.empresa,tipo:"factura",fecha:m.fecha,nif:p.nif,proveedor:p.proveedor,total:Number(p.centimos)/100}])
    .some(x=>x.puntuacion>1) && Math.abs(Number(m.fecha.slice(8))-Number(p.dia))<=3).map(p=>p.proveedor);
  m.gruposDescartados=new Set((await pool.query('SELECT facturas FROM banco_grupos_descartados WHERE movimiento_id=$1',[m.id])).rows.map(d=>d.facturas));
  const elegibles=f.map(f=>f.empresa===m.empresa?f:{...f,empresa_original:f.empresa,empresa:m.empresa});
  const porId=new Map(elegibles.map(f=>[Number(f.id),f]));
  const grupos=gruposRecibo(m,elegibles).map(g=>({...g,facturas:g.ids.map(id=>{
   const {proveedor,numero_factura,local,fecha,total,pagado}=porId.get(id);
   return {id,proveedor,numero_factura,local,fecha,total,pagado};
  })}));
  return {data:propuestas(m,elegibles),grupos,recurrentes,sugerencia,buscar:true};
 }));
 app.get(ruta+'/buscar-facturas/:id',permiso,wrap(async req=>{
  const m=(await pool.query(`SELECT m.*,m.fecha::text AS fecha,c.empresa FROM banco_movimientos m JOIN banco_cuentas c ON c.id=m.cuenta_id
    WHERE m.id=$1 AND NOT m.anulado AND ${noConciliado('m')}`,
    [entero(req.params.id)])).rows[0];
  if (!m || entreEmpresasDocumentadas.has(Number(m.id)) || destinoTitularGrupo(m,await titularesGrupo(pool)) || !sePuedeBuscarFactura(m,await reglasConcepto(pool))) throw error('Este movimiento corresponde a clasificación sin factura.',409);
  const {q,importe,desde,hasta}=req.query || {};
  const texto=normalizarBusqueda(String(q||'').slice(0,120));
  const dinero=importe==null||importe==='' ? null : Number(importe);
  if(dinero!==null&&(!Number.isSafeInteger(dinero)||dinero<=0))throw error('Indica un importe válido.');
  if(desde||hasta)try {validarPeriodoExtracto(desde||'2000-01-01',hasta||'2099-12-31');}catch(e){throw error(e.message);}
  const consulta = `translate(lower(concat_ws(' ',f.proveedor,f.numero_factura,f.nif,f.local)),
    'áàäéèëíìïóòöúùüñç','aaaeeeiiiooouuunc')`;
  const {rows}=await pool.query(`SELECT f.id,f.proveedor,f.numero_factura,f.local,f.fecha,f.total,f.tipo,f.pagado,
    CASE WHEN f.empresa<>$1 THEN f.empresa END AS empresa_original
    FROM facturas f WHERE ${titularesValidos('$1')} AND f.total>0 AND COALESCE(f.tipo,'')<>'albaran' AND ${FACTURA_CONCILIABLE}
    AND ($2::text='' OR strpos(${consulta},$2)>0)
    AND ($3::numeric IS NULL OR f.total=$3::numeric/100)
    AND ($4::text IS NULL OR f.fecha >= $4) AND ($5::text IS NULL OR f.fecha <= $5)
    AND ($7::boolean OR ${PAGO_SIN_JUSTIFICAR('f')}) AND ${VENTANA_FACTURA('$8')} AND ${NO_DESCARTADA('$9')}
    ORDER BY (f.total=$6::numeric/100) DESC, f.fecha DESC NULLS LAST, f.id DESC LIMIT 31`,
    [m.empresa,texto,dinero,desde||null,hasta||null,-Number(m.importe),req.query?.incluirPagadas==='1',m.fecha,m.id]);
  return {data:rows.slice(0,30),mas:rows.length>30};
 }));
 async function conciliar(c,req,{movimiento_id,factura_ids,manual=false,incluirPagadas=false,propuesta=null}) {
  const m=(await c.query('SELECT m.*,m.fecha::text AS fecha,c.empresa FROM banco_movimientos m JOIN banco_cuentas c ON c.id=m.cuenta_id WHERE NOT m.anulado AND m.id=$1 FOR UPDATE OF m',[entero(movimiento_id)])).rows[0];
  const entrada=factura_ids;
  const ids=Array.isArray(entrada)?[...new Set(entrada.map(entero))]:[];
  if (!m || !ids.length || ids.length>100 || ids.includes(0)) throw error('Movimiento o facturas no encontrados.',404);
  if(entreEmpresasDocumentadas.has(Number(m.id))||destinoTitularGrupo(m,await titularesGrupo(c))||!sePuedeBuscarFactura(m,await reglasConcepto(c)))throw error('El cargo está clasificado sin factura.',409);
  const fs=(await c.query(`SELECT f.*, ${RESERVADA} AS reservada FROM facturas f WHERE id=ANY($1)
    AND ${NO_DESCARTADA('$2')} AND ${titularesValidos('$3')} ORDER BY id FOR UPDATE`,[ids,m.id,m.empresa])).rows
    .map(f=>({...f,empresa:m.empresa}));
  if(fs.some(f=>f.factura_mensual_id!=null) || (await c.query(
    `SELECT 1 FROM facturas f WHERE f.id=ANY($1) AND ${TICKETS_CONCILIADOS} LIMIT 1`,[ids])).rows.length)
    throw error('Revisa los pagos de los tickets vinculados antes de conciliar esta factura mensual.',409);
  if((await c.query('SELECT id FROM banco_conciliaciones WHERE movimiento_id=$1 OR factura_id=ANY($2) UNION ALL SELECT movimiento_id FROM banco_cargos_resumen WHERE movimiento_id=$1',[m.id,ids])).rows.length)
    throw error('Ya hay una conciliación. Actualiza antes de continuar.',409);
  if(ids.length>1&&(await c.query('SELECT 1 FROM banco_grupos_descartados WHERE movimiento_id=$1 AND facturas=$2',
    [m.id,[...ids].sort((a,b)=>a-b).join(',')])).rows.length)
   throw error('La propuesta ya se descartó.',409);
  if(fs.length!==ids.length || (ids.length===1 ? !propuestas(m,fs,{incluirPagadas}).length : !(manual ? grupoElegido(m,fs,{incluirPagadas}) : gruposRecibo(m,fs).some(g=>g.ids.length===ids.length)||reciboConAbonos(m,fs)?.ids.length===ids.length)))
    throw error('Comprueba que las facturas sean del mismo titular y que el importe cuadre. En un cargo agrupado deben ser del mismo proveedor.');
  await registrarPagos(c,req,m,fs);
  const diferencia_centimos=fs.reduce((n,f)=>n+Math.round(Number(f.total)*100),Number(m.importe));
  const regla=reglaFactura(m,fs,propuesta);
  if(regla&&propuesta?.regla===regla.clave&&diferencia_centimos===0&&regla.acierto)
   await registrarResultadoRegla(c,regla,m.id,'acierto',req.user.username,{facturas:ids,importe:Math.abs(Number(m.importe)),fecha:m.fecha,
    desfase:diasHabilesEntre(fs[0].vencimiento,m.fecha)});
  else if(regla&&manual&&!regla.acierto)await registrarResultadoRegla(c,regla,m.id,'correccion',req.user.username,{facturas:ids});
  await auditar(c,'conciliar',m.id,req.user.username,{factura_id:ids[0],factura_ids:ids,diferencia_centimos});
  return {};
 }
 async function registrarPagos(c,req,m,fs){
  for(const f of fs) {
    const anterior=Object.fromEntries(['pagado','fecha_pago','pago_origen','pago_automatico','pago_medio','pago_justificante','pago_registrado_por','pago_revision'].map(k=>[k,f[k]]));
    await c.query('INSERT INTO banco_conciliaciones(movimiento_id,factura_id,pago_anterior,autor) VALUES($1,$2,$3,$4)',[m.id,f.id,JSON.stringify(anterior),req.user.username]);
    await c.query(`UPDATE facturas SET pagado=1,fecha_pago=$2,pago_origen='banco',pago_medio='banco',
      pago_justificante=$3,pago_registrado_por=$4,pago_revision=NULL WHERE id=$1`,[f.id,m.fecha,'Movimiento bancario #'+m.id,req.user.username]);
  }
  await c.query("UPDATE banco_movimientos SET categoria='Pago a proveedor',revisado=true WHERE id=$1",[m.id]);
 }

 app.post(ruta+'/conciliar',permiso,wrap(async req=>transaccion(pool,c=>conciliar(c,req,{
  movimiento_id:req.body?.movimiento_id,factura_ids:req.body?.factura_ids??[req.body?.factura_id],manual:req.body?.manual===true,incluirPagadas:req.body?.incluirPagadas===true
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
 app.post(ruta+'/conciliar-resumen',permiso,wrap(async req=>transaccion(pool,async c=>{
  const {movimientos,facturas,periodo}=req.body||{};
  if(!Array.isArray(movimientos)||movimientos.length<2||movimientos.length>150||
     !Array.isArray(facturas)||!facturas.length||facturas.length>100||!mesValido(periodo))
   throw error('Selecciona el mes, dos o más cargos y al menos una factura.');
  const movIds=[...new Set(movimientos.map(entero))],facIds=[...new Set(facturas.map(entero))];
  if(movIds.length!==movimientos.length||facIds.length!==facturas.length||movIds.includes(0)||facIds.includes(0))
   throw error('Cada cargo y cada factura solo se pueden seleccionar una vez.');
  const reglas=await reglasConcepto(c);
  const ms=(await c.query(`SELECT m.*,m.fecha::text AS fecha,cuenta.empresa FROM banco_movimientos m
   JOIN banco_cuentas cuenta ON cuenta.id=m.cuenta_id WHERE m.id=ANY($1::bigint[]) AND NOT m.anulado
    AND ${noConciliado('m')} ORDER BY m.id FOR UPDATE OF m`,[movIds])).rows;
  if(ms.length!==movIds.length||new Set(ms.map(m=>m.empresa)).size!==1||
   ms.some(m=>m.fecha.slice(0,7)!==periodo||m.revisado||!sePuedeBuscarFactura(m,reglas)))
   throw error('Los cargos deben estar pendientes, ser del mismo titular y pertenecer al mes seleccionado.',409);
  const fs=(await c.query(`SELECT f.* FROM facturas f WHERE f.id=ANY($1::int[]) AND f.empresa=$2
   AND ${PAGO_SIN_JUSTIFICAR('f')} AND f.tipo='factura' AND f.total>0 AND ${FACTURA_CONCILIABLE}
   ORDER BY f.id FOR UPDATE OF f`,[facIds,ms[0].empresa])).rows;
  const nif=f=>String(f.nif||'').trim().toUpperCase().replace(/^ES(?=[A-Z0-9]{9}$)/,'');
  const proveedor=f=>nif(f)||normalizarBusqueda(f.proveedor||'');
  if(fs.length!==facIds.length||new Set(fs.map(proveedor)).size!==1||!proveedor(fs[0])||
    fs.some(f=>String(f.periodo_facturado||f.fecha).slice(0,7)!==periodo)||
    ms.some(m=>!proveedorEnConcepto(m,fs[0])))
   throw error('Las facturas deben estar pendientes y pertenecer al mismo proveedor, titular y periodo.',409);
  const diferencia=ms.reduce((n,m)=>n+Number(m.importe),0)+fs.reduce((n,f)=>n+Math.round(Number(f.total)*100),0);
  if(diferencia!==0)throw error('El importe de los cargos y de las facturas difiere en '+(Math.abs(diferencia)/100).toFixed(2)+' €.',409);
  const principal=[...ms].sort((a,b)=>b.fecha.localeCompare(a.fecha)||Number(b.id)-Number(a.id))[0];
  await registrarPagos(c,req,principal,fs);
  await c.query(`INSERT INTO banco_cargos_resumen(movimiento_id,principal_id) SELECT id,$2
   FROM banco_movimientos WHERE id=ANY($1::bigint[])`,[movIds,principal.id]);
  await c.query("UPDATE banco_movimientos SET categoria='Pago a proveedor',revisado=true WHERE id=ANY($1::bigint[])",[movIds]);
  await auditar(c,'conciliar_resumen',principal.id,req.user.username,{movimientos:movIds,facturas:facIds,periodo});
  return {movimientos:movIds.length,facturas:facIds.length};
 })));
 async function deshacerConciliacion(c,req,solicitado){

  const agrupado=(await c.query('SELECT principal_id FROM banco_cargos_resumen WHERE movimiento_id=$1',[solicitado])).rows[0];
  const id=agrupado?.principal_id||solicitado;
  const grupo=(await c.query('SELECT movimiento_id FROM banco_cargos_resumen WHERE principal_id=$1 ORDER BY movimiento_id FOR UPDATE',[id])).rows;
  const todos=[id,...grupo.map(g=>g.movimiento_id)];
  await c.query('SELECT id FROM banco_movimientos WHERE id=ANY($1::bigint[]) ORDER BY id FOR UPDATE',[todos]);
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
  await c.query('DELETE FROM banco_cargos_resumen WHERE principal_id=$1',[id]);
  await c.query("UPDATE banco_movimientos SET categoria='Por revisar',revisado=false WHERE id=ANY($1::bigint[])",[todos]);
  await corregirReglaDeMovimiento(c,id,req.user.username);
  await auditar(c,'desconciliar',id,req.user.username,{factura_ids:xs.map(x=>x.factura_id),restauradas});
  return {advertencia:restauradas===xs.length?null:'Los estados modificados después de la conciliación se han conservado.'};
 }
 app.post(ruta+'/desconciliar',permiso,wrap(async req=>transaccion(pool,async c=>{
  const id=entero(req.body?.id);
  if(await automaticoDeMovimiento(c,id))throw error('Usa Deshacer automático para restaurar el estado anterior.',409);
  await comprobarCierre(c,[id],req);
  return deshacerConciliacion(c,req,id);
 })));
 app.post(ruta+'/descartar-propuesta',permiso,wrap(async req=>transaccion(pool,async c=>{
  const id=entero(req.body?.id);
  const elegidas=req.body?.factura_ids??[req.body?.factura_id];
  const facturas=Array.isArray(elegidas)?[...new Set(elegidas.map(entero))]:[];
  const m=(await c.query('SELECT *,fecha::text AS fecha_iso FROM banco_movimientos WHERE id=$1 AND NOT anulado FOR UPDATE',[id])).rows[0];
  if(!m)throw error('Movimiento no encontrado.',404);
  if((await c.query('SELECT 1 FROM banco_conciliaciones WHERE movimiento_id=$1 UNION ALL SELECT 1 FROM banco_cargos_resumen WHERE movimiento_id=$1',[id])).rows.length)
   throw error('El movimiento ya está conciliado.',409);
  if(req.body?.ninguna===true){
    await c.query("UPDATE banco_movimientos SET sin_factura=true,categoria='Por revisar',revisado=false WHERE id=$1",[id]);
    await auditar(c,'ninguna_factura_corresponde',id,req.user.username);
  } else {
    if(!facturas.length||facturas.length>100||facturas.includes(0)||
      (await c.query('SELECT id FROM facturas WHERE id=ANY($1::int[])',[facturas])).rows.length!==facturas.length)
     throw error('Selecciona facturas existentes.');
    const motivo=String(req.body?.motivo||'').trim().slice(0,300)||null;
    const token=randomUUID();
    const grupo=facturas.length>1;
    const tabla=grupo?'banco_grupos_descartados':'banco_propuestas_descartadas';
    const clave=grupo?'facturas':'factura_id';
    const valor=grupo?facturas.sort((a,b)=>a-b).join(','):facturas[0];
    const r=await c.query(`INSERT INTO ${tabla}(movimiento_id,${clave},autor,motivo,token_deshacer)
     VALUES($1,$2,$3,$4,$5) ON CONFLICT DO NOTHING RETURNING movimiento_id`,[id,valor,req.user.username,motivo,token]);
    if(!r.rowCount)throw error('La propuesta ya se descartó.',409);
    await registrarResultadoRegla(c,reglaFactura({...m,fecha:m.fecha_iso},[]),id,'descarte',req.user.username,{facturas,motivo});
    await auditar(c,'descartar_propuesta',id,req.user.username,{facturas,motivo});
    return {token};
  }
  return {};
 })));
 app.post(ruta+'/deshacer-descarte',permiso,wrap(async req=>transaccion(pool,async c=>{
  const token=String(req.body?.token||'');
  if(!/^[a-f0-9-]{36}$/i.test(token))throw error('No se puede deshacer este descarte.');
  for(const tabla of ['banco_propuestas_descartadas','banco_grupos_descartados']){
   const {rows}=await c.query(`DELETE FROM ${tabla} p WHERE token_deshacer=$1 AND autor=$2
    AND creado_en>NOW()-interval '15 seconds'
    AND EXISTS(SELECT 1 FROM banco_movimientos m WHERE m.id=p.movimiento_id AND NOT m.anulado AND ${noConciliado('m')})
    RETURNING movimiento_id`,[token,req.user.username]);
   if(rows.length){await auditar(c,'deshacer_descarte',rows[0].movimiento_id,req.user.username);return {};}
  }
  throw error('El plazo para deshacer ha terminado o el movimiento cambió.',409);
 })));
 async function automaticoDeMovimiento(c,id){
  return (await c.query(`SELECT * FROM banco_automaticos WHERE deshecho_en IS NULL AND (movimiento=$1 OR opuesto=$1)
    FOR UPDATE`,[id])).rows[0];
 }
 async function comprobarCierre(c,ids,req){
  const cerrado=(await c.query(`SELECT z.mes,z.cuenta_id FROM banco_movimientos m JOIN banco_cierres_conciliacion z
    ON z.cuenta_id=m.cuenta_id AND z.mes=LEFT(m.fecha::text,7) WHERE m.id=ANY($1::bigint[])`,[ids])).rows;
  if(cerrado.length&&req.body?.confirmarCierre!==true)throw error('Este periodo está cerrado. Confirma la reversión del cierre.',409);
  if(cerrado.length)await auditar(c,'reversion_tras_cierre',ids[0],req.user.username,{cerrado});
 }
 app.get(ruta+'/automaticos',permiso,wrap(async()=>{
  const hoy=instanteMadrid(new Date()).fecha;
  const {rows}=await pool.query(`SELECT a.id,a.movimiento,a.opuesto,a.regla,a.importe,a.motivo,a.detalle,a.creado_en,
   (a.creado_en AT TIME ZONE 'Europe/Madrid')::date::text AS dia,c.ultimos4,c.banco,
   LEFT(m.fecha::text,7) AS mes,a.cuenta_id
   FROM banco_automaticos a JOIN banco_cuentas c ON c.id=a.cuenta_id JOIN banco_movimientos m ON m.id=a.movimiento
   WHERE a.deshecho_en IS NULL AND (a.creado_en AT TIME ZONE 'Europe/Madrid')::date >= date_trunc('week',$1::date)::date
   ORDER BY a.creado_en DESC,a.id DESC`,[hoy]);
  const pausadas=(await pool.query('SELECT id,banco,ultimos4,automatizacion_pausada FROM banco_cuentas WHERE automatizacion_pausada IS NOT NULL')).rows;
  return {data:rows,hoy,pausadas};
 }));
 app.post(ruta+'/deshacer-automatico',permiso,wrap(req=>transaccion(pool,c=>deshacerAutomatico(c,req,entero(req.body?.id)))));
 async function deshacerAutomatico(c,req,solicitado){
  const a=await automaticoDeMovimiento(c,solicitado);
  if(!a)throw error('El automático ya se deshizo.',409);
  const ids=[a.movimiento,...(a.opuesto?[a.opuesto]:[])];
  const {rows}=await c.query('SELECT id FROM banco_movimientos WHERE id=ANY($1::bigint[]) AND NOT anulado ORDER BY id FOR UPDATE',[ids]);
  if(rows.length!==ids.length)throw error('Un movimiento ya no está disponible.',409);
  await comprobarCierre(c,ids,req);
  const recalculo=a.detalle.recalculo;
  if(recalculo&&!recalculo.deshecho){
   const {rowCount}=await c.query(`UPDATE banco_movimientos SET clasificacion_reparto=$2::jsonb,
    clasificacion_nota='Reparto provisional · recálculo deshecho'
    WHERE id=$1 AND revisado AND categoria='Sueldos y nóminas' AND importe=$3
      AND clasificacion_periodo=$4 AND clasificacion_reparto=$5::jsonb AND clasificacion_nota IS NULL`,
    [a.movimiento,JSON.stringify(recalculo.antes),a.importe,recalculo.periodo,JSON.stringify(recalculo.despues)]);
   if(!rowCount)throw error('El reparto ha cambiado. Ábrelo antes de deshacer.',409);
   const deshecho={autor:req.user.username,fecha:new Date().toISOString()};
   await c.query('UPDATE banco_automaticos SET detalle=$2::jsonb WHERE id=$1',
    [a.id,JSON.stringify({...a.detalle,recalculoPermitido:false,provisional:true,reparto:recalculo.antes,recalculo:{...recalculo,deshecho}})]);
   await auditar(c,'deshacer_recalculo_nomina',a.movimiento,deshecho.autor,
    {antes:recalculo.despues,despues:recalculo.antes,periodo:recalculo.periodo});
   return {};
  }
  if(a.detalle.facturas){
   const pago=await deshacerConciliacion(c,req,a.movimiento);
   if(pago.advertencia)throw error(pago.advertencia,409);
  }
  for(const [i,id] of ids.entries()){
   const previo=a.anterior[i];
   await c.query(`UPDATE banco_movimientos SET categoria=$2,revisado=$3,sin_factura=$4,traspaso_con=$5,
    clasificacion_local=$6,clasificacion_periodo=$7,clasificacion_modelo=$8,clasificacion_nota=$9,
    clasificacion_fecha=$10,clasificacion_comercio=$11,clasificacion_reparto=$12::jsonb WHERE id=$1`,
    [id,previo.categoria,previo.revisado,previo.sin_factura,previo.traspaso_con,previo.clasificacion_local,
     previo.clasificacion_periodo,previo.clasificacion_modelo,previo.clasificacion_nota,previo.clasificacion_fecha,previo.clasificacion_comercio,
     previo.clasificacion_reparto?JSON.stringify(previo.clasificacion_reparto):null]);
  }
  await c.query('UPDATE banco_automaticos SET deshecho_en=now() WHERE id=$1',[a.id]);
  await registrarResultadoRegla(c,{clave:a.regla,nombre:a.regla},a.movimiento,'correccion',req.user.username,{automatico:a.id});
  await auditar(c,'deshacer_automatico',a.movimiento,req.user.username,{automatico:a.id,regla:a.regla});
  return {};
 }
 app.post(ruta+'/cierre-conciliacion',permiso,wrap(async req=>transaccion(pool,async c=>{
  if(!mandaEnContabilidad(req.user))throw error('Solo Dirección o quien lleva toda la contabilidad puede cerrar una cuenta.',403);
  const cuenta=entero(req.body?.cuenta),mes=req.body?.mes;
  if(!cuenta||!mesValido(mes))throw error('Selecciona cuenta y mes.');
  await c.query('SELECT id FROM banco_cuentas WHERE id=$1 FOR UPDATE',[cuenta]);
  await c.query('INSERT INTO banco_cierres_conciliacion(cuenta_id,mes,autor) VALUES($1,$2,$3) ON CONFLICT DO NOTHING',
    [cuenta,mes,req.user.username]);
  await auditar(c,'cierre_conciliacion',cuenta,req.user.username,{mes});
  return {};
 })));
 app.post(ruta+'/limite-automaticos',permiso,wrap(async req=>transaccion(pool,async c=>{
  if(!mandaEnContabilidad(req.user))throw error('Solo Dirección o quien lleva toda la contabilidad puede modificar los límites.',403);
  const cuenta=entero(req.body?.cuenta),limite=entero(req.body?.limite);
  if(!cuenta||!limite)throw error('Indica la cuenta y el límite diario en céntimos.');
  await c.query(`UPDATE banco_cuentas SET maximo_automatico=$2,
   automatizacion_pausada=CASE WHEN $3::boolean THEN NULL ELSE automatizacion_pausada END WHERE id=$1`,
    [cuenta,limite,req.body?.reanudar===true]);
  await auditar(c,'limite_automaticos',cuenta,req.user.username,{limite,reanudar:req.body?.reanudar===true});
  return {};
 })));
 app.get(ruta+'/reglas-conciliacion',permiso,wrap(async()=>({data:(await pool.query(
  `SELECT r.*, r.criterio IS NULL AND NOT r.solo_propuesta AND NOT r.pausada AND r.estado='sombra' AND r.racha>=20 AS puede_activar,
    (SELECT max(a.creado_en) FROM banco_automaticos a WHERE a.regla=r.clave) AS ultima_aplicacion
    FROM banco_reglas_conciliacion r WHERE r.archivada_en IS NULL ORDER BY r.nombre`)).rows})));
 app.post(ruta+'/reglas-conciliacion/estado',permiso,wrap(async req=>transaccion(pool,async c=>{
  if(!mandaEnContabilidad(req.user))throw error('Solo Dirección o quien lleva toda la contabilidad puede cambiar el modo.',403);
  const {clave,activar}=req.body||{};
  if(typeof clave!=='string'||typeof activar!=='boolean')throw error('Indica la regla y su modo.');
  const guardada=await c.query(`UPDATE banco_reglas_conciliacion SET estado=$2,
   activada_en=CASE WHEN $2='automatica' THEN now() ELSE activada_en END, aviso=NULL
   WHERE clave=$1 AND archivada_en IS NULL AND ($2='sombra' OR (criterio IS NULL AND estado='sombra' AND racha>=20 AND NOT solo_propuesta AND NOT pausada)) RETURNING clave`,
   [clave,activar?'automatica':'sombra']);
  if(!guardada.rows.length)throw error('La regla aún no reúne los requisitos para activarse.',409);
  await auditar(c,'modo_regla_conciliacion',clave,req.user.username,{activar});
  return {};
 })));
 app.post(ruta+'/reglas-conciliacion/configurar',permiso,wrap(async req=>transaccion(pool,async c=>{
  if(!mandaEnContabilidad(req.user))throw error('Solo Dirección o quien lleva toda la contabilidad puede editar las reglas.',403);
  const {clave,accion,nombre}=req.body||{};
  if(typeof clave!=='string'||!['editar','pausar','reanudar','borrar'].includes(accion)||
     accion==='editar'&&(!String(nombre||'').trim()||String(nombre).length>120))throw error('Indica la regla y la acción.');
  const criterio=accion==='editar'&&req.body.criterio?validarCriterioConciliacion(req.body.criterio):null;
  if(accion==='editar'&&req.body.criterio&&!criterio)throw error('Indica el texto del concepto y un destino válido.');
  const result=await c.query(`UPDATE banco_reglas_conciliacion SET
   nombre=CASE WHEN $2='editar' THEN $3 ELSE nombre END,
   pausada=CASE WHEN $2 IN ('pausar','borrar') THEN true WHEN $2='reanudar' THEN false ELSE pausada END,
   estado=CASE WHEN $2 IN ('editar','pausar','borrar') THEN 'sombra' ELSE estado END,
   racha=CASE WHEN $2='editar' THEN 0 ELSE racha END,
   activada_en=CASE WHEN $2='editar' THEN NULL ELSE activada_en END,
   criterio=CASE WHEN $2='editar' AND $4::jsonb IS NOT NULL THEN $4::jsonb ELSE criterio END,
   archivada_en=CASE WHEN $2='borrar' THEN now() ELSE archivada_en END
   WHERE clave=$1 AND archivada_en IS NULL RETURNING clave`,[clave,accion,String(nombre||'').trim(),criterio&&JSON.stringify(criterio)]);
  if(!result.rows.length)throw error('La regla ya no está disponible.',409);
  await auditar(c,'configurar_regla_conciliacion',clave,req.user.username,{accion,nombre,criterio});
  return {};
 })));
 app.post(ruta+'/nota-revision',permiso,wrap(async req=>transaccion(pool,async c=>{
  const id=entero(req.body?.id),nota=String(req.body?.nota||'').trim();
  if(!id||!nota||nota.length>500)throw error('Indica el movimiento y una nota de hasta 500 caracteres.');
  const m=await c.query(`SELECT m.id FROM banco_movimientos m WHERE m.id=$1 AND NOT m.anulado AND NOT m.revisado
   AND m.traspaso_con IS NULL AND ${noConciliado('m')} FOR UPDATE`,[id]);
  if(!m.rows.length)throw error('El movimiento ya no está pendiente de revisión.',409);
  await c.query(`UPDATE banco_movimientos SET clasificacion_nota=$2,
    categoria=CASE WHEN $3::boolean THEN 'Por clasificar' ELSE categoria END,
    sin_factura=CASE WHEN $3::boolean THEN true ELSE sin_factura END WHERE id=$1`,
    [id,nota,req.body?.por_clasificar===true]);
  await auditar(c,'nota_revision',id,req.user.username,{nota,por_clasificar:req.body?.por_clasificar===true});
  return {};
 })));
 app.get(ruta+'/reglas',permiso,wrap(async()=>({data:await reglasConcepto(pool)})));
 app.post(ruta+'/reglas',permiso,wrap(async req=>{
  const {id,categoria}=req.body||{};
  if(req.body?.borrar===true){
    await pool.query('DELETE FROM banco_reglas_concepto WHERE id=$1',[entero(id)]);return {};
  }
  const patron=criterioRegla(req.body?.patron),signo=Number(req.body?.signo);
  if(patron.length<3||![-1,0,1].includes(signo)||
     !(signo===0?[...categoriasMovimiento(-1),...categoriasMovimiento(1)]:categoriasMovimiento(signo)).includes(categoria))
   throw error('Indica el texto del concepto y una categoría válida.');
  if(id)await pool.query('UPDATE banco_reglas_concepto SET patron=$2,signo=$3,categoria=$4,autor=$5,actualizado=NOW() WHERE id=$1',
    [entero(id),patron,signo,categoria,req.user.username]);
  else await pool.query(`INSERT INTO banco_reglas_concepto(patron,signo,categoria,autor) VALUES ($1,$2,$3,$4)
    ON CONFLICT(patron,signo) DO UPDATE SET categoria=excluded.categoria,autor=excluded.autor,actualizado=NOW()`,[patron,signo,categoria,req.user.username]);
  return {};
 }));
 app.get(ruta+'/traspasos/:id',permiso,wrap(async req=>{
  const id=entero(req.params.id);
  const {rows}=await pool.query(`SELECT o.id,o.traspaso_con,o.fecha::text AS fecha,o.importe,o.concepto,c.nombre AS cuenta,c.ultimos4
   FROM banco_movimientos m JOIN banco_movimientos o ON o.cuenta_id<>m.cuenta_id AND o.importe=-m.importe
    AND o.fecha BETWEEN m.fecha-3 AND m.fecha+3 JOIN banco_cuentas c ON c.id=o.cuenta_id
   JOIN banco_cuentas cm ON cm.id=m.cuenta_id AND cm.empresa=c.empresa
   WHERE m.id=$1 AND NOT m.anulado AND NOT o.anulado AND m.traspaso_con IS NULL AND o.traspaso_con IS NULL
     AND ${noConciliado('m')} AND ${noConciliado('o')} AND (NOT o.revisado OR o.categoria='Transferencia entre cuentas')
   ORDER BY ABS(o.fecha-m.fecha),o.id LIMIT 30`,[id]);
  return {data:rows};
 }));
 app.post(ruta+'/traspasos',permiso,wrap(async req=>transaccion(pool,async c=>{
  await c.query('SET TRANSACTION ISOLATION LEVEL SERIALIZABLE');
  const entrada=req.body?.parejas??[req.body];
  if(!Array.isArray(entrada)||!entrada.length||entrada.length>100)throw error('Selecciona de 1 a 100 parejas.');
  const ids=entrada.flatMap(p=>[entero(p?.id),entero(p?.opuesto)]);
  if(ids.includes(0)||new Set(ids).size!==ids.length)throw error('Cada movimiento debe aparecer en una sola pareja.');
  for(const p of entrada)await confirmarPareja(c,req,p);
  return {parejas:entrada.length};
 })));
 async function confirmarPareja(c,req,datos){
  const a=entero(datos.id), b=entero(datos.opuesto);
  if(!a||!b||a===b)throw error('Selecciona el movimiento de la otra cuenta.');
  const fs=(await c.query(`SELECT m.*,m.fecha::text AS fecha,cuenta.empresa FROM banco_movimientos m
   JOIN banco_cuentas cuenta ON cuenta.id=m.cuenta_id
   WHERE m.id=ANY($1::bigint[]) AND NOT m.anulado AND ${noConciliado('m')} ORDER BY m.id FOR UPDATE OF m`,[[a,b]])).rows;
  if(fs.length!==2)throw error('Uno de los movimientos ya no está disponible.',409);
  const [m,o]=fs;
  if(datos.desvincular===true){
    if(await automaticoDeMovimiento(c,a))throw error('Usa Deshacer automático para restaurar el estado anterior.',409);
    await comprobarCierre(c,[a,b],req);
    if(String(m.traspaso_con)!==String(o.id)||String(o.traspaso_con)!==String(m.id))throw error('El enlace ya cambió.',409);
    await c.query("UPDATE banco_movimientos SET traspaso_con=NULL,categoria='Por revisar',revisado=false,sin_factura=false WHERE id=ANY($1::bigint[])",[[a,b]]);
    await corregirReglaDeMovimiento(c,Math.min(a,b),req.user.username);
    await auditar(c,'desvincular_traspaso',a,req.user.username,{opuesto:b});return {};
  }
  if(m.empresa!==o.empresa)throw error('Son titulares distintos. Revisa el motivo del movimiento entre empresas.',409);
  if(m.cuenta_id===o.cuenta_id||Number(m.importe)!==-Number(o.importe)||
     Math.abs(Date.parse(m.fecha)-Date.parse(o.fecha))>3*86400000||m.traspaso_con||o.traspaso_con||
     fs.some(f=>f.revisado&&!['Transferencia entre cuentas',traspaso].includes(f.categoria)))
    throw error('El importe, fecha o estado de los dos movimientos ha cambiado.',409);
  await comprobarCierre(c,[a,b],req);
  const candidatos=(await c.query(`SELECT t.id FROM banco_movimientos t
   WHERE NOT t.anulado AND NOT t.revisado AND t.traspaso_con IS NULL AND (t.id<>$1 AND t.id<>$2)
    AND ((t.importe=-$3::bigint AND t.cuenta_id<>$4 AND t.fecha BETWEEN $5::date-3 AND $5::date+3)
     OR (t.importe=$3::bigint AND t.cuenta_id<>$6 AND t.fecha BETWEEN $7::date-3 AND $7::date+3))
    AND ${noConciliado('t')} LIMIT 1`,[m.id,o.id,m.importe,m.cuenta_id,m.fecha,o.cuenta_id,o.fecha])).rows;
  if(candidatos.length)throw error('Hay más de una contrapartida posible. El movimiento sigue por identificar.',409);
  await vincularTraspaso(c,a,b);
  await registrarResultadoRegla(c,{clave:'traspaso',nombre:'Traspaso interno con pareja única'},Math.min(a,b),'acierto',req.user.username,{opuesto:Math.max(a,b),importe:Math.abs(Number(m.importe))});
  await auditar(c,'enlazar_traspaso',a,req.user.username,{opuesto:b});return {};
 }
 app.get(ruta+'/comercios-tpv',permiso,wrap(async()=>({data:(await pool.query(
  'SELECT comercio,local FROM banco_comercios_tpv ORDER BY comercio')).rows})));
 app.post(ruta+'/comercios-tpv',permiso,wrap(async req=>{
  const comercio=String(req.body?.comercio||''),local=canonizarLocal(req.body?.local);
  if(!/^\d{5,15}$/.test(comercio)||!local)throw error('Indica el número de comercio y el local.');
  await pool.query(`INSERT INTO banco_comercios_tpv(comercio,local,autor) VALUES($1,$2,$3)
    ON CONFLICT(comercio) DO UPDATE SET local=excluded.local,autor=excluded.autor,actualizado=NOW()`,[comercio,local,req.user.username]);
  return {};
 }));
 app.post(ruta+'/clasificar-tpv',permiso,wrap(async req=>transaccion(pool,async c=>{
  const lista=req.body?.ids;
  if(!Array.isArray(lista)||!lista.length||lista.length>200)throw error('Selecciona entre 1 y 200 movimientos TPV.');
  const ids=[...new Set(lista.map(entero))];
  const {rows}=await c.query(`SELECT m.*,m.fecha::text AS fecha FROM banco_movimientos m
    WHERE m.id=ANY($1::bigint[]) AND NOT m.anulado AND NOT m.revisado AND m.traspaso_con IS NULL
     AND ${noConciliado('m')} ORDER BY m.id FOR UPDATE`,[ids]);
  if(rows.length!==ids.length)throw error('Algún movimiento ya está revisado. Actualiza la lista.',409);
  const comercios=new Map((await c.query('SELECT comercio,local FROM banco_comercios_tpv')).rows.map(x=>[x.comercio,x.local]));
  for(const m of rows){
   const t=referenciaTpv(m);
   const local=t&&comercios.get(t.comercio);
   if(!t?.fecha||!local)throw error('Asigna un local a cada comercio y comprueba la fecha de sus movimientos.',409);
   await c.query(`UPDATE banco_movimientos SET categoria=$2,revisado=true,clasificacion_local=$3,
      clasificacion_periodo=LEFT($4::text,7),clasificacion_fecha=$4::text::date,clasificacion_comercio=$5 WHERE id=$1`,
    [m.id,t.categoria,local,t.fecha,t.comercio]);
   await registrarResultadoRegla(c,reglaTpv(m,local),m.id,'acierto',req.user.username,{comercio:t.comercio,local,fecha:t.fecha,importe:Math.abs(Number(m.importe))});
   await auditar(c,'clasificar_tpv',m.id,req.user.username,{comercio:t.comercio,local,fecha:t.fecha});
  }
  return {clasificados:rows.length};
 })));
 app.post(ruta+'/clasificar',permiso,wrap(req=>transaccion(pool,c=>clasificarMovimiento(c,req,req.body||{}))));
 async function clasificarMovimiento(c,req,datos){
  const {id,categoria}=datos;
  const m=(await c.query('SELECT m.*,m.fecha::text AS fecha,c.empresa FROM banco_movimientos m JOIN banco_cuentas c ON c.id=m.cuenta_id WHERE m.id=$1 AND NOT m.anulado FOR UPDATE OF m',[entero(id)])).rows[0];
  if(!m)throw error('Movimiento no encontrado.',404);
  if(!categoriasMovimiento(m.importe).includes(categoria)&&!categorias.includes(categoria))throw error('Categoría no válida.');
  if(await automaticoDeMovimiento(c,entero(id)))throw error('Deshaz primero la clasificación automática.',409);
  if(m.traspaso_con)throw error('Desvincula primero el traspaso.',409);
  if((await c.query('SELECT id FROM banco_conciliaciones WHERE movimiento_id=$1',[id])).rows.length)
   throw error('Deshaz la conciliación antes de cambiar la categoría.',409);
  if(categoria===traspaso)throw error('Revisa el movimiento opuesto antes de enlazar el traspaso.',409);
  const tpv=referenciaTpv(m);
  const repartir=[gastos[2],gastos[3]].includes(categoria)&&datos.local===REPARTIR_NOMINAS;
  // Efectivo (y lo demás que lleva local) de más de un local: lo reparte la persona, no una fórmula.
  const varios=Array.isArray(datos.locales)&&conLocal.has(categoria)&&![gastos[2],gastos[3]].includes(categoria)?repartoManual(m.importe,datos.locales,canonizarLocal):null;
  if(varios?.error)throw error(varios.error);
  const local=datos.local&&!repartir&&!varios?canonizarLocal(datos.local):null,periodo=String(datos.periodo||''),
   modelo=String(datos.modelo||''),nota=String(datos.nota||'').trim();
  if(!repartir&&!varios&&(datos.local&&!local || conLocal.has(categoria)&&!local))throw error('Selecciona el local.');
  if(conPeriodo.has(categoria)&&!(mesValido(periodo)||/^20\d{2}-T[1-4]$/.test(periodo)))throw error('Indica el mes o trimestre.');
  if(categoria===gastos[5]&&!modelos.includes(modelo))throw error('Selecciona el modelo de la AEAT.');
  if(nota.length>300||(categoria==='Otros'&&!nota))throw error('Escribe una nota de hasta 300 caracteres.');
  const detalleReparto=repartir&&mesValido(periodo)?await repartoDeNomina(c,m,periodo,{provisional:categoria===gastos[2],usarCostes:categoria!==gastos[2]||Boolean(periodoRemesaSalarial(m))}):null;
  const reparto=varios?varios.reparto:detalleReparto?.reparto;
  if(repartir&&!reparto?.length)throw error('Faltan costes por local en Nóminas para ese mes.');
  await c.query(`UPDATE banco_movimientos SET categoria=$2,revisado=$3,clasificacion_local=$4,
   clasificacion_periodo=$5,clasificacion_modelo=$6,clasificacion_nota=$7,
   clasificacion_fecha=$8::date,clasificacion_comercio=$9,clasificacion_reparto=$10::jsonb WHERE id=$1`,
    [id,categoria,categoria!=='Por revisar',local,periodo||null,modelo||null,detalleReparto?.provisional?'Reparto provisional':[varios?.nota,nota].filter(Boolean).join(' · ').slice(0,300)||null,
     tpv?.categoria===categoria?tpv.fecha:null,tpv?.categoria===categoria?tpv.comercio:null,reparto?JSON.stringify(reparto):null]);
  if(m.revisado&&(!local||categoria!==m.categoria||local!==m.clasificacion_local))
   await corregirReglaDeMovimiento(c,id,req.user.username);
  if(detalleReparto?.provisional){
   const clave='clasificacion:nomina-repartida';
   await c.query(`INSERT INTO banco_reglas_conciliacion(clave,nombre,solo_propuesta) VALUES($1,$2,true) ON CONFLICT(clave) DO NOTHING`,[clave,'Sueldos y nóminas']);
   await registrarAutomatico(c,m,clave,'Reparto de nómina aprobado', {reparto,periodo,provisional:true,autor:req.user.username});
  }
  const trabajador=categoria==='Sueldos y nóminas'?datosNomina(m)?.nombre:null;
  if(trabajador&&local)await c.query(`INSERT INTO banco_nominas_local(empresa,nombre,local,autor)
   VALUES($1,$2,$3,$4) ON CONFLICT(empresa,nombre) DO UPDATE SET local=excluded.local,autor=excluded.autor,actualizado=now()`,
   [m.empresa,trabajador,local,req.user.username]);
  const regla=criterioRegla(datos.regla);
  if(regla){
   if(regla.length<3||['Por revisar','Por clasificar','Pago a proveedor','Otros'].includes(categoria))throw error('Indica al menos tres caracteres y una categoría para la regla.');
   const guardada=(await c.query(`INSERT INTO banco_reglas_concepto(patron,signo,categoria,autor,automatico,local,modelo)
    VALUES ($1,$2,$3,$4,true,$5,$6) ON CONFLICT(patron,signo) DO UPDATE SET categoria=excluded.categoria,
     autor=excluded.autor,automatico=true,local=excluded.local,modelo=excluded.modelo,actualizado=NOW() RETURNING id`,
    [regla,Number(m.importe)<0?-1:1,categoria,req.user.username,local,modelo||null])).rows[0];
   await clasificacionesConocidas(c,{soloRegla:'clasificacion:concepto:'+guardada.id,guardar:true});
  }
  // Quien clasifica distinto a lo recordado lo está corrigiendo: esa respuesta deja de proponerse.
  await c.query('DELETE FROM banco_respuestas WHERE clave=$1 AND (categoria<>$2 OR local IS DISTINCT FROM $3)',[grupoIgual(m),categoria,local]);
  await auditar(c,'clasificar',id,req.user.username,{categoria,local,periodo,modelo,nota,reparto});return {};
 }

 // ── Las tareas de Silvia ───────────────────────────────────────────────────────────────
 // Un mes, todas las cuentas juntas, repartido en «confirmar», «decir qué es» y «conseguir la
 // factura» (tareas.js). Aquí no hay reglas nuevas de contabilidad: guardar llama a las mismas
 // funciones que el detalle, y todo lo que se guarda junto se deshace junto.
 const cuentasPropias=async()=>(await pool.query('SELECT id,nombre,empresa,banco,ultimos4 FROM banco_cuentas WHERE empresa<>$1 ORDER BY empresa,banco,id',[EMPRESA_EVENTOS])).rows;
 const catalogoProveedores=async()=>(await pool.query(`SELECT max(proveedor) AS proveedor,nif FROM facturas
   WHERE NULLIF(trim(proveedor),'') IS NOT NULL AND NULLIF(trim(nif),'') IS NOT NULL AND COALESCE(dup_estado,'') NOT IN ('duda','duplicado') GROUP BY nif`)).rows;
 async function tareasDelMes(mes,cuentas,usuario,hoy){
  const movimientos=[],lote=[],recibos=new Map();
  for(let i=0;i<cuentas.length;i+=2)await Promise.all(cuentas.slice(i,i+2).map(async c=>{
   const contexto={};
   const [r,p]=await Promise.all([movimientosDelMes(c.id,mes,usuario),propuestasDelMes(pool,c.id,mes,contexto)]);
   movimientos.push(...r.data);lote.push(...p);
   // Lo que ya tenemos de ese proveedor sin enlazar, y cuánto falta para llegar al recibo.
   const usadas=new Set(p.flatMap(x=>x.ids)),libre=f=>!usadas.has(Number(f.id));
   const buenas=(contexto.elegibles||[]).filter(f=>f.tipo==='factura'&&libre(f)),todas=(contexto.conAbonos||[]).filter(libre);
   for(const m of contexto.filas||[])recibos.set(String(m.id),{sueltas:buenas.filter(f=>f.fecha<=m.fecha&&proveedorEnConcepto(m,f)).length,falta:faltaEnRecibo(m,todas)});
  }));
  if(!movimientos.length)return [];
  const preguntas=new Map((await pool.query('SELECT movimiento_id,autor,creado_en FROM banco_preguntas WHERE resuelta_en IS NULL AND movimiento_id=ANY($1::bigint[])',
   [movimientos.map(m=>m.id)])).rows.map(q=>[String(q.movimiento_id),q]));
  for(const m of movimientos)m.pregunta=preguntas.get(String(m.id))||null;
  const proveedores=await catalogoProveedores();
  const recordadas=new Map((await pool.query('SELECT clave,categoria,local FROM banco_respuestas')).rows.map(x=>[x.clave,x]));
  return repartirTareas({movimientos,propuestas:lote,proveedores,recordadas,recibos,cuentas,hoy}).sort((a,b)=>b.fecha.localeCompare(a.fecha)||Number(b.id)-Number(a.id));
 }
 app.get(ruta+'/tareas',permiso,wrap(async req=>{
  const hoy=instanteMadrid(new Date()).fecha,cuentas=await cuentasPropias(),ids=cuentas.map(c=>c.id);
  const meses=(await pool.query(`SELECT to_char(m.fecha,'YYYY-MM') AS mes,COUNT(*)::int AS total,
   COUNT(*) FILTER(WHERE NOT ((m.revisado AND m.categoria<>'Pago a proveedor') OR m.traspaso_con IS NOT NULL OR NOT (${noConciliado('m')})))::int AS pendientes
   FROM banco_movimientos m WHERE NOT m.anulado AND m.cuenta_id=ANY($1::int[]) GROUP BY 1 ORDER BY 1 DESC`,[ids])).rows;
  // Sin mes pedido: el anterior mientras le quede algo; si no, el que corre.
  const anterior=mesAnterior(hoy);
  const mes=mesValido(req.query.mes)?req.query.mes:meses.find(x=>x.mes===anterior)?.pendientes?anterior:hoy.slice(0,7);
  const periodos=(await pool.query("SELECT cuenta_id,periodo_inicio::text AS desde,periodo_fin::text AS hasta FROM banco_importaciones WHERE estado='confirmada' AND periodo_inicio IS NOT NULL AND periodo_fin IS NOT NULL")).rows;
  const desde=mes+'-01',hasta=finMesExtracto(mes);
  const faltan=extractosQueFaltan({cuentas,periodos,hoy}).map(x=>({cuenta:x.cuenta.id,
   huecos:x.huecos.filter(h=>h.desde<=hasta&&h.hasta>=desde).map(h=>({desde:h.desde<desde?desde:h.desde,hasta:h.hasta>hasta?hasta:h.hasta}))})).filter(x=>x.huecos.length);
  const cerradas=(await pool.query('SELECT cuenta_id FROM banco_cierres_conciliacion WHERE mes=$1',[mes])).rows.map(r=>r.cuenta_id);
  return {proveedores:[...new Set((await catalogoProveedores()).map(p=>p.proveedor))].sort((a,b)=>a.localeCompare(b,'es')),mes,hoy,meses,cuentas,faltan,cerradas,sinAlta:cuentasSinAlta(cuentas),data:await tareasDelMes(mes,cuentas,req.user,hoy)};
 }));
 const previoDe=async(c,ids)=>(await c.query(`SELECT m.*,m.clasificacion_fecha::text AS clasificacion_fecha FROM banco_movimientos m WHERE m.id=ANY($1::bigint[]) AND NOT m.anulado ORDER BY m.id FOR UPDATE`,[ids])).rows;
 const anotarFactura=(c,id,proveedor,estado)=>c.query(`INSERT INTO banco_facturas_pendientes(movimiento_id,proveedor,tipo,periodo,local,estado)
  SELECT id,$2,$3,to_char(fecha,'YYYY-MM'),NULL,$4 FROM banco_movimientos WHERE id=$1
  ON CONFLICT(movimiento_id) DO UPDATE SET estado=excluded.estado,proveedor=excluded.proveedor,actualizado_en=now()`,
  [id,proveedor,tipoFacturaPendiente(proveedor)||'Otro gasto',estado]);
 async function guardarTarea(c,req,a){
  const id=entero(a?.id),opuesto=a?.tipo==='pareja'?entero(a.opuesto):0;
  if(!id||a.tipo==='pareja'&&!opuesto)throw error('Movimiento no válido.');
  const ids=opuesto?[id,opuesto]:[id];
  const antes=await previoDe(c,ids);
  if(antes.length!==ids.length)throw error('El movimiento ya no está disponible.',404);
  await comprobarCierre(c,ids,req);
  const guardado={id,tipo:a.tipo,opuesto:opuesto||null,previo:antes.map(m=>({id:m.id,...datosPreviosMovimiento(m)}))};
  const m=antes.find(x=>Number(x.id)===id);
  if(a.tipo==='pedida'){
   const f=(await c.query('SELECT * FROM banco_facturas_pendientes WHERE movimiento_id=$1 FOR UPDATE',[id])).rows[0];
   const proveedor=String(a.proveedor||'').trim().slice(0,150);
   if(!proveedor||Number(m.importe)>=0)throw error('Indica el proveedor de un cargo.');
   if(!(await c.query(`SELECT 1 FROM banco_movimientos m WHERE m.id=$1 AND m.traspaso_con IS NULL AND ${noConciliado('m')}`,[id])).rows.length)throw error('El cargo ya tiene su factura.',409);
   guardado.aviso=f||null;
   await anotarFactura(c,id,f?.estado&&f.estado!=='retirada'?f.proveedor:proveedor,'reclamada');
   return guardado;
  }
  if(a.tipo==='preguntar'){
   await c.query(`INSERT INTO banco_preguntas(movimiento_id,autor) VALUES($1,$2)
    ON CONFLICT(movimiento_id) DO UPDATE SET autor=excluded.autor,creado_en=now(),resuelta_en=NULL,resuelta_por=NULL`,[id,req.user.username]);
   return guardado;
  }
  if(a.tipo==='factura')await conciliar(c,req,{movimiento_id:id,factura_ids:a.facturas});
  else if(a.tipo==='pareja')await confirmarPareja(c,req,{id,opuesto});
  else if(a.tipo==='sin_factura'){
   // Todo lleva factura: esto solo ocurre porque una persona lo confirma, y queda quién y por qué.
   const motivo=String(a.motivo||'').trim();
   if(!motivo||Number(m.importe)>=0)throw error('Explica por qué se cierra sin factura.');
   await clasificarMovimiento(c,req,{id,categoria:'Otros',nota:('Sin factura, confirmado por '+req.user.username+': '+motivo).slice(0,300)});
  }else if(a.tipo==='clasificar'){
   if(a.categoria==='Pago a proveedor'){
    await c.query('UPDATE banco_movimientos SET sin_factura=false WHERE id=$1',[id]);
    // «A cta. fras» no dice a quién: si lo dice la persona, se apunta para saber a quién pedirla.
    const proveedor=String(a.proveedor||'').trim().slice(0,150);
    if(proveedor){
     guardado.aviso=(await c.query('SELECT * FROM banco_facturas_pendientes WHERE movimiento_id=$1 FOR UPDATE',[id])).rows[0]||null;
     await anotarFactura(c,id,proveedor,'pendiente');
    }
   }
   const clave=grupoIgual(m),antesRecuerdo=(await c.query('SELECT categoria,local,autor FROM banco_respuestas WHERE clave=$1 FOR UPDATE',[clave])).rows[0]||null;
   await clasificarMovimiento(c,req,{id,categoria:a.categoria,local:a.local||undefined,periodo:a.periodo||undefined,modelo:a.modelo||undefined,nota:a.nota||undefined,locales:a.locales||undefined});
   // La misma respuesta el mes que viene sale ya en «Confirma lo que ya sabemos». Nunca se aplica sola.
   if(a.recordar===true&&!a.locales&&seRecuerda(m,a.categoria)){
    guardado.recuerdo={clave,antes:antesRecuerdo};
    await c.query(`INSERT INTO banco_respuestas(clave,categoria,local,autor) VALUES($1,$2,$3,$4)
     ON CONFLICT(clave) DO UPDATE SET categoria=excluded.categoria,local=excluded.local,autor=excluded.autor,actualizado_en=now()`,
     [clave,a.categoria,canonizarLocal(a.local)||null,req.user.username]);
   }
  }else throw error('Respuesta no válida.');
  guardado.pregunta=(await c.query('UPDATE banco_preguntas SET resuelta_en=now(),resuelta_por=$2 WHERE movimiento_id=ANY($1::bigint[]) AND resuelta_en IS NULL RETURNING movimiento_id',[ids,req.user.username])).rows.map(q=>q.movimiento_id);
  guardado.despues=(await previoDe(c,ids)).map(x=>({id:x.id,categoria:x.categoria,revisado:x.revisado}));
  return guardado;
 }
 app.post(ruta+'/tareas/guardar',permiso,wrap(req=>transaccion(pool,async c=>{
  const acciones=req.body?.acciones;
  if(!Array.isArray(acciones)||!acciones.length||acciones.length>300)throw error('Elige entre 1 y 300 movimientos.');
  const hechos=[],fallos=[],lote=randomUUID();
  // Uno que no se puede guardar no estropea los demás: se dice cuál y por qué.
  for(const a of acciones){
   await c.query('SAVEPOINT tarea');
   try{hechos.push(await guardarTarea(c,req,a));await c.query('RELEASE SAVEPOINT tarea');}
   catch(e){
    if(!e.status||e.status>=500)throw e;
    await c.query('ROLLBACK TO SAVEPOINT tarea');fallos.push({id:entero(a?.id),error:e.message});
   }
  }
  if(!hechos.length)throw error(fallos[0].error,409);
  await auditar(c,'tarea_guardar',lote,req.user.username,{hechos});
  return {lote,guardados:hechos.length,fallos};
 })));
 app.post(ruta+'/tareas/deshacer',permiso,wrap(req=>transaccion(pool,async c=>{
  const lote=String(req.body?.lote||'');
  const fila=(await c.query("SELECT * FROM banco_auditoria WHERE accion='tarea_guardar' AND entidad=$1 AND autor=$2 FOR UPDATE",[lote,req.user.username])).rows[0];
  if(!fila)throw error('No hay nada que deshacer.',404);
  if((await c.query("SELECT 1 FROM banco_auditoria WHERE accion='tarea_deshacer' AND entidad=$1",[lote])).rows.length)throw error('Ya estaba deshecho.',409);
  for(const h of [...fila.detalle.hechos].reverse()){
   const ids=h.previo.map(p=>p.id);
   await comprobarCierre(c,ids,req);
   if('aviso' in h){
    if(h.aviso)await c.query('UPDATE banco_facturas_pendientes SET estado=$2,proveedor=$3,actualizado_en=now() WHERE movimiento_id=$1',[h.id,h.aviso.estado,h.aviso.proveedor]);
    else await c.query("UPDATE banco_facturas_pendientes SET estado='retirada',actualizado_en=now() WHERE movimiento_id=$1",[h.id]);
   }
   if(h.tipo==='pedida')continue;
   if(h.tipo==='preguntar'){await c.query('UPDATE banco_preguntas SET resuelta_en=now(),resuelta_por=$2 WHERE movimiento_id=$1',[h.id,req.user.username]);continue;}
   const ahora=await previoDe(c,ids);
   if(ahora.length!==ids.length||h.despues.some(d=>{const x=ahora.find(y=>String(y.id)===String(d.id));return !x||x.categoria!==d.categoria||x.revisado!==d.revisado;}))
    throw error('Alguien lo ha cambiado después. Ábrelo para corregirlo.',409);
   if(h.tipo==='factura'){
    const r=await deshacerConciliacion(c,req,h.id);if(r.advertencia)throw error(r.advertencia,409);
   }else if(h.tipo==='pareja')await confirmarPareja(c,req,{id:h.id,opuesto:h.opuesto,desvincular:true});
   else if(await automaticoDeMovimiento(c,h.id))await deshacerAutomatico(c,req,h.id);
   for(const p of h.previo)await c.query(`UPDATE banco_movimientos SET categoria=$2,revisado=$3,sin_factura=$4,traspaso_con=$5,
    clasificacion_local=$6,clasificacion_periodo=$7,clasificacion_modelo=$8,clasificacion_nota=$9,
    clasificacion_fecha=$10::date,clasificacion_comercio=$11,clasificacion_reparto=$12::jsonb WHERE id=$1`,
    [p.id,p.categoria,p.revisado,p.sin_factura,p.traspaso_con,p.clasificacion_local,p.clasificacion_periodo,p.clasificacion_modelo,
     p.clasificacion_nota,p.clasificacion_fecha,p.clasificacion_comercio,p.clasificacion_reparto?JSON.stringify(p.clasificacion_reparto):null]);
   if(h.recuerdo?.antes)await c.query('INSERT INTO banco_respuestas(clave,categoria,local,autor) VALUES($1,$2,$3,$4) ON CONFLICT(clave) DO UPDATE SET categoria=excluded.categoria,local=excluded.local,autor=excluded.autor,actualizado_en=now()',[h.recuerdo.clave,h.recuerdo.antes.categoria,h.recuerdo.antes.local,h.recuerdo.antes.autor]);
   else if(h.recuerdo)await c.query('DELETE FROM banco_respuestas WHERE clave=$1',[h.recuerdo.clave]);
   if(h.pregunta?.length)await c.query('UPDATE banco_preguntas SET resuelta_en=NULL,resuelta_por=NULL WHERE movimiento_id=ANY($1::bigint[])',[h.pregunta]);
  }
  await auditar(c,'tarea_deshacer',lote,req.user.username);
  return {};
 })));
 /** Los recibos que ya han cumplido un mes sin su factura y nadie ha pedido todavía. */
 async function facturasSinLlegar(hoy){
  const cuentas=await cuentasPropias(),lista=[];
  for(let mes=INICIO_PEDIR_FACTURAS.slice(0,7);mes+'-01'<=hoy&&unMesDespues(mes+'-01')<=hoy;mes=unMesDespues(mes+'-01').slice(0,7))
   lista.push(...facturasParaPedir(await tareasDelMes(mes,cuentas,undefined,hoy)));
  return lista;
 }

 return {actualizarRepartosProvisionales,facturasSinLlegar};
}
/**
 * Los lunes a partir de las 10:00, a Silvia: los recibos que han cumplido un mes sin factura
 * (Uriel, dic 2026). Ella las pide por correo y las marca en Bancos; las marcadas no se repiten.
 * Una vez por lunes, con la clave «facturas:AAAA-MM-DD» en la misma tabla que el de extractos.
 */
export function crearRecordatorioFacturas({pool,enviar,listo,facturasSinLlegar}) {
 return async (ahora=new Date())=>{
  const {fecha,hora}=instanteMadrid(ahora);
  if(new Date(fecha+'T12:00:00Z').getUTCDay()!==1||hora<'10:00:00'||hora>='21:00:00'||!listo())return;
  const clave='facturas:'+fecha;
  if((await pool.query('SELECT 1 FROM banco_recordatorios WHERE mes=$1',[clave])).rows.length)return;
  const texto=mensajeFacturas(await facturasSinLlegar(fecha));
  const r=await pool.query("INSERT INTO banco_recordatorios(mes,estado) VALUES($1,$2) ON CONFLICT DO NOTHING RETURNING mes",[clave,texto?'enviando':'nada']);
  if(!r.rows.length||!texto)return;
  try{await enviar('645619572',texto);await pool.query("UPDATE banco_recordatorios SET estado='enviado' WHERE mes=$1",[clave]);}
  catch(e){await pool.query("UPDATE banco_recordatorios SET estado='revisar' WHERE mes=$1",[clave]);throw e;}
 };
}
export function crearRecordatorioBancos({pool,enviar,listo}) {
 // Primer día laborable del mes a partir de las 10:00: se pide lo que falte HASTA el fin del mes
 // anterior, cuenta por cuenta (y las que ni siquiera están dadas de alta). Cuatro días después
 // se repite SOLO si sigue faltando algo. Si el servidor estaba apagado, se manda al volver ese mismo mes. Una vez por
 // mes y vuelta: la clave del registro es «AAAA-MM» (día 1) o «AAAA-MM#5» (repetición).
 return async (ahora=new Date())=>{
  const {fecha,hora}=instanteMadrid(ahora);if(hora<'10:00:00'||hora>='21:00:00'||!listo())return;
  const mes=fecha.slice(0,7);
  const cfg=(await pool.query('SELECT primer_mes FROM banco_config WHERE id=1')).rows[0];if(!cfg||mes<cfg.primer_mes)return;
  const anterior=mesAnterior(fecha);
  const festivos=(await pool.query("SELECT dia FROM hor_festivos WHERE COALESCE(municipio,'')='' AND dia LIKE $1",[mes+'-%']).catch(()=>({rows:[]}))).rows.map(f=>f.dia);
  const [primero,segundo]=diasDeAviso(mes,festivos);
  if(fecha<primero)return;
  const vueltas=[[mes,false]];if(fecha>=segundo)vueltas.push([mes+'#5',true]);
  for(const [clave,repeticion] of vueltas){
   const ya=(await pool.query('SELECT 1 FROM banco_recordatorios WHERE mes=$1',[clave])).rows.length;if(ya)continue;
   const cuentas=(await pool.query("SELECT id,nombre,empresa,banco,ultimos4 FROM banco_cuentas ORDER BY empresa,banco")).rows;
   const periodos=(await pool.query("SELECT cuenta_id,periodo_inicio::text AS desde,periodo_fin::text AS hasta FROM banco_importaciones WHERE estado='confirmada' AND periodo_inicio IS NOT NULL AND periodo_fin IS NOT NULL")).rows;
   const faltan=extractosQueFaltan({cuentas,periodos,hoy:fecha});
   const sinAlta=cuentasSinAlta(cuentas);
   const texto=mensajeExtractos({faltan,sinAlta,mes:anterior,base:"https://familiadelamor.org/panel/#bancos/subir?mes="+anterior,repeticion});
   const r=await pool.query("INSERT INTO banco_recordatorios(mes,estado) VALUES($1,$2) ON CONFLICT DO NOTHING RETURNING mes",[clave,texto?'enviando':'nada']);
   if(!r.rows.length||!texto)continue;
   try{await enviar('645619572',texto);await pool.query("UPDATE banco_recordatorios SET estado='enviado' WHERE mes=$1",[clave]);}
   catch(e){await pool.query("UPDATE banco_recordatorios SET estado='revisar' WHERE mes=$1",[clave]);throw e;}
   return;   // un mensaje por pasada: el siguiente, en la próxima vuelta del reloj
  }
 };
}
