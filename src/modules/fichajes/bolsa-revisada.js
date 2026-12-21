// Bolsa revisada (dic 2026, decisión de Uriel).
//
// El trabajador NO ve su bolsa en cuanto el encargado valida: la ve cuando Nerea (RR. HH. o
// Dirección) la ha revisado. Se revisa por semanas: «revisada hasta el domingo X» deja ver todo
// lo de esa fecha y anterior. Si una semana no se revisa no pasa nada: Mi app se queda en la
// última fecha revisada hasta que se revise la siguiente, y entonces se ponen al día las dos.
//
// Es solo lo que se ENSEÑA. El libro (`fic_bolsa_movimientos`) no cambia ni se borra nada, y el
// panel sigue viendo el saldo al día. El registro de jornada (entradas y salidas) sigue visible
// para el trabajador: eso lo pide la ley y no espera a ninguna revisión.

const iso = (d) => d.toISOString().slice(0, 10);
const dia = (s) => new Date(String(s).slice(0, 10) + "T12:00:00Z");

/** El último domingo YA ACABADO antes de `hoy` (si hoy es domingo, el de la semana pasada). */
export function ultimoDomingoAcabado(hoy) {
  const d = dia(hoy);
  const atras = d.getUTCDay() === 0 ? 7 : d.getUTCDay();
  d.setUTCDate(d.getUTCDate() - atras);
  return iso(d);
}

/** Los últimos `n` domingos acabados, del más reciente al más antiguo. */
export function domingosRecientes(hoy, n = 8) {
  const out = [];
  const d = dia(ultimoDomingoAcabado(hoy));
  for (let i = 0; i < n; i++) { out.push(iso(d)); d.setUTCDate(d.getUTCDate() - 7); }
  return out;
}

/** ¿Se puede dar por revisado hasta esa fecha? Tiene que ser un domingo y ya pasado. */
export function validarHastaRevision(hasta, hoy) {
  const h = String(hasta || "");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(h) || iso(dia(h)) !== h) return { ok: false, error: "Elige una semana." };
  if (dia(h).getUTCDay() !== 0) return { ok: false, error: "Se revisa por semanas: la fecha tiene que ser un domingo." };
  if (h >= String(hoy)) return { ok: false, error: "Esa semana todavía no ha terminado." };
  return { ok: true, hasta: h };
}

/** La revisión vigente: la última que se apuntó (una corrección hacia atrás también cuenta). */
export function revisionVigente(filas) {
  const v = [...(filas || [])].sort((a, b) => Number(b.id) - Number(a.id))[0];
  return v ? { hasta: String(v.hasta), por: v.revisado_por || null, en: v.revisado_en || null } : null;
}

/** Los movimientos que puede ver el trabajador: los de la fecha revisada o antes. Sin revisión, ninguno. */
export function movimientosVisibles(movs, hasta) {
  if (!hasta) return [];
  return (movs || []).filter((m) => String(m.dia).slice(0, 10) <= hasta);
}
