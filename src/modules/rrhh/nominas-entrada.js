import { leerTextoNominas } from './nominas-pdf.js';

export async function correspondeNominas({nombre, pdf}, leer = leerTextoNominas) {
  if (/\bN[ÓO]MIN(?:A|E)S?(?=[\s._-]|$)|RESUM[\s_-]*COSTOS|RECIBO[\s_-]*SALARIOS/i.test(nombre || '')) return true;
  if (!Buffer.isBuffer(pdf) || pdf.length > 15 * 1024 * 1024) return false;
  const paginas = await leer(pdf).catch(() => []);
  return paginas.some(p => /TOTALIZACI[ÓO]N:?\s+Ct\.|L[IÍ]QUIDO TOTAL A PERCIBIR|L[IÍ]QUID TOTAL A PERCEBRE|RESUM COSTOS/i.test(p));
}
export function remitenteNominasAutenticado(headers, remitente) {
  const dominio=remitente.split('@')[1];
  if(!dominio)return false;
  const resultado=headers.find(h=>h.name.toLowerCase()==='authentication-results' && /^mx\.google\.com\s*;/i.test(h.value));
  const dmarc=resultado?.value.match(/\bdmarc=pass\b[^;]*\bheader\.from=([^\s;]+)/i);
  return dmarc?.[1].toLowerCase()===dominio;
}
