import { claveProveedor } from "./categorias.js";
import { normNif, nifValido, esNifPropio } from "./emisor.js";
import { claveProducto } from "./lineas.js";
import { periodoPago, reglaPagoEnLista } from "./pago-empresa.js";
import { calcularVencimiento } from "./vencimiento.js";

export const SEGUIMIENTO_COMPRAS_SCHEMA = `
CREATE TABLE IF NOT EXISTS facturas_recurrentes (
  id SERIAL PRIMARY KEY, empresa TEXT NOT NULL, local TEXT NOT NULL, proveedor TEXT NOT NULL,
  nif TEXT NOT NULL, centimos BIGINT NOT NULL CHECK (centimos > 0), dia INTEGER NOT NULL CHECK (dia BETWEEN 1 AND 31),
  cuenta TEXT NOT NULL, desde TEXT NOT NULL, hasta TEXT, autor TEXT NOT NULL,
  UNIQUE (empresa,local,nif,desde)
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_facturas_recurrentes_activas ON facturas_recurrentes(empresa,local,nif) WHERE hasta IS NULL;
CREATE TABLE IF NOT EXISTS facturas_incidencias_entrega (
  id SERIAL PRIMARY KEY, compra_id INTEGER REFERENCES facturas(id) ON DELETE SET NULL,
  recepcion_id BIGINT REFERENCES facturas_recepciones(id) ON DELETE SET NULL,
  clave_origen TEXT NOT NULL UNIQUE,
  empresa TEXT NOT NULL, local TEXT NOT NULL, proveedor TEXT NOT NULL, nif TEXT,
  tipo TEXT NOT NULL, nota TEXT NOT NULL, estimado_centimos BIGINT CHECK (estimado_centimos > 0),
  fecha TEXT NOT NULL, autor TEXT NOT NULL, abono_id INTEGER UNIQUE REFERENCES facturas(id) ON DELETE SET NULL,
  factura_aplica_id INTEGER REFERENCES facturas(id) ON DELETE SET NULL,
  aplicado_centimos BIGINT CHECK (aplicado_centimos > 0), prueba TEXT,
  resuelta_por TEXT, resuelta_en TEXT
);
CREATE INDEX IF NOT EXISTS idx_incidencias_entrega_local ON facturas_incidencias_entrega(local);
CREATE TABLE IF NOT EXISTS facturas_repercusiones (
  compra_id INTEGER PRIMARY KEY REFERENCES facturas(id) ON DELETE CASCADE,
  reparto JSONB NOT NULL, autor TEXT NOT NULL, actualizado TIMESTAMPTZ NOT NULL DEFAULT now()
);`;

const normal = claveProducto;
const propio = "uriel del amor ayllon";
export const esOficina = f => normal(f?.empresa) === propio && normal(f?.local) === "oficina";
const mesOk = /^\d{4}-(0[1-9]|1[0-2])$/;
const ISO = /^\d{4}-(0[1-9]|1[0-2])-([012]\d|3[01])$/;
export const mesValido = mes => typeof mes === "string" && mesOk.test(mes);
const positivo = v => v !== "" && v != null && Number.isSafeInteger(Number(v)) && Number(v) > 0;
export const fechaISO = d => ISO.test(String(d ?? "")) && Number.isFinite(Date.parse(d)) && new Date(d).toISOString().slice(0,10) === d;
export function diasDespues(fecha, dias) {
  const d = new Date(fecha + "T12:00:00Z");
  d.setUTCDate(d.getUTCDate() + dias);
  return d.toISOString().slice(0,10);
}
export function mesSiguiente(mes) {
  const d = new Date(mes + "-15T12:00:00Z");
  d.setUTCMonth(d.getUTCMonth() + 1);
  return d.toISOString().slice(0,7);
}
export function finMes(mes) {
  return diasDespues(mesSiguiente(mes)+"-01",-1);
}
export function fechaCargo(mes, dia) {
  return mes + "-" + String(Math.min(dia,Number(finMes(mes).slice(-2)))).padStart(2,"0");
}

export function nifProveedor(v) {
  const n = normNif(v);
  return nifValido(n) && !esNifPropio(n) ? n : null;
}

export function previsionesRecurrentes(plantillas, documentos, mes, hoy) {
  return plantillas.filter(p=>p.desde<=mes && (!p.hasta || mes<p.hasta)).map(p=>{
    const facturas = documentos.filter(f=> !f.reservada && !["duda","duplicado"].includes(f.dup_estado)
      && (f.tipo || "factura")==="factura" && Number(f.total)>0 && f.local===p.local && f.empresa===p.empresa
      && (normNif(f.nif) ? normNif(f.nif)===p.nif : claveProveedor(f.proveedor)===claveProveedor(p.proveedor))
      && (f.periodo || periodoPago(f)).mes===mes);
    return {...p,mes,fecha:fechaCargo(mes,p.dia),centimos:Number(p.centimos),
      estado:facturas.length?"factura_recibida":hoy>finMes(mes)?"sin_factura":"estimado",
      facturas:facturas.map(f=>({id:f.id,numero:f.numero_factura,total:Number(f.total)}))};
  });
}

