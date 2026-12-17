// ¿Es de verdad un PDF o una imagen lo que se ha subido? El tipo que manda el navegador lo
// decide el nombre del archivo y se puede falsear; los primeros bytes, no. Un HTML o un SVG
// disfrazado de «factura.pdf» acabaría servido desde el dominio del panel.
// (Auditoría de contabilidad, 18 dic 2026, M6.) PURO.

export const MAX_TOTAL_SUBIDA = 120 * 1024 * 1024;   // por petición: 30 fotos de móvil de sobra

const empieza = (b, firma, desde = 0) => firma.every((x, i) => b[desde + i] === x);

/** El tipo real del contenido, o null si no es PDF ni una imagen de las que se leen. */
export function tipoReal(buffer) {
  const b = buffer || Buffer.alloc(0);
  if (b.length < 12) return null;
  if (empieza(b, [0x25, 0x50, 0x44, 0x46])) return "application/pdf";                    // %PDF
  if (empieza(b, [0xff, 0xd8, 0xff])) return "image/jpeg";
  if (empieza(b, [0x89, 0x50, 0x4e, 0x47])) return "image/png";
  if (empieza(b, [0x52, 0x49, 0x46, 0x46]) && empieza(b, [0x57, 0x45, 0x42, 0x50], 8)) return "image/webp";
  if (empieza(b, [0x47, 0x49, 0x46, 0x38])) return "image/gif";
  if (empieza(b, [0x66, 0x74, 0x79, 0x70], 4)) {                                          // ....ftyp
    const marca = b.subarray(8, 12).toString("latin1");
    if (/^(heic|heix|hevc|hevx|mif1|msf1|heif)$/.test(marca)) return "image/heic";
    if (marca === "avif") return "image/avif";
  }
  if (empieza(b, [0x49, 0x49, 0x2a, 0x00]) || empieza(b, [0x4d, 0x4d, 0x00, 0x2a])) return "image/tiff";
  return null;
}

/** Comprueba una tanda de archivos de multer. Devuelve { ok } o { ok:false, error } en castellano. */
export function validarSubida(archivos = []) {
  const total = archivos.reduce((s, f) => s + (f.size || (f.buffer ? f.buffer.length : 0)), 0);
  if (total > MAX_TOTAL_SUBIDA) {
    return { ok: false, status: 413, error: `Son ${Math.round(total / 1048576)} MB de golpe y el máximo por subida es ${MAX_TOTAL_SUBIDA / 1048576} MB. Súbelos en varias tandas; no se ha guardado nada.` };
  }
  return { ok: true };
}
