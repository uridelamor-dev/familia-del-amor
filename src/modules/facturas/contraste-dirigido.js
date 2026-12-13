import { compararDetalle } from './contraste-detalle.js';
import { completarIva } from './iva-inferido.js';
// Conciliación conservadora: no promedia ni construye una factura mezclando importes.
import { compararLecturas, controlesLectura, CAMPOS_REVISION } from './validacion-lectura.js';
import { normNif, nifValido, esNuestra } from './emisor.js';
const nombre = v => String(v || '').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toUpperCase().replace(/[^A-Z0-9]/g,'');

export const nifComprobable = nifValido;
export function prepararContraste(lecturas, fichas=[], nuestras=[], propios=[]) {
  const copias=structuredClone(lecturas);
  const cambios=[];
  for(const d of copias)for(const campo of ['nif_proveedor','nif_receptor']) {
    const literal=String(d[campo]||'').replace(/[\s.\-/]/g,'').toUpperCase();
    if(literal.startsWith('ES') && normNif(literal)!==literal) {
      cambios.push({campo,antes:d[campo],valor:normNif(literal),origen:'Prefijo de país ES; misma identidad fiscal'});
      d[campo]=normNif(literal);
    }
  }
  for (const d of copias) { const cambio=completarIva(d); if(cambio) cambios.push(cambio); }
  // Solo fichas confirmadas por una persona y corroboradas por un NIF leído del original.
  // Un historial de OCR repetido no es prueba de identidad.
  for(const d of copias) {
    if(esNuestra(d.proveedor,d.nif_proveedor,nuestras,propios)) continue;
    const candidatas=fichas.filter(f=>f.autor && nombre(f.proveedor)===nombre(d.proveedor) && nifComprobable(f.nif));
    const nifs=[...new Set(candidatas.map(f=>normNif(f.nif)))];
    if(!d.nif_proveedor && nifs.length===1 && lecturas.some(l=>nombre(l.proveedor)===nombre(d.proveedor) && normNif(l.nif_proveedor)===nifs[0]) && !esNuestra('',nifs[0],nuestras)) {
      d.nif_proveedor=nifs[0];
      cambios.push({campo:'nif_proveedor',valor:nifs[0],origen:'Ficha humana corroborada por otra lectura'});
    }
  }
  // Se conservan las transcripciones del nombre. El maestro solo contrasta el NIF.
  return {lecturas:copias,cambios};
}
export function camposParaRelectura(avisos) {
  const permitidos=new Set([...CAMPOS_REVISION,'nif_receptor','iva_desglose','iva_no_cuadra','descuadre_total','imagen','lineas']);
  return [...new Set(avisos.map(a=>a.campo || a.clave).filter(c=>permitidos.has(c)))].slice(0,20);
}
export function elegirLecturaContrastada(primera,segunda,tercera) {
  // Se exige una cabecera completa ya observada, corroborada por la relectura.
  // Si la tercera propone un valor nuevo, vuelve a revisión humana.
  if(controlesLectura(tercera).length) return null;
  for(const candidata of [primera,segunda]) {
    if(!controlesLectura(candidata).length && !compararLecturas(candidata,tercera).length
      && JSON.stringify(candidata.iva_desglose || [])===JSON.stringify(tercera.iva_desglose || [])) {
      // Nunca recuperar una extracción de líneas cortada con una lectura que no incluye líneas.
      if(['ilegible','recortada'].includes(primera.calidad_imagen) || primera._lecturaIncompleta || (primera.campos_dudosos || []).some(c=>/linea|producto/i.test(c))) return null;
      const resultado={...structuredClone(candidata),lineas:structuredClone(primera.lineas || []),_pistasFecha:primera._pistasFecha};
      // La cabecera elegida no puede validar un detalle extraído contra otra base.
      if(controlesLectura(resultado).length || compararDetalle(resultado,tercera).length) return null;
      return resultado;
    }
  }
  return null;
}
