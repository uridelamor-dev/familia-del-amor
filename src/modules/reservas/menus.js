// El menú que una reserva trae elegido (28 dic 2026, pedido de Uriel). PURO.
//
// Un cliente eligió el Tapeo para 6 y solo quedó en una nota que el local no ve. Ahora la reserva lo lleva (`reservas.menu`), sale
// en el panel y en la tablet, y el grupo del local se entera. Sin menú, todo sigue como siempre.
// Precios y platos son los de la carta (`messaging/cartas/`): hay un test que falla si dejan de coincidir.
const GRUPO = ["La Tapeta - Blanes", "Cooperativa - Blanes", "La Tapeta - Lloret", "La Tapeta - Girona"];
export const MENUS = [
  { id: "tapeo", nombre: "Tapeo", precio: 23, min: 4, locales: GRUPO, platos: "bravas, sumaia, tortilla de patatas, tiras de pollo, provolone, coca de virutas, queso manchego, pan y postre", bebida: "bebida aparte" },
  { id: "compartim", nombre: "Compartim", precio: 28, min: 4, locales: GRUPO, platos: "4 mini hamburguesas, jamón de bellota, surtido de quesos, croquetas, huevos rotos, pulpo a la gallega, pan y postre", bebida: "bebida aparte" },
  { id: "romantico", nombre: "Romántico", precio: 30, min: 2, max: 2, locales: GRUPO, platos: "copa de cava, 2 mini hamburguesas, queso manchego, jamón de bellota, pulpo a la gallega, pan y postre", bebida: "" },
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

/** El aviso al grupo cuando el menú se apunta, se cambia o se quita en una reserva que ya tenía. */
export function avisoMenuGrupo(reserva, antes, fecha) {
  const cual = `${reserva.nombre_reserva} · ${fecha}, ${String(reserva.hora || "").slice(0, 5)} · ${reserva.personas} persona${Number(reserva.personas) === 1 ? "" : "s"}`;
  if (!reserva.menu) return `🍽️ *Menú quitado de una reserva*\n${cual}\nYa no quieren el ${nombreMenu(antes) || "menú"}: pedirán de la carta.`;
  return `🍽️ *Menú ${antes ? "cambiado" : "apuntado"} en una reserva*\n${cual}${lineaMenu(reserva.menu)}`;
}
