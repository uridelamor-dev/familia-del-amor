// El menú que una reserva trae elegido (28 dic 2026, pedido de Uriel). PURO.
//
// Un cliente eligió el Tapeo para 6 y solo quedó en una nota que el local no ve. Ahora la reserva lo lleva (`reservas.menu`), sale
// en el panel y en la tablet, y el grupo del local se entera. Sin menú, todo sigue como siempre.
// Precios y platos son los de la carta (`messaging/cartas/`): hay un test que falla si dejan de coincidir.
const GRUPO = ["La Tapeta - Blanes", "Cooperativa - Blanes", "La Tapeta - Lloret", "La Tapeta - Girona"];
export const MENUS = [
  { id: "tapeo", nombre: "Tapeo", precio: 23, min: 4, locales: GRUPO, platos: "bravas, sumaia, tortilla de patatas, tiras de pollo, provolone, coca de virutas, queso manchego, pan y postre", bebida: "bebida aparte" },
  { id: "compartim", nombre: "Compartim", precio: 28, min: 4, locales: GRUPO, platos: "4 mini hamburguesas, jamón de bellota, surtido de quesos, croquetas, huevos rotos, pulpo a la gallega, pan y postre", bebida: "bebida aparte" },
  { id: "romantico", nombre: "Romántico", precio: 30, min: 2, max: 2, locales: GRUPO, platos: "copa de cava, 2 mini hamburguesas, queso manchego, jamón de bellota, pulpo a la gallega, pan y postre", bebida: "copa de cava incluida, el resto de la bebida aparte" },
];
export const IDS_MENU = MENUS.map((m) => m.id);
export const MENU_SCHEMA = `ALTER TABLE reservas ADD COLUMN IF NOT EXISTS menu TEXT NOT NULL DEFAULT '';`;

export const menuDe = (id) => MENUS.find((m) => m.id === id) || null;
export const nombreMenu = (id) => menuDe(id)?.nombre || "";
export const menusDe = (local) => MENUS.filter((m) => m.locales.includes(local));

/** ¿Vale ese menú en ese local y para esos comensales? → { ok, motivo, mensaje } */
export function comprobarMenu(id, { local, personas } = {}) {
  const m = menuDe(id);
  if (!m || !m.locales.includes(local)) {
    const hay = menusDe(local).map((x) => x.nombre).join(", ");
    return { ok: false, motivo: "menu_local", mensaje: `Ese menú no existe en ${local}.${hay ? ` Allí hay: ${hay}.` : " Allí no hay menús de grupo: se pide de la carta."} No lo des por apuntado.` };
  }
  const n = Number(personas);
  if (n < m.min || (m.max && n > m.max)) {
    return { ok: false, motivo: "menu_personas", mensaje: `El menú ${m.nombre} es ${m.max === m.min ? `para ${m.min} personas` : `a partir de ${m.min} personas`} y la reserva es de ${n}. Explícaselo; no lo des por apuntado.` };
  }
  return { ok: true, motivo: null };
}

/** «Tapeo (23 €/persona, bebida aparte)» y sus platos: lo que necesita la cocina. */
export function lineaMenu(id) {
  const m = menuDe(id);
  if (!m) return "";
  return `\n🍽️ Menú *${m.nombre}* (${[`${m.precio} €/persona`, m.bebida].filter(Boolean).join(", ")})\n${m.platos[0].toUpperCase()}${m.platos.slice(1)}.`;
}

