import { PDFDocument, StandardFonts, rgb } from "pdf-lib";
// PDF de un documento base para una persona, con el recuadro donde firmará. Helvetica base (WinAnsi):
// lo que esa letra no sabe escribir se cambia por su equivalente sin acento o por «?».
const ANCHO = 595, ALTO = 842, M = 60, CAJA = { ancho: 240, alto: 75 };
const EXTRA = "€‚ƒ„…†‡ˆ‰Š‹ŒŽ‘’“”•–—˜™š›œžŸ";
export const imprimible = (t) => [...String(t ?? "").normalize("NFC")].map((c) =>
  /[\x20-\x7e\xa1-\xff]/.test(c) || EXTRA.includes(c) ? c : /\s/.test(c) ? " " : (c.normalize("NFD")[0].match(/[\x20-\x7e]/) || ["?"])[0]).join("");
export const rellenar = (texto, d) => String(texto || "").replace(/\{(empresa|nif|local|nombre|dni)\}/g, (_, k) => d[k] || "________");

export function partir(texto, ancho, medir) {
  const lineas = []; let l = "";
  for (const p of imprimible(texto).split(/\s+/).filter(Boolean)) {
    const n = l ? l + " " + p : p;
    if (l && medir(n) > ancho) { lineas.push(l); l = p; } else l = n;
  }
  return l ? [...lineas, l] : lineas;
}

async function bloqueFirma(ctx, d) {
  const { hoja, normal, negrita } = ctx;
  if (ctx.y - 66 - CAJA.alto < 36) ctx.salto();
  const y = ctx.y - 14, page = ctx.page;
  page.drawLine({ start: { x: M, y }, end: { x: ANCHO - M, y }, thickness: 0.8, color: rgb(.75, .75, .75) });
  page.drawText("He recibido y leído este documento.", { x: M, y: y - 22, size: 11, font: negrita });
  page.drawText(imprimible(`${d.nombre || ""}${d.dni ? " · " + d.dni : ""}`), { x: M, y: y - 40, size: 11, font: normal });
  const top = y - 52, x = M;
  page.drawRectangle({ x, y: top - CAJA.alto, width: CAJA.ancho, height: CAJA.alto, borderWidth: 0.8, borderColor: rgb(.6, .6, .6) });
  page.drawText("Firma", { x: x + 6, y: top - 12, size: 8, font: normal, color: rgb(.5, .5, .5) });
  return { pagina: hoja(), x: x / ANCHO, y: (ALTO - top) / ALTO, ancho: CAJA.ancho / ANCHO, alto: CAJA.alto / ALTO };
}
async function contexto(pdf) {
  const normal = await pdf.embedFont(StandardFonts.Helvetica), negrita = await pdf.embedFont(StandardFonts.HelveticaBold);
  const ctx = { pdf, normal, negrita, page: null, y: 0, hoja: () => pdf.getPageCount(), salto() { this.page = pdf.addPage([ANCHO, ALTO]); this.y = ALTO - M; } };
  ctx.salto(); return ctx;
}

/** → { bytes, posicion } (posicion solo si lleva firma) */
export async function crearPdfBase({ nombre, texto, pdf: subido, firma }, d) {
  // Un PDF subido no se toca: solo se le añade una hoja final para firmar el recibí.
  if (subido) {
    const pdf = await PDFDocument.load(subido);
    if (!firma) return { bytes: Buffer.from(subido), posicion: null };
    const ctx = await contexto(pdf);
    ctx.page.drawText(partir(nombre, 440, (t) => ctx.negrita.widthOfTextAtSize(t, 16))[0] || "", { x: M, y: ctx.y - 10, size: 16, font: ctx.negrita }); ctx.y -= 30;
    const posicion = await bloqueFirma(ctx, d);
    return { bytes: Buffer.from(await pdf.save()), posicion };
  }
  const pdf = await PDFDocument.create(); pdf.setTitle(imprimible(nombre)); pdf.setLanguage("es");
  const ctx = await contexto(pdf), util = ANCHO - 2 * M;
  const escribir = (t, { font = ctx.normal, size = 11, sangria = 0, antes = 0, alto = 15.5, color, junto = 0 }) => {
    const ls = partir(t, util - sangria, (s) => font.widthOfTextAtSize(s, size));
    ctx.y -= antes;
    if (ctx.y - junto < M) ctx.salto();
    ls.forEach((l, i) => {
      if (ctx.y < M) ctx.salto();
      if (sangria && !i) ctx.page.drawText("•", { x: M + 4, y: ctx.y - size, size, font });
      ctx.page.drawText(l, { x: M + sangria, y: ctx.y - size, size, font, ...(color ? { color } : {}) }); ctx.y -= alto;
    });
  };
  escribir(`${d.empresa || ""}${d.nif ? " · NIF " + d.nif : ""}`, { size: 9, color: rgb(.4, .4, .4) });
  escribir(nombre, { font: ctx.negrita, size: 20, alto: 26, antes: 6 });
  ctx.y -= 6;
  for (const l of rellenar(texto, d).split("\n").map((x) => x.trim()).filter(Boolean)) {
    if (l.startsWith("# ")) escribir(l.slice(2), { font: ctx.negrita, size: 12, antes: 11, alto: 17, junto: 40 });
    else if (l.startsWith("- ")) escribir(l.slice(2), { sangria: 18, antes: 2 });
    else escribir(l, { antes: 3 });
  }
  const posicion = firma ? await bloqueFirma(ctx, d) : null;
  return { bytes: Buffer.from(await pdf.save()), posicion };
}
