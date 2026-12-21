// Al juntar dos fichas de la misma persona, qué se trae de la que desaparece (dic 2026).
//
// Solo se rellenan HUECOS: lo que la ficha que se queda ya tiene, manda. Se usa sobre todo al
// juntar «al revés» (se queda la cuenta del panel, que tiene fichajes, y viene la ficha de
// trabajadora con su teléfono, su PIN y sus fechas de alta). Devuelve lo que había antes en la
// ficha que se queda, para que «Deshacer» lo deje igual.

const vacio = (v) => v == null || String(v).trim() === "";

// Columnas sueltas: cada una por su cuenta.
export const FUSION_SUELTAS = ["telefono", "email", "puesto", "fecha_nac", "foto_url", "agora_username", "local"];
// Grupos que van juntos o no van: un PIN a medias (hash sin la búsqueda) no deja fichar.
export const FUSION_GRUPOS = {
  fechas: { clave: "fecha_alta", cols: ["fecha_alta", "fecha_baja"] },
  areas: { clave: "areas_configuradas_en", cols: ["areas_configuradas_en", "areas_configuradas_por"] },
  pin: { clave: "pin_hash", cols: ["pin_hash", "pin_busqueda", "pin_visible_enc", "pin_len", "pin_temporal", "pin_actualizado_en"] },
};

export function rellenoDeFusion(queda, otra, { fechasDeLaOtra = false } = {}) {
  const antes = {}, nuevo = {};
  const poner = (c) => { if (!(c in otra)) return; antes[c] = queda[c] ?? null; nuevo[c] = otra[c] ?? null; };
  for (const c of FUSION_SUELTAS) if (vacio(queda?.[c]) && !vacio(otra?.[c])) poner(c);
  for (const [nombre, g] of Object.entries(FUSION_GRUPOS)) {
    const forzar = nombre === "fechas" && fechasDeLaOtra;
    if (vacio(otra?.[g.clave])) continue;
    if (forzar || vacio(queda?.[g.clave])) g.cols.forEach(poner);
  }
  return { antes, nuevo };
}