/** Texto autorizado por Uriel el 28 dic 2026 (grupos y Romántico). No cambiarlo sin enseñárselo. En false, no se manda. */
export const MENUS_AUTORIZADOS = true;
const PROPUESTA = {
  es: (t, c) => `Por si os apetece, para grupos tenemos dos menús para compartir:\n\n🍽️ *Tapeo* · ${t} € por persona\nBravas, Tortilla, Tiras de pollo, Provolone, Coca de virutas, Queso y Postre\n\n🍽️ *Compartim* · ${c} € por persona\nMini hamburguesas, Jamón de bellota, Croquetas, Huevos rotos, Pulpo y Postre\n\nBebida aparte. Es solo una idea, también podéis pedir de la carta. Si os gusta alguno, dímelo por aquí 😊`,
  ca: (t, c) => `Per si us ve de gust, per a grups tenim dos menús per compartir:\n\n🍽️ *Tapeo* · ${t} € per persona\nBraves, Truita, Tires de pollastre, Provolone, Coca d’encenalls, Formatge i Postres\n\n🍽️ *Compartim* · ${c} € per persona\nMini hamburgueses, Pernil de gla, Croquetes, Ous estrellats, Pop i Postres\n\nBeguda a part. És només una idea, també podeu demanar de la carta. Si us agrada algun, digues-m’ho per aquí 😊`,
  en: (t, c) => `In case you fancy it, we have two sharing menus for groups:\n\n🍽️ *Tapeo* · €${t} per person\nPatatas bravas, Spanish omelette, Chicken strips, Provolone, Coca with cured ham shavings, Cheese and Dessert\n\n🍽️ *Compartim* · €${c} per person\nMini burgers, Iberian ham, Croquettes, Broken eggs, Octopus and Dessert\n\nDrinks not included. It’s just an idea, you can also order from the regular menu. If you like one, just tell me here 😊`,
};
const PROPUESTA_DOS = {
  es: (r) => `Por si os apetece, para dos tenemos un menú para compartir:\n\n🍽️ *Romántico* · ${r} € por persona\nCopa de cava, Mini hamburguesas, Queso manchego, Jamón de bellota, Pulpo a la gallega, Pan y Postre\n\nEs solo una idea, también podéis pedir de la carta. Si os gusta, dímelo por aquí 😊`,
  ca: (r) => `Per si us ve de gust, per a dos tenim un menú per compartir:\n\n🍽️ *Romántico* · ${r} € per persona\nCopa de cava, Mini hamburgueses, Formatge manxec, Pernil de gla, Pop a la gallega, Pa i Postres\n\nÉs només una idea, també podeu demanar de la carta. Si us agrada, digues-m’ho per aquí 😊`,
  en: (r) => `In case you fancy it, we have a sharing menu for two:\n\n🍽️ *Romántico* · €${r} per person\nGlass of cava, Mini burgers, Manchego cheese, Iberian ham, Galician-style octopus, Bread and Dessert\n\nIt’s just an idea, you can also order from the regular menu. If you like it, just tell me here 😊`,
};
/** Los menús de grupo (4 o más) o el Romántico (justo 2), dichos UNA vez al confirmar una reserva nueva (28 dic 2026, Uriel: «que se lo piensen, no como una obligación»).
 *  Texto fijo, no lo escribe la IA: así nunca insiste ni se inventa un precio. '' = no toca. */
export function propuestaMenus({ local, personas, menu, idioma, autorizado = MENUS_AUTORIZADOS } = {}) {
  if (!autorizado || menuDe(menu)) return "";
  const r = comprobarMenu("romantico", { local, personas }).ok && menuDe("romantico");
  if (r) return (PROPUESTA_DOS[idioma] || PROPUESTA_DOS.es)(r.precio);
  const [t, c] = ["tapeo", "compartim"].map((id) => comprobarMenu(id, { local, personas }).ok && menuDe(id));
  return t && c ? (PROPUESTA[idioma] || PROPUESTA.es)(t.precio, c.precio) : "";
}

/** El aviso al grupo cuando el menú se apunta, se cambia o se quita en una reserva que ya tenía. */
export function avisoMenuGrupo(reserva, antes, fecha) {
  const cual = `${reserva.nombre_reserva} · ${fecha}, ${String(reserva.hora || "").slice(0, 5)} · ${reserva.personas} persona${Number(reserva.personas) === 1 ? "" : "s"}`;
  if (!reserva.menu) return `🍽️ *Menú quitado de una reserva*\n${cual}\nYa no quieren el ${nombreMenu(antes) || "menú"}: pedirán de la carta.`;
  return `🍽️ *Menú ${antes ? "cambiado" : "apuntado"} en una reserva*\n${cual}${lineaMenu(reserva.menu)}`;
}

