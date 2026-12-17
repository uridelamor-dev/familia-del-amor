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

const fCorta = (f) => new Date(f + "T12:00:00Z").toLocaleDateString("es-ES", { day: "numeric", month: "short", timeZone: "UTC" }).replace(".", "");
const nombreMes = (mes) => new Date(mes + "-15T12:00:00Z").toLocaleDateString("es-ES", { month: "long", year: "numeric", timeZone: "UTC" });
const textoHueco = (h) => {
  const mesD = h.desde.slice(0, 7), mesH = h.hasta.slice(0, 7);
  if (h.desde.endsWith("-01") && h.hasta === finDeMes(mesH)) return mesD === mesH ? nombreMes(mesD) : `${nombreMes(mesD)} a ${nombreMes(mesH)}`;
  return `del ${fCorta(h.desde)} al ${fCorta(h.hasta)}`;
};

/** El WhatsApp para Silvia, o null si no falta nada. `repeticion` = es el recordatorio del día 5. */
export function mensajeExtractos({ faltan, sinAlta, mes, base, repeticion = false }) {
  if (!faltan.length && !sinAlta.length) return null;
  const lineas = faltan.map(({ cuenta, huecos }) =>
    `• *${cuenta.empresa}* · ${cuenta.banco} ${cuenta.ultimos4 ? "··" + cuenta.ultimos4 : ""}: ${huecos.map(textoHueco).join(", ")}\n  ${base}&cuenta=${cuenta.id}`);
  const nuevas = sinAlta.map((e) => `• *${e.titular}* · ${e.banco}: esta cuenta aún no está en el panel; avisa a Uriel para darla de alta y poder subir su extracto.`);
  const cab = repeticion
    ? `Hola, Silvia 👋\n\nTodavía faltan estos extractos:`
    : `Hola, Silvia 👋\n\nPara cerrar *${nombreMes(mes)}* necesito estos extractos (Excel o CSV, el mes completo):`;
  return `${cab}\n\n${[...lineas, ...nuevas].join("\n\n")}\n\nSúbelos en *Contabilidad → Bancos* (cada enlace abre su cuenta). Si ya los has subido, ignora este mensaje.`;
}
