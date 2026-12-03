// Conserva los separadores y ceros que identifican el documento.
const FORMATO = /^[A-Z0-9]+(?:[./-][A-Z0-9]+)*$/;

export function claveReferenciaAlbaran(valor) {
  return String(valor ?? "").normalize("NFKC").toUpperCase()
    .replace(/[‐‑‒–—]/g, "-").replace(/\s*([./-])\s*/g, "$1").trim();
}

export function referenciasAlbaranValidas(valores) {
  if (!Array.isArray(valores)) return [];
  return [...new Set(valores.filter(v => typeof v === "string").map(claveReferenciaAlbaran)
    .filter(v => v.length <= 40 && FORMATO.test(v) && /\d/.test(v)))].slice(0, 200);
}

export function leerReferenciasAlbaran(texto) {
  const normalizado = String(texto ?? "").normalize("NFD").replace(/\p{M}/gu, "");
  const patron = /\balbara(?:n)?\b(?:[ \t]+[:#]?[ \t]*|[:#][ \t]*)(?:(?:n[.º°][ \t]*|num(?:ero)?\.?[ \t]+)[:#]?[ \t]*)?([A-Z0-9]+(?:[ \t]*[./‐‑‒–—-][ \t]*[A-Z0-9]+)*)/gi;
  const formatos = /(?<![A-Z0-9])(?:CV\d{3}\/\d{5,}|\d{4}-AL-\d{3,}|VE\d{2}\/\d{3,})(?![A-Z0-9])/gi;
  const ddi = /\b\d{1,2}[./-]\d{1,2}[./-]\d{4}\s*\/\s*(\d{8,12})(?=\s*\/)/g;
  return referenciasAlbaranValidas([
    ...[...normalizado.matchAll(patron)].map(m => m[1]),
    ...[...normalizado.matchAll(formatos)].map(m => m[0]),
    ...[...normalizado.matchAll(ddi)].map(m => m[1]),
  ]);
}

export function referenciasParaCotejo(factura) {
  const valores=referenciasAlbaranValidas(factura.referencias_albaranes?.length ? factura.referencias_albaranes : leerReferenciasAlbaran(factura.concepto));
  // El OCR puede pegar una etiqueta de la columna contigua al número.
  return referenciasAlbaranValidas(valores
    .filter(v=>!/^\d{1,2}[./-]\d{1,2}[./-]\d{2,4}(?:CANTIDAD|QUANTITAT)$/.test(v))
    .map(v=>v.replace(/^(\d{6,})[.\/-](?:DATA|FECHA|VENCE)$/,'$1')));
}
