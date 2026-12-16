// Sacar los PDF de un correo adjunto (.eml, message/rfc822). Pasa cuando alguien reenvía varios
// correos de golpe «como archivo adjunto»: lo que llega al buzón es un correo con otros correos
// dentro, y los PDF van en el interior. Sin dependencias: MIME básico (multipart anidado,
// base64 y quoted-printable, nombres en RFC 2047 y RFC 2231). Módulo puro.

const MAX_PROFUNDIDAD = 6;

function separarCabecera(texto) {
  const i = texto.search(/\r?\n\r?\n/);
  if (i < 0) return { cabecera: texto, cuerpo: "" };
  const salto = texto.slice(i).match(/^\r?\n\r?\n/)[0].length;
  return { cabecera: texto.slice(0, i), cuerpo: texto.slice(i + salto) };
}

function cabeceras(bloque) {
  const out = {};
  for (const linea of bloque.replace(/\r?\n[ \t]+/g, " ").split(/\r?\n/)) {
    const j = linea.indexOf(":");
    if (j > 0) out[linea.slice(0, j).trim().toLowerCase()] = linea.slice(j + 1).trim();
  }
  return out;
}

function decodificarPalabras(s) {
  return String(s || "").replace(/=\?([^?]+)\?([bqBQ])\?([^?]*)\?=/g, (_, charset, enc, txt) => {
    try {
      const bytes = enc.toUpperCase() === "B" ? Buffer.from(txt, "base64")
        : Buffer.from(txt.replace(/_/g, " ").replace(/=([0-9A-F]{2})/gi, (_, h) => String.fromCharCode(parseInt(h, 16))), "latin1");
      return new TextDecoder(/utf-?8/i.test(charset) ? "utf-8" : "latin1").decode(bytes);
    } catch { return txt; }
  }).replace(/\?=\s+=\?/g, "");
}

function parametro(valor, nombre) {
  const v = String(valor || "");
  // RFC 2231: filename*=utf-8''nombre%20con%20espacios (y troceado filename*0*=…)
  const trozos = [...v.matchAll(new RegExp(`${nombre}\\*(\\d+)?\\*?=\\s*("?)([^";]*)\\2`, "gi"))];
  if (trozos.length) {
    let t = trozos.map((m) => m[3]).join("");
    const m = t.match(/^([^']*)'[^']*'(.*)$/);
    if (m) t = m[2];
    try { return decodeURIComponent(t); } catch { return t; }
  }
  const m = v.match(new RegExp(`${nombre}\\s*=\\s*("([^"]*)"|[^;\\s]+)`, "i"));
  return m ? decodificarPalabras(m[2] ?? m[1]) : "";
}

function cuerpoBinario(cuerpo, codificacion) {
  const c = String(codificacion || "").toLowerCase();
  if (c === "base64") return Buffer.from(cuerpo.replace(/[^A-Za-z0-9+/=]/g, ""), "base64");
  if (c === "quoted-printable") {
    return Buffer.from(cuerpo.replace(/=\r?\n/g, "").replace(/=([0-9A-F]{2})/gi, (_, h) => String.fromCharCode(parseInt(h, 16))), "latin1");
  }
  return Buffer.from(cuerpo, "latin1");
}

function recorrer(texto, salida, nivel) {
  if (nivel > MAX_PROFUNDIDAD) return;
  const { cabecera, cuerpo } = separarCabecera(texto);
  const h = cabeceras(cabecera);
  const tipo = (h["content-type"] || "text/plain").split(";")[0].trim().toLowerCase();
  if (tipo.startsWith("multipart/")) {
    const frontera = parametro(h["content-type"], "boundary");
    if (!frontera) return;
    const partes = cuerpo.split(new RegExp(`\\r?\\n?--${frontera.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?:--)?[ \\t]*\\r?\\n?`));
    for (const p of partes.slice(1)) if (p.trim()) recorrer(p, salida, nivel + 1);
    return;
  }
  if (tipo === "message/rfc822") {
    const interior = cuerpoBinario(cuerpo, h["content-transfer-encoding"]).toString("latin1");
    recorrer(interior, salida, nivel + 1);
    return;
  }
  const nombre = parametro(h["content-disposition"], "filename") || parametro(h["content-type"], "name");
  const esPdf = tipo === "application/pdf" || (tipo === "application/octet-stream" && /\.pdf$/i.test(nombre));
  if (!esPdf) return;
  const pdf = cuerpoBinario(cuerpo, h["content-transfer-encoding"]);
  if (pdf.subarray(0, 5).toString("latin1") === "%PDF-") salida.push({ nombre: nombre || "adjunto.pdf", pdf });
}

/** @param {Buffer} eml  el correo entero, tal cual  @returns {Array<{nombre:string, pdf:Buffer}>} */
export function pdfsDeEml(eml) {
  const salida = [];
  try { recorrer(Buffer.isBuffer(eml) ? eml.toString("latin1") : String(eml || ""), salida, 0); } catch {}
  return salida;
}
