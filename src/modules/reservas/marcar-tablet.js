// Marcar una reserva desde la tablet: ya han venido, no han venido o son otros (Uriel, dic 2026).
//
// NO hay un estado nuevo: es el mismo `estado_sala` del panel, con su historial. Así Reservas, el
// seguimiento de «ayer estuviste aquí» y la tablet dicen siempre lo mismo. En el historial queda
// el antes y el después, también de cuántos iban a ser y cuántos fueron.
//
// La tablet contesta sin sesión, así que solo puede tocar las reservas de HOY de su centro.
export const MARCADA_MIN = 5;          // marcada: se queda este rato a la vista, en verde o rojo
export const MAX_PAX = 99;
const ACCIONES = { vino: "llegada", no_vino: "no_presentada", pax: "llegada", quitar: "prevista" };

/** → { estado, personas } o { error }. `personas` solo viene al cambiar cuántos son. */
export function leerMarca({ accion, personas } = {}) {
  const estado = Object.hasOwn(ACCIONES, String(accion)) ? ACCIONES[accion] : null;
  if (!estado) return { error: "Opción desconocida" };
  if (accion !== "pax") return { estado, personas: null };
  if (!Number.isInteger(personas) || personas < 1 || personas > MAX_PAX) return { error: `Pon entre 1 y ${MAX_PAX} personas` };
  return { estado, personas };
}

/** Todo en una sola sentencia: o se guarda la marca con su historial, o no se guarda nada. */
export async function marcarReserva(dbGet, { id, locales, dia, marca, autor, ahora = Date.now() }) {
  return dbGet(`WITH a AS (SELECT * FROM reservas WHERE id = ? AND local = ANY(?) AND dia = ? FOR UPDATE),
    d AS (UPDATE reservas r SET estado_sala = ?, personas = COALESCE(?::int, r.personas), sala_en = ?::bigint, version_sala = r.version_sala + 1
            FROM a WHERE r.id = a.id RETURNING r.*),
    h AS (INSERT INTO reservas_sala_historial (reserva_id, autor, antes, despues) SELECT a.id, ?, to_jsonb(a), to_jsonb(d) FROM a, d RETURNING id)
    SELECT d.id, d.personas, d.estado_sala FROM d, h`,
  [id, locales, dia, marca.estado, marca.personas, marca.estado === "prevista" ? null : ahora, autor]);
}