const plano = (s) => String(s || "").normalize("NFD").replace(/\p{M}/gu, "").replace(/\*/g, "").toLowerCase();
const CITA_MENU = [["tapeo", /\btapeo\b/], ["compartim", /\bcompartim(?:os)?\b/], ["romantico", /\bromantic[oa]?\b/]];
const DA_POR_HECHO = /\b(?:apunt(?:o|em|amos|e|ad[oa]s?|at|ada)|anot(?:o|em|amos|e|ad[oa]s?|at|ada)|confirm(?:o|ad[oa]s?|at|ada|ed)|reservad[oa]s?|reservat|noted|booked|added|he puesto|cambiad[oa]|canviat|quitad[oa]|tret)\b/;
/**
 * ¿Le está diciendo al cliente que el menú está apuntado (o quitado) sin haberlo guardado?
 * En la prueba real lo hacía 4 de cada 8 veces: «Perfecto, apuntado el Tapeo», y en la reserva no había nada.
 * `guardado`: en este turno se ha guardado una reserva con menú. `tiene`: los menús que sus reservas ya llevan.
 */
export function diceMenuSinGuardar(texto, { guardado = false, tiene = [] } = {}) {
  if (guardado) return false;
  for (const f of plano(texto).split(/(?<=[.!?\n])\s*/)) {
    if (/\?\s*$/.test(f) || !DA_POR_HECHO.test(f)) continue;
    if (CITA_MENU.some(([id, re]) => re.test(f) && !tiene.includes(id))) return true;
    if (tiene.length && /\b(?:sin|sense|without)\b[^.]{0,20}\bmenu\b/.test(f)) return true;
  }
  return false;
}
export const CONTROL_MENU = "[CONTROL INTERNO: Has dicho que el menú está apuntado, cambiado o quitado, pero NO se ha guardado nada. Si el cliente lo ha elegido, llama AHORA a modificar_reserva con el día de su reserva y nuevo_menu (o a registrar_reserva si es nueva) y contesta después. Si no lo ha elegido, no digas que está apuntado.]";

// Preguntar no es elegir (28 dic 2026): a «¿cuánto saldría el de 28 para los 6?» Sara lo apuntaba y no contestaba. Se frena aquí, antes de guardar.
const PREGUNTA_MENU = /\b(?:cuanto|cuanta|quant|quanta|how much|que (?:lleva|incluye|trae|entra|porta|inclou)|diferencia|difference|entra|incluye|incluida?|inclou|cual|quin|which|obligatorio|obligatori)\b/;
const ELIGE_MENU = /\b(?:pon(?:me|nos|lo|dnos)|apunt\w+|quer(?:emos|ria|riamos)|quiero|coge(?:mos|remos)|elegimos|(?:nos|me|ens|em) qued\w+|prefer\w+|venga|adelante|volem|vull|agafem|agafarem|reservar?|we(?:.ll| want| would)|let.?s)\b/;
/** '' si puede guardarse; si no, lo que se le dice a Sara para que conteste sin apuntar nada. */
export function frenoMenu(mensaje) {
  const t = plano(mensaje);
  if ((t.match(/\b\d+\s*(?:menus?\s*)?(?:de(?:l)?\s*)?(?:tapeo|compartim(?:os)?)\b/g) || []).length > 1 || /\bmitad\b[^.?]*\bmitad\b|\bmeitat\b[^.?]*\bmeitat\b/.test(t))
    return "NO se ha guardado ningún menú: el cliente pide mezclar menús en la misma mesa y eso lo decide el local. Dile que lo consultas con el equipo y que se lo confirman; no digas ni que sí ni que no. No menciones esta nota.";
  if (PREGUNTA_MENU.test(t) && !ELIGE_MENU.test(t))
    return "NO se ha guardado ningún menú: el cliente solo PREGUNTA, no ha elegido. Contesta a su pregunta con los datos de la carta (si pide el total: precio por persona × personas) y no digas que está apuntado. Ve directo a la respuesta: no menciones esta nota.";
  return "";
}
