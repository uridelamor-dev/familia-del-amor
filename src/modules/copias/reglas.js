// Cuándo toca copia, cuáles se quedan y cuándo hay que avisar. Sin base ni red.
export const DIARIAS = 30, MENSUALES = 12, DESDE_HORA = 4, HASTA_HORA = 8, INTENTOS = 3;
const MIN = 60000;

/** ¿Toca ahora? `reloj` = { fecha, hora } de Madrid. De madrugada, una al día, y tres intentos separados media hora. */
export function tocaCopia(copias, reloj, ahora = Date.now()) {
  if (reloj.hora < DESDE_HORA || reloj.hora >= HASTA_HORA) return false;
  const hoy = copias.filter((c) => c.dia === reloj.fecha);
  if (hoy.some((c) => c.estado === "bien")) return false;
  if (copias.some((c) => c.estado === "haciendo" && ahora - Date.parse(c.empezada) < 60 * MIN)) return false;
  return hoy.length < INTENTOS && hoy.every((c) => ahora - Date.parse(c.empezada) >= 30 * MIN);
}

/**
 * Las que sobran: se quedan los 30 últimos días con copia y la primera de cada uno de los 12 últimos meses.
 * Con el Drive justo (donde también van las facturas) se quedan 7 días y 3 meses. La más nueva no se borra nunca.
 */
export function copiasQueSobran(copias, { justo = false } = {}) {
  const bien = copias.filter((c) => c.estado === "bien" && c.archivo && !c.borrada).sort((a, b) => b.dia.localeCompare(a.dia) || Date.parse(b.empezada) - Date.parse(a.empezada));
  const [d, m] = justo ? [7, 3] : [DIARIAS, MENSUALES], quedan = new Set(), dias = new Set(), meses = new Map();
  for (const c of bien) { if (!dias.has(c.dia) && dias.size < d) { dias.add(c.dia); quedan.add(c.id); } meses.set(c.dia.slice(0, 7), c.id); }
  for (const id of [...meses.values()].slice(0, m)) quedan.add(id);
  return bien.filter((c) => !quedan.has(c.id));
}

/** Drive justo: no cabrían otras diez copias como esta. */
export const driveJusto = (cuota, bytes) => !!cuota?.limit && Number(cuota.limit) - Number(cuota.usage || 0) < bytes * 10;

/** La línea de la campana, o null. Un fallo suelto que se arregla en el siguiente intento no se cuenta. */
export function avisoCopias(copias, ahora = Date.now()) {
  if (!copias.length) return null;
  const bien = copias.filter((c) => c.estado === "bien").map((c) => Date.parse(c.empezada)), ultima = bien.length ? Math.max(...bien) : null;
  const primera = Math.min(...copias.map((c) => Date.parse(c.empezada)));
  if (ahora - (ultima ?? primera) < (ultima ? 30 : 5) * 60 * MIN) return null;
  const dias = ultima ? Math.max(1, Math.floor((ahora - ultima) / 86400000)) : 0;
  return { id: "copias:sin-hacer", sev: "crit", titulo: ultima ? `La copia de seguridad lleva ${dias === 1 ? "un día" : dias + " días"} sin hacerse` : "La copia de seguridad no se ha podido hacer", detalle: "Díselo a quien lleva el panel.", desde: new Date(ultima ?? primera).toISOString() };
}
export const nombreCopia = (dia, hora) => `Panel ${dia} ${String(hora).padStart(5, "0").replace(":", "-")}.copia`;
