/**
 * Quitar días a una ausencia ya puesta (vacaciones, permiso…), sin tocar el resto.
 *
 * Regla de Uriel (dic 2026): el encargado PUEDE cambiar o quitar unas vacaciones aunque estén
 * aprobadas, siempre que esos días no hayan pasado. Lo ya disfrutado es historia (nómina,
 * saldo de vacaciones) y solo lo corrige Dirección / RR.HH.
 *
 * Puro: ni base de datos ni reloj. `hoy` llega como 'AAAA-MM-DD' (hora de Madrid).
 */

const DIA = 86400000;
export const masDias = (iso, n) => new Date(Date.parse(iso + "T00:00:00Z") + n * DIA).toISOString().slice(0, 10);

/**
 * ¿Puede esta persona quitar los días [desde, hasta] de la ausencia `a`?
 * @returns {{ ok: true } | { ok: false, error: string }}
 */
export function puedeQuitar({ a, desde, hasta, hoy, esDireccion }) {
  if (!a || a.estado === "cancelada") return { ok: false, error: "Esta ausencia ya no está puesta." };
  if (esDireccion) return { ok: true };
  const ini = desde < a.desde ? a.desde : desde;
  if (ini < hoy) {
    return { ok: false, error: `No se pueden quitar días que ya han pasado (desde el ${fmt(ini)}). Eso lo corrige Dirección. No se ha cambiado nada.` };
  }
  return { ok: true };
}

/** Lo que queda de `a` al quitarle [desde, hasta]: cero, uno o dos tramos. */
export function restos(a, desde, hasta) {
  const out = [];
  if (a.desde < desde) out.push({ desde: a.desde, hasta: minIso(a.hasta, masDias(desde, -1)) });
  if (a.hasta > hasta) out.push({ desde: maxIso(a.desde, masDias(hasta, 1)), hasta: a.hasta });
  return out.filter((t) => t.hasta >= t.desde);
}

const minIso = (x, y) => (x < y ? x : y);
const maxIso = (x, y) => (x > y ? x : y);
const fmt = (iso) => iso.split("-").reverse().join("/");
