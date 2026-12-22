// Qué extractos hay que pedirle a Silvia. Módulo puro: recibe las cuentas, los periodos ya
// subidos y la fecha, y devuelve qué falta y el texto del WhatsApp. No toca la base.
import { coberturaExtractos, INICIO_HISTORIAL } from "./cobertura.js";

// Las cuentas que tiene que haber. Si una no está dada de alta en el panel, también se pide:
// sin cuenta no se puede subir su extracto y el hueco no se vería nunca.
export const CUENTAS_ESPERADAS = [
  { titular: "Uriel Del Amor Ayllón", banco: "Sabadell", corto: "Uriel" },
  { titular: "Uriel Del Amor Ayllón", banco: "CaixaBank", corto: "Uriel" },
  { titular: "Del Amor Uriel SLU", banco: "Sabadell", corto: "Del Amor SLU" },
  { titular: "Del Amor Uriel SLU", banco: "CaixaBank", corto: "Del Amor SLU" },
  { titular: "Mateu Del Amor Salinas", banco: "BBVA", corto: "Mateu" },
  { titular: "Mateu Del Amor Salinas", banco: "Santander", corto: "Mateu" },
  { titular: "Mateu Del Amor Salinas", banco: "Sabadell", corto: "Mateu" },
  { titular: "Pilar Ayllón Torres", banco: "Sabadell", corto: "Pili" },
  { titular: "Pilar Ayllón Torres", banco: "BBVA", corto: "Pili" },
  { titular: "Pilar Ayllón Torres", banco: "Santander", corto: "Pili" },
];

const sinTildes = (s) => String(s || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().trim();
const mismoBanco = (a, b) => { const x = sinTildes(a).slice(0, 5), y = sinTildes(b).slice(0, 5); return !!x && x === y; };

/** Las esperadas que aún no existen en el panel (mismo titular y mismo banco). */
export function cuentasSinAlta(cuentas, esperadas = CUENTAS_ESPERADAS) {
  return esperadas.filter((e) => !cuentas.some((c) => sinTildes(c.empresa) === sinTildes(e.titular) && mismoBanco(c.banco, e.banco)));
}

const finDeMes = (mes) => { const d = new Date(mes + "-01T12:00:00Z"); d.setUTCMonth(d.getUTCMonth() + 1, 0); return d.toISOString().slice(0, 10); };
export const mesAnterior = (fecha) => { const d = new Date(fecha.slice(0, 7) + "-01T12:00:00Z"); d.setUTCMonth(d.getUTCMonth() - 1); return d.toISOString().slice(0, 7); };

/**
 * Lo que falta HASTA el último día del mes anterior a `hoy`, por cuenta. El mes en curso no se
 * pide: todavía no ha terminado. Los huecos de antes del inicio del historial tampoco.
 */
export function extractosQueFaltan({ cuentas, periodos, hoy, inicio = INICIO_HISTORIAL }) {
  const hasta = finDeMes(mesAnterior(hoy));
  if (hasta < inicio) return [];
  return cuentas.map((c) => {
    const ps = periodos.filter((p) => String(p.cuenta_id) === String(c.id) && p.desde && p.hasta);
    const huecos = coberturaExtractos(ps, inicio, hasta, { desdeHistorial: inicio }).filter((t) => !t.cubierto);
    return { cuenta: c, huecos };
  }).filter((x) => x.huecos.length);
}

const nombreMes = (mes) => new Date(mes + "-15T12:00:00Z").toLocaleDateString("es-ES", { month: "long", year: "numeric", timeZone: "UTC" });
const soloMes = (mes) => nombreMes(mes).replace(/ de \d{4}$/, "");
/** Los meses que hay que descargar: el banco da meses enteros, así que un hueco de un día es su mes. */
export function mesesDe(huecos) {
  const r = new Set();
  for (const h of huecos) for (let m = h.desde.slice(0, 7); m <= h.hasta.slice(0, 7); m = mesSiguiente(m)) r.add(m);
  return [...r].sort();
}
const mesSiguiente = (mes) => { const d = new Date(mes + "-15T12:00:00Z"); d.setUTCMonth(d.getUTCMonth() + 1); return d.toISOString().slice(0, 7); };
const lista = (xs) => xs.length > 1 ? xs.slice(0, -1).join(", ") + " y " + xs.at(-1) : xs[0];
const agrupar = (filas, clave) => { const g = new Map(); for (const f of filas) g.set(clave(f), [...(g.get(clave(f)) || []), f]); return [...g]; };

/**
 * El WhatsApp para Silvia, o null si no falta nada. `repeticion` = el segundo aviso del mes.
 * Una línea por cuenta y UN solo enlace: allí suelta todos los archivos de una vez.
 */
export function mensajeExtractos({ faltan, sinAlta, mes, base, repeticion = false }) {
  if (!faltan.length && !sinAlta.length) return null;
  const cuales = (hs) => { const ms = mesesDe(hs); return ms.length === 1 && ms[0] === mes ? "" : ": " + lista(ms.map(soloMes)); };
  const bloques = agrupar(faltan, (f) => f.cuenta.empresa).map(([t, fs]) => `*${t}*\n` + fs.map(({ cuenta, huecos }) =>
    `• ${cuenta.banco} ${cuenta.ultimos4 || ""}`.trimEnd() + cuales(huecos)).join("\n"));
  const nuevas = sinAlta.length ? `Y de estas cuentas todavía no tenemos ninguno. Al subir el primero, el panel te ayuda a añadirla:\n${sinAlta.map((e) => `• ${e.banco} de ${e.corto}`).join("\n")}` : "";
  const cab = faltan.length ? (repeticion ? `Todavía nos faltan estos extractos para cerrar *${nombreMes(mes)}*:` : `Nos faltan estos extractos para cerrar *${nombreMes(mes)}*:`) : "";
  return ["Hola, Silvia 👋", cab, ...bloques, nuevas,
    "Descárgalos en Excel, con el mes entero, y súbelos todos juntos aquí. El panel reconoce de qué cuenta es cada uno:\n" + base].filter(Boolean).join("\n\n");
}

/** Primer día laborable (ni fin de semana ni festivo) desde `fecha`. */
export function laborableDesde(fecha, festivos = []) {
  const d = new Date(fecha + "T12:00:00Z"), fest = new Set(festivos);
  while ([0, 6].includes(d.getUTCDay()) || fest.has(d.toISOString().slice(0, 10))) d.setUTCDate(d.getUTCDate() + 1);
  return d.toISOString().slice(0, 10);
}
/** Los dos avisos del mes: el primer laborable y, si sigue faltando algo, cuatro días después. */
export function diasDeAviso(mes, festivos = []) {
  const primero = laborableDesde(mes + "-01", festivos), d = new Date(primero + "T12:00:00Z");
  d.setUTCDate(d.getUTCDate() + 4);
  return [primero, laborableDesde(d.toISOString().slice(0, 10), festivos)];
}
