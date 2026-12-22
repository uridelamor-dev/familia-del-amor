// Una tablet donde fichan personas de varios locales (dic 2026: la de la Oficina, también la tienda).
// La tablet es de UN local y puede tener otros apuntados (`locales_extra`). Cada fichaje se guarda en
// el local de LA PERSONA, no en el de la tablet: son empresas distintas, y su jornada, su cuadrante,
// su bolsa y el registro legal tienen que salir en el suyo.
const extras = (disp) => (Array.isArray(disp?.locales_extra) ? disp.locales_extra : []).map(String);

/** Todos los locales (barras incluidas) cuya gente puede fichar en esta tablet. */
export const localesDeTablet = (disp, barras) => [...new Set([disp.local, ...extras(disp)].flatMap((l) => barras(l)))];

/** En qué local cuenta lo que fiche esta persona aquí; null si no puede fichar en esta tablet. */
export function localDelFichaje(worker, disp, mismoCentro) {
  if (!worker?.local) return null;
  if (mismoCentro(worker.local, disp.local)) return disp.local;
  return extras(disp).find((l) => mismoCentro(worker.local, l)) || null;
}

/** Con quién no se puede repetir PIN: la gente de este local y la de cualquiera con quien comparta tablet. */
export function localesQueCompartenPin(local, tablets, barras) {
  const suyos = barras(local), todos = new Set(suyos);
  for (const t of tablets) { const l = localesDeTablet(t, barras); if (l.some((x) => suyos.includes(x))) l.forEach((x) => todos.add(x)); }
  return [...todos];
}