export function preverAlbaranesSinFactura(documentos, mes, reglas=[]) {
  if (mes<"2026-11") return {entregas:[],porComprobar:0};
  const activos = documentos.filter(f=>!f.reservada && !["duda","duplicado"].includes(f.dup_estado));
  const facturas = activos.filter(f=>(f.tipo||"factura")==="factura" && Number(f.total)>0 && periodoPago(f).mes===mes);
  const clave = f=>JSON.stringify([f.empresa,f.local,nifProveedor(f.nif)||claveProveedor(f.proveedor)]);
  const facturados = new Set(facturas.map(clave));
  const previsto = new Map();
  let porComprobar = 0;
  for (const f of activos) {
    if (f.tipo!=="albaran" || !String(f.fecha||"").startsWith(mes+"-") || f.conciliado_con ||
        Number(f.pagado) || f.albaran_pago_directo || !(Number(f.total)>0)) continue;
    if (!/^del amor uriel(?: s ?l ?u?)?$/.test(normal(f.empresa))) continue;
    const regla = reglaPagoEnLista(reglas,f.proveedor,f.empresa);
    if (regla?.modo!=="mensual") continue;
    const k = clave(f);
    if (facturados.has(k)) { porComprobar++; continue; }
    const {vencimiento:fecha}=calcularVencimiento({fecha:mes+"-15",condiciones:regla});
    if (!fecha) continue;
    const grupo=previsto.get(k)||{empresa:f.empresa,local:f.local,proveedor:f.proveedor,mes,fecha,centimos:0,albaranes:[]};
    grupo.centimos+=Math.round(Number(f.total)*100);
    grupo.albaranes.push({id:f.id,numero:f.numero_factura});
    previsto.set(k,grupo);
  }
  return {entregas:[...previsto.values()].sort((a,b)=>a.fecha.localeCompare(b.fecha)),porComprobar};
}

export function alertasEntrega(documentos, hoy) {
  const padres = new Set(documentos.filter(f=> (f.tipo||"factura")==="factura" && !f.reservada
    && !["duda","duplicado"].includes(f.dup_estado) && Number(f.total)>0).map(f=>String(f.id)));
  return documentos.filter(f=>f.tipo==="albaran" && !f.reservada && !["duda","duplicado"].includes(f.dup_estado)
    && normal(f.empresa).match(/^del amor uriel(?: s ?l ?u?)?$/) && fechaISO(f.fecha)
    && !padres.has(String(f.conciliado_con)) && diasDespues(finMes(f.fecha.slice(0,7)),30)<=hoy);
}

export const TIPOS_INCIDENCIA = ["falta","mal_estado","devolucion","abonar"];
export function datosIncidencia(body) {
  const nota = String(body.nota || "").trim();
  const tipo = String(body.tipo || "");
  const importe = body.estimado_centimos;
  if (!TIPOS_INCIDENCIA.includes(tipo) || !nota || nota.length>800 || (importe!=null && !positivo(importe)))
    return null;
  return {tipo,nota,estimado:importe==null?null:Number(importe)};
}

export function documentoAjusteCompatible(inc, documento, enFactura = false) {
  if (!documento || documento.reservada || ["duda","duplicado"].includes(documento.dup_estado)
    || (documento.tipo||"factura")!=="factura" || !(Number(documento.total)*(enFactura?1:-1)>0)
    || inc.local!==documento.local || inc.empresa!==documento.empresa) return false;
  const a = nifProveedor(documento.nif), i = nifProveedor(inc.nif);
  return !!a && (i ? a===i : claveProveedor(inc.proveedor)===claveProveedor(documento.proveedor));
}

export function estadoIncidencia(i, facturasPorId, hoy) {
  const abono = facturasPorId.get(i.abono_id), factura = facturasPorId.get(i.factura_aplica_id);
  const asociado = documentoAjusteCompatible(i,abono) ? {id:abono.id,numero:abono.numero_factura,total:Number(abono.total)} : null;
  const aplicado = i.aplicado_centimos && documentoAjusteCompatible(i,factura,true)
    ? {id:factura.id,numero:factura.numero_factura,centimos:Number(i.aplicado_centimos)} : null;
  const acreditado = asociado ? Math.round(Math.abs(asociado.total)*100) : aplicado?.centimos || 0;
  const estimado = i.estimado_centimos==null?null:Number(i.estimado_centimos);
  const resuelta = acreditado>0 && (estimado==null || acreditado>=estimado);
  return {...i,estimado_centimos:estimado,resuelta,retrasada:!resuelta && diasDespues(i.fecha,30)<=hoy,
    pendiente_centimos:estimado==null?null:Math.max(0,estimado-acreditado),abono:asociado,aplicada:aplicado};
}

export function cantidadesRepercutidas(total, reparto) {
  if (total==null || !Number.isFinite(Number(total)) || !Array.isArray(reparto) || !reparto.length) return null;
  let acumulado = 0, asignado = 0;
  const entero = Math.round(Number(total)*100);
  const vistos = new Set();
  const partes = [];
  for (const r of reparto) {
    const empresa = String(r?.empresa || "").trim();
    const puntos = r?.puntos;
    if (!empresa || vistos.has(normal(empresa)) || normal(empresa)===propio || !Number.isInteger(puntos) || puntos<=0) return null;
    vistos.add(normal(empresa));
    acumulado += puntos;
    if (acumulado>10000) return null;
    const hasta = Math.round(entero*acumulado/10000);
    partes.push({empresa,puntos,centimos:hasta-asignado});
    asignado=hasta;
  }
  return {partes,oficina_centimos:entero-asignado};
}
