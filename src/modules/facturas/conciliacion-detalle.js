import { MISMO_PROVEEDOR } from "./duplicados.js";
import { albaranSinValorar } from "./albaranes.js";
import { unidadComparable } from "./precio-referencia.js";
import { normNif } from "./emisor.js";
import { claveProducto } from "./lineas.js";
import { seLeenLineas } from "./categorias.js";
import { vencimientoManualValido } from "./vencimiento.js";

const num = v => v == null || String(v).trim() === "" ? NaN : Number(v);
const cent = v => Math.round(num(v) * 100);
const titularContado = new Set(["pilar ayllon torres", "mateu del amor salinas"]);

export function esCompraDirecta(factura, propuesta, categorias) {
  if (factura.tipo === "ticket") return true;
  return num(factura.total) > 0 && propuesta.estado === "sin-albaranes" && !propuesta.referencias?.length
    && !seLeenLineas(categorias);
}

export function mismoAmbitoCompra(f, a) {
  return !!f.local && !!f.empresa && claveProducto(f.local) === claveProducto(a.local)
    && claveProducto(f.empresa) === claveProducto(a.empresa) && MISMO_PROVEEDOR(f, a);
}

export function sonAbonoYFactura(abono, factura) {
  return !!abono && !!factura && abono.id !== factura.id && [abono, factura].every(f =>
    (f.tipo || "factura") === "factura" && f.dup_estado !== "duda" && !f.reservada)
    && num(abono.total) < 0 && num(factura.total) > 0 && mismoAmbitoCompra(abono, factura);
}

export function coberturaAlbaranesPagados(factura, albaranes, ahora) {
  if (factura.tipo !== "factura" || Number(factura.pagado) || !titularContado.has(claveProducto(factura.empresa))
    || !(cent(factura.total) > 0) || !factura.conciliado_con) return null;
  let ids;
  try { ids = JSON.parse(factura.conciliado_con); } catch { return null; }
  if (!Array.isArray(ids) || !ids.length || new Set(ids).size !== ids.length) return null;
  const nif = normNif(factura.nif);
  if (!nif) return null;
  const apuntados = albaranes.filter(a => ids.includes(a.id) && normNif(a.nif) === nif && String(a.conciliado_con) === String(factura.id)
    && a.tipo === "albaran" && a.dup_estado !== "duda" && !a.reservada && mismoAmbitoCompra(factura,a));
  const acreditados = apuntados.filter(a => Number(a.pagado) && ["efectivo","tarjeta"].includes(a.pago_medio)
    && vencimientoManualValido(a.fecha_pago) && a.fecha_pago <= ahora && String(a.pago_justificante || "").trim()
    && !a.pago_revision && cent(a.total) > 0);
  if (!acreditados.length) return null;
  const importe = acreditados.reduce((s,a) => s + cent(a.total), 0);
  const completa = acreditados.length === ids.length && importe === cent(factura.total);
  const fecha = acreditados.map(a=>a.fecha_pago).sort().at(-1);
  return { completa, importe: importe / 100, fecha, albaranes: acreditados.map(a=>a.id) };
}

function agruparLineas(lineas) {
  const grupos = new Map();
  for (const l of lineas) {
    const producto = claveProducto(l.descripcion), unidad = unidadComparable(l.unidad);
    const factor = num(l.factor_unidad ?? 1);
    if (!producto) continue;
    const clave = JSON.stringify([producto, unidad || claveProducto(l.unidad), factor]);
    const grupo = grupos.get(clave) || { descripcion:l.descripcion, unidad:l.unidad, cantidad:0, neto:0, valido:!!unidad && factor > 0 };
    const cantidad = num(l.cantidad), importe = num(l.importe);
    grupo.valido &&= !l.dudosa && cantidad > 0 && importe >= 0;
    grupo.cantidad += cantidad;
    grupo.neto += importe;
    grupos.set(clave, grupo);
  }
  return grupos;
}

export function compararPreciosConciliados(factura, albaranes) {
  const documentados = albaranes.filter(a=>!albaranSinValorar(a)).flatMap(a => a.lineas || []);
  const deFactura = agruparLineas(factura.lineas || []), entregadas = agruparLineas(documentados);
  const faltanDetalles = !factura.lineas?.length || albaranes.some(a => !a.lineas?.length || albaranSinValorar(a));
  const ivaDistinto = albaranes.some(a => Boolean(a.lineas_iva_incluido) !== Boolean(factura.lineas_iva_incluido));
  const filas = [];
  let comparadas = 0;
  for (const [clave, f] of deFactura) {
    const a = entregadas.get(clave);
    if (ivaDistinto || !a?.valido || !f.valido) continue;
    comparadas++;
    const precioFactura = f.neto / f.cantidad;
    const precioAlbaranes = a.neto / a.cantidad;
    const diferencia = Math.round((precioFactura - precioAlbaranes) * 10000) / 10000;
    if (diferencia !== 0) filas.push({ producto:f.descripcion, unidad:f.unidad, cantidadFactura:f.cantidad,
      cantidadAlbaranes:a.cantidad, precioFactura, precioAlbaranes, diferencia });
  }
  return { filas, comparadas, sinComparar: deFactura.size + entregadas.size - comparadas * 2, faltanDetalles, ivaDistinto };
}
