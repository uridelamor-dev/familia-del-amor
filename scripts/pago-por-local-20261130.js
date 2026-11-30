import {nifValido,normNif} from "../src/modules/facturas/emisor.js";
import {vencimientoManualValido} from "../src/modules/facturas/vencimiento.js";

export const localesPagoNoviembre = [
  ["Pilar Ayllón Torres","Can Mateu - Tordera"],
  ["Pilar Ayllón Torres","Botiga d'en Mateu - Tordera"],
  ["Mateu Del Amor Salinas","Tribeca - Palafolls"],
  ["Mateu Del Amor Salinas","La Tapa Ibérica - Tordera"],
];

// Las reglas se identifican por el NIF de la ficha existente; una excepción
// se materializa solo en el titular y local a los que corresponde.
export function matrizPagoLocales(proveedores) {
  return localesPagoNoviembre.flatMap(([empresa,local])=>proveedores.filter(p=>nifValido(normNif(p.nif))
    && (!p.local||p.local===local)).map(p=>({empresa,local,nif:normNif(p.nif),proveedor:p.proveedor,medio:"banco"})));
}

export function simularPagoNoviembre(f, matriz, {vencimientosImpresos={}, excepciones={}}={}) {
  if (!localesPagoNoviembre.some(([titular,local])=>titular===f.empresa&&local===f.local) ||
      !String(f.fecha||"").startsWith("2026-11-") || f.reservada ||
      !["factura","albaran"].includes(f.tipo) || ["duda","duplicado"].includes(f.dup_estado) ||
      f.tipo==="albaran"&&f.conciliado_con || !(Number(f.total)>0)) return null;
  if (excepciones[f.id]) return {estado:"revisar",motivo:excepciones[f.id]};
  if (f.just_banco||["banco","tarjeta"].includes(f.pago_medio)||f.pago_origen==="manual"&&f.pago_justificante)
    return {estado:"conservar",motivo:"Pago previo con medio o justificante"};
  const nif=normNif(f.nif);
  if (!nifValido(nif)) return {estado:"revisar",motivo:"Identidad del proveedor no acreditada"};
  const regla=matriz.find(r=>r.empresa===f.empresa&&r.local===f.local&&r.nif===nif);
  if (regla) {
    const fecha=vencimientosImpresos[f.id];
    if (fecha && !vencimientoManualValido(fecha)) throw Error("Vencimiento impreso no válido para la compra "+f.id);
    return {estado:"banco",vencimiento:fecha||null};
  }
  if (!vencimientoManualValido(f.fecha)) return {estado:"revisar",motivo:"Fecha del original no válida"};
  return {estado:"efectivo",fecha_pago:f.fecha};
}
