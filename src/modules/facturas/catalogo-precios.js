import { normNif, nifValido, esNifPropio } from "./emisor.js";

export const CATALOGO_PRECIOS_SCHEMA = `
ALTER TABLE factura_lineas ADD COLUMN IF NOT EXISTS catalogo JSONB;
CREATE TABLE IF NOT EXISTS facturas_umbral_producto (
 clave TEXT PRIMARY KEY, margen NUMERIC NOT NULL CHECK(margen>=0 AND margen<=1000)
);`;

const numero = v => (typeof v==="number" || typeof v==="string" && v.trim()) && Number.isFinite(Number(v)) ? Number(v) : null;
const corto = v => typeof v==="string" ? v.trim().slice(0,60) || null : null;

export function datosCatalogo(cruda, linea, ivaIncluido) {
  const literal = String(linea.descripcion||"").normalize("NFD").replace(/\p{M}/gu,"").toLowerCase().trim();
  const unidad = corto(cruda.unidad_compra) || corto(cruda.unidad);
  const tipo = numero(cruda.iva_pct);
  const tasa = tipo!=null && tipo>=0 && tipo<=100 ? tipo : null;
  const cargo = /^(?:s\s*\.\s*l\.?|portes?(?:\s+.*)?|servicios? de transporte|services? de transport|envase(?:s)? retornable(?:s)?|devolucion de envases?)$/.test(literal)
    || cruda.clase_linea==="cargo" && /servicio|porte|retornable|transporte|deposito/.test(literal);
  return {
    codigo: corto(cruda.codigo_proveedor),
    clase: cargo?"cargo":"producto",
    iva_pct:tasa, unidad_compra:unidad, unidad_precio:corto(cruda.unidad_precio),
    ibee:numero(cruda.ibee), punto_verde:numero(cruda.punto_verde),
    precio_neto:linea.dudosa || cargo || linea.precio_unitario==null || (ivaIncluido && tasa==null)
      ? null : Math.round(linea.precio_unitario/(ivaIncluido?1+tasa/100:1)*1e6)/1e6,
  };
}

export function limpiarDescripcionCatalogo(texto) {
  return String(texto||"").replace(/\s*\((?:dto\.?|descuento|ibee|punto verde)\s*[:=]?\s*\d+(?:[.,]\d+)?\s*(?:%|€)?\)/gi,"").trim() || texto;
}

export function claveCatalogo(meta,nif,alternativa) {
  const registrado = normNif(nif);
  return nifValido(registrado) && !esNifPropio(registrado) && meta.codigo && meta.clase==="producto"
    ? "ref:"+registrado+":"+meta.codigo.toUpperCase() : alternativa;
}

export const PRECIO_NETO_SQL = `CASE WHEN l.dudosa OR l.precio_unitario<0 THEN NULL
  WHEN COALESCE(f.lineas_iva_incluido,FALSE)
  THEN l.precio_unitario/NULLIF(1+NULLIF(l.catalogo->>'iva_pct','')::numeric/100,0) ELSE l.precio_unitario END`;
// Lo que costó una línea SIN IVA, para poder sumarla con las demás. En un ticket los precios lo
// llevan dentro: se quita en la proporción base ÷ (base + cuota) de ese mismo ticket. Con un solo
// tipo de IVA es exacto; con varios, el total del ticket es exacto y el reparto entre sus líneas,
// aproximado. Sin cuota no se inventa: queda sin importe.
export const IMPORTE_NETO_SQL = `CASE WHEN COALESCE(f.lineas_iva_incluido,FALSE)
  THEN l.importe*f.base_imponible/NULLIF(f.base_imponible+f.cuota_iva,0) ELSE l.importe END`;
export const ES_MERCANCIA_SQL = `COALESCE(l.catalogo->>'clase','producto') <> 'cargo'`;
