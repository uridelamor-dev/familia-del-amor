// CAMBIO DE TURNO ENTRE COMPAÑEROS (28 dic 2026, auditoría, trabajo 15). PURO.
//
// Ana pide cambiar su jueves por el viernes de Marc; Marc acepta; el encargado lo aprueba y entonces —y
// solo entonces— se mueve lo planificado, publicando una versión nueva de esa semana. Lo fichado no se toca.
//
// Se cambian DÍAS ENTEROS, con todos sus turnos: un partido no se parte. Y dentro de la misma semana.
export const VIVOS = ["pendiente", "aceptado"];
const esTurno = (a) => (a.tipo || "turno") === "turno" && a.worker_id != null;
const de = (id) => (a) => esTurno(a) && String(a.worker_id) === String(id);

export const turnosDe = (asigs, id, dia) => asigs.filter((a) => de(id)(a) && a.dia === dia).sort((x, y) => +x.inicio_min - +y.inicio_min);
/** Lo que se guarda de un turno al pedirlo: con esto se sabe si el horario ha cambiado desde entonces. */
export const foto = (ts) => ts.map((t) => ({ inicio_min: +t.inicio_min, fin_min: +t.fin_min, fin_abierto: !!t.fin_abierto, area_id: t.area_id == null ? null : +t.area_id }));
export const mismaFoto = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const minutos = (ts) => ts.reduce((s, t) => s + (+t.fin_min - +t.inicio_min), 0);

/** Los turnos de la semana con el cambio hecho. null si no se puede (nada que dar, o ya trabaja ese día). */
export function intercambiar(asigs, { a, diaA, b, diaB }) {
  if (String(a) === String(b)) return null;
  const doy = turnosDe(asigs, a, diaA), recibo = turnosDe(asigs, b, diaB);
  if (!doy.length || !recibo.length) return null;
  if (diaA === diaB ? mismaFoto(foto(doy), foto(recibo)) : turnosDe(asigs, b, diaA).length || turnosDe(asigs, a, diaB).length) return null;
  const d = new Set(doy), r = new Set(recibo);
  return asigs.map((x) => (d.has(x) ? { ...x, worker_id: Number(b) } : r.has(x) ? { ...x, worker_id: Number(a) } : x));
}

/** Los avisos que el cambio AÑADE a esas dos personas. Lo que ya estaba mal no es culpa del cambio. */
export function avisosNuevos(antes, despues, ids) {
  const suyo = (c) => c.worker_id != null && ids.map(String).includes(String(c.worker_id));
  const k = (c) => `${c.tipo}|${c.worker_id}|${c.dia || ""}`;
  const ya = new Set(antes.filter(suyo).map(k));
  return despues.filter((c) => suyo(c) && !ya.has(k(c)));
}

// Lo que se le dice a quien pide o acepta: solo lo suyo y sin datos del compañero.
const TUYO = {
  descanso_insuficiente: "Descansarías menos de 12 horas entre un turno y otro.",
  sin_libranza: "Te quedarías sin día libre esa semana.",
  exceso_semanal: "Harías más horas que las de tu contrato.",
  jornada_larga: "Te quedaría un día muy largo.",
  area_no_habilitada: "Es un puesto que no sueles hacer.",
};
export const avisosDe = (nuevos, id) => [...new Set(nuevos.filter((c) => String(c.worker_id) === String(id)).map((c) => TUYO[c.tipo]).filter(Boolean))];

const DIAS = ["domingo", "lunes", "martes", "miércoles", "jueves", "viernes", "sábado"];
export const diaTexto = (iso) => { const d = new Date(iso + "T12:00:00Z"); return `${DIAS[d.getUTCDay()]} ${d.getUTCDate()}`; };
/** Los avisos del cuadrante traen fechas ISO: aquí se leen como las diría una persona. */
export const enCristiano = (t) => String(t).replace(/\d{4}-\d{2}-\d{2}/g, diaTexto);

/**
 * Con quién puede cambiar `yo` su `dia`: una fila por compañero y día. No sale quien no pueda de verdad
 * (ausente, ya trabaja, no hace ese puesto) y no se dice por qué: es cosa suya.
 * @param conflictos (asignaciones) => detectarConflictos con todo lo demás ya puesto
 */
export function opciones({ asigs, yo, dia, manana, equipo, conflictos }) {
  const mio = turnosDe(asigs, yo, dia);
  if (dia < manana || !mio.length) return [];
  const antes = conflictos(asigs), out = [];
  for (const w of equipo) {
    if (String(w.id) === String(yo)) continue;
    for (const d of [...new Set(asigs.filter(de(w.id)).map((x) => x.dia))].sort()) {
      if (d < manana) continue;
      const luego = intercambiar(asigs, { a: yo, diaA: dia, b: w.id, diaB: d });
      if (!luego) continue;
      const nuevos = avisosNuevos(antes, conflictos(luego), [yo, w.id]);
      if (nuevos.some((c) => c.severidad === "bloquea" || c.tipo === "area_no_habilitada")) continue;
      const suyo = turnosDe(asigs, w.id, d);
      out.push({ con: Number(w.id), nombre: w.nombre || w.username, dia: d, turnos: foto(suyo), minutos: minutos(suyo) - minutos(mio), avisos: avisosDe(nuevos, yo) });
    }
  }
  return out;
}
