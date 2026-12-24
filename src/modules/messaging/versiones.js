// VARIAS VERSIONES DE UN MENSAJE Y LA FORMA DE DARSE DE BAJA. PURO (24 dic 2026).
//
// Ciento cincuenta mensajes calcados al día es lo que más se parece a un robot. En el mismo cuadro se
// escriben varias versiones separadas por una línea con «---» y a cada persona le toca una, siempre la
// misma: si la campaña se corta y se retoma, no cambia.
const SEPARADOR = /^[ \t]*-{3,}[ \t]*$/m;
export const MAX_VERSIONES = 6;

export function partirVersiones(texto) {
  const v = String(texto ?? "").replace(/\r/g, "").split(new RegExp(SEPARADOR.source, "gm")).map((x) => x.trim()).filter(Boolean).slice(0, MAX_VERSIONES);
  return v.length ? v : [String(texto ?? "")];
}
export function elegirVersion(texto, telefono) {
  const v = partirVersiones(texto);
  if (v.length === 1) return v[0];
  let h = 7;
  for (const c of String(telefono ?? "").replace(/\D/g, "").slice(-9)) h = (h * 31 + Number(c) + 1) % 1000003;
  return v[h % v.length];
}

const BAJA = {
  es: "Si no quieres más mensajes, responde BAJA.", ca: "Si no vols més missatges, respon BAJA.",
  en: "To stop these messages, reply BAJA.", fr: "Pour ne plus recevoir de messages, répondez BAJA.",
  de: "Keine Nachrichten mehr? Antworte mit BAJA.", it: "Per non ricevere altri messaggi, rispondi BAJA.",
  nl: "Geen berichten meer? Antwoord BAJA.", pt: "Para não receber mais mensagens, responda BAJA.",
};
const YA_LO_DICE = /\bBAJA\b|\bSTOP\b|(dar(se|te|me)?|d[oó]na(r|t)[\w-]*) de baixa|(dar(se|te|me)?|date) de baja/;
/** Añade cómo darse de baja, si el texto no lo dice ya. */
export function conBaja(texto, idioma = "es") {
  const t = String(texto ?? "").trimEnd();
  return !t || YA_LO_DICE.test(t) ? t : `${t}\n\n${BAJA[String(idioma || "es").slice(0, 2).toLowerCase()] || BAJA.es}`;
}

/** ¿Esto que ha contestado es una baja? «Baja», «BAJA.», «stop»… y nada más. */
export function pideBaja(texto) {
  const t = String(texto ?? "").toUpperCase().replace(/[^A-ZÁÉÍÓÚ ]+/g, " ").replace(/\s+/g, " ").trim();
  return ["BAJA", "STOP", "NO MOLESTAR", "DAR DE BAJA", "DARME DE BAJA", "UNSUBSCRIBE", "BAIXA"].includes(t);
}

/** De lo que propone la IA, solo lo que conserva las mismas variables y enlaces del original. */
export function versionesValidas(original, propuestas) {
  const marcas = (t) => [...new Set(String(t).match(/\{\w+\}|https?:\/\/\S+/gi) || [])].map((x) => x.toLowerCase()).sort().join("|");
  const cifras = (t) => (String(t).match(/\d+(?:[.,:]\d+)*/g) || []).sort().join("|");
  const base = partirVersiones(original)[0], vistos = new Set([base]);
  return [base, ...(Array.isArray(propuestas) ? propuestas : []).map((x) => String(x || "").trim())
    .filter((x) => x && !SEPARADOR.test(x) && marcas(x) === marcas(base) && cifras(x) === cifras(base) && !vistos.has(x) && vistos.add(x))].slice(0, 4);
}
