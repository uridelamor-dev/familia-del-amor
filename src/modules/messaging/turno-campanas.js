// CADA CUÁNTO SALE UN MENSAJE COMERCIAL.
//
// Tope: 60 al día (decisión de Uriel, 24 dic 2026). Empezó en 150 y el 24 dic 2026, con 95 mensajes en menos de seis horas, WhatsApp
// restringió la cuenta 24 h (sin chats nuevos y sin dispositivos vinculados, o sea, sin Sara). No subirlo
// sin que lo diga Uriel.
//
// Un solo turno para todas las campañas y lo comercial de la cola: antes cada una esperaba sus cinco
// minutos por su cuenta y dos a la vez doblaban el ritmo. El turno se guarda en `config` (WA_TURNO),
// así que sobrevive a un redespliegue y dos procesos no lo pueden coger a la vez.
//
// La espera sale del tiempo que queda hasta las 22:00 y de los mensajes que faltan: si se empieza tarde
// va más deprisa, pero nunca por debajo de MEDIA_MIN; lo que no quepa sale al día siguiente a las 9:00.
// Nunca es fija: se sortea con las proporciones que dio Uriel (6, 3, 9, 2, 3, 19, 4, 5, 9, 1, 12, 13).
// La campaña de noviembre fue diez días a 40 y no pasó nada; a 60 está por ver.
// Cada 22-28 mensajes, una pausa de 15 a 26 minutos.
import { SILENCIO_DESDE } from "./horario-silencio.js";

export const WA_TURNO = "wa_turno";
export const MAX_DIA = 60;                  // si `wa_max_diario` no dice otra cosa
export const MEDIA_MIN = 4, MEDIA_MAX = 13; // minutos de media: 60 mensajes repartidos por las trece horas
const MINUTO = 60000;
const ESPERAS = [6, 3, 9, 2, 3, 19, 4, 5, 9, 1, 12, 13];
const MEDIA_LISTA = ESPERAS.reduce((a, b) => a + b, 0) / ESPERAS.length;
const PAUSA = [15, 26], TANDA = [22, 28], PAUSA_MEDIA = 20.5, TANDA_MEDIA = 25;
const entre = ([a, b], rnd) => a + rnd() * (b - a);

/** Milisegundos hasta que empieza el silencio (22:00 de Madrid). */
export function hastaElSilencio(ahora) {
  const [h, m] = new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/Madrid", hour: "2-digit", minute: "2-digit", hourCycle: "h23" })
    .format(new Date(ahora)).split(":").map(Number);
  return Math.max(0, (SILENCIO_DESDE * 60 - h * 60 - m) * MINUTO);
}

/**
 * El estado del turno después de mandar UNO ahora.
 * `quedan`: los que caben todavía hoy, contando este. → { proximo, van, tope, ult }
 */
export function trasMandar(estado, { ahora, quedan, rnd = Math.random }) {
  const e = estado || {};
  // Si llevaba un buen rato sin salir nada, la pausa ya está hecha.
  const descansado = !(Number(e.proximo) > 0) || ahora - e.proximo > PAUSA[0] * MINUTO;
  const van = (descansado ? 0 : Number(e.van) || 0) + 1;
  const tope = (!descansado && Number(e.tope)) || Math.round(entre(TANDA, rnd));
  if (van >= tope) return { proximo: Math.round(ahora + entre(PAUSA, rnd) * MINUTO), van: 0, tope: Math.round(entre(TANDA, rnd)), ult: [] };
  const faltan = Math.max(1, (Number(quedan) || 1) - 1);
  const pausas = Math.floor((faltan + van) / TANDA_MEDIA);
  const media = (hastaElSilencio(ahora) / MINUTO * 0.94 - pausas * PAUSA_MEDIA) / faltan;
  const ult = Array.isArray(e.ult) && !descansado ? e.ult : [];
  // Ninguna de las tres últimas esperas se repite.
  const libres = ESPERAS.map((_, i) => i).filter((i) => !ult.includes(i));
  const i = libres[Math.min(libres.length - 1, Math.floor(rnd() * libres.length))];
  const min = Math.min(MEDIA_MAX, Math.max(MEDIA_MIN, media)) * ESPERAS[i] / MEDIA_LISTA * entre([0.85, 1.15], rnd);
  return { proximo: Math.round(ahora + Math.max(entre([0.6, 1.2], rnd), min) * MINUTO), van, tope, ult: [i, ...ult].slice(0, 3) };
}

const leer = (t) => { try { return JSON.parse(t) || {}; } catch { return {}; } };

/** WhatsApp cierra la sesión al restringir. Tras un corte así, dos días sin mandar nada comercial. */
export const DESCANSO_CORTE_MS = 48 * 3600000;
/** Primero quien ya ha hablado con nosotros, y de esos, el más reciente: a un desconocido se le molesta el último. */
export const primeroConocidos = (l) => l.map((c, i) => [c, i]).sort(([a, i], [b, j]) =>
  (Number(b.es_contacto_wa) || 0) - (Number(a.es_contacto_wa) || 0)
  || String(b.ultima_actividad || "").localeCompare(String(a.ultima_actividad || "")) || i - j).map(([c]) => c);

// FRENO. Cinco fallos seguidos: algo va mal, una hora parado. Muchas bajas en un día: hasta mañana.
export const FALLOS_SEGUIDOS = 5, MIN_BAJAS = 5, PCT_BAJAS = 0.05;
export const demasiadasBajas = (bajas, enviados) => bajas >= MIN_BAJAS && bajas > enviados * PCT_BAJAS;

/** El freno, para la campana del panel. null si no está frenado. */
export function avisoFreno(valor, ahora = Date.now()) {
  const f = leer(valor).freno;
  if (!f || !(f.hasta > ahora)) return null;
  const hora = new Intl.DateTimeFormat("es-ES", { timeZone: "Europe/Madrid", hour: "2-digit", minute: "2-digit" }).format(new Date(f.hasta));
  return { id: "wa:freno:" + f.en, sev: "crit", view: "campanas", desde: f.en, titulo: "Las campañas de WhatsApp se han parado solas",
    detalle: f.aMano ? `${f.motivo}. No sigue ninguna hasta que alguien pulse «Seguir enviando».` : `${f.motivo}. Siguen solas ${f.hasta - ahora > 2 * 3600000 ? "mañana a las 9:00" : "a las " + hora}.` };
}

/** `pedir()` → { ok: true } y el turno es tuyo, o { ok: false, esperar: ms }. `mirar()` no lo gasta. */
export function crearTurno({ get, cupo, ahora = Date.now, rnd = Math.random }) {
  const fila = () => get(`SELECT value FROM config WHERE key = ?`, [WA_TURNO]);
  const falta = (f) => Math.max(0, (Number(leer(f?.value).proximo) || 0) - ahora());
  async function mirar() { const ms = falta(await fila()); return ms ? { ok: false, esperar: ms } : { ok: true }; }
  async function pedir() {
    const f = await fila(), ms = falta(f);
    if (ms) return { ok: false, esperar: ms };
    const nuevo = JSON.stringify(trasMandar(leer(f?.value), { ahora: ahora(), quedan: (await cupo()).quedan, rnd }));
    // Solo gana uno: si otro ha movido el turno mientras tanto, aquí no se escribe nada.
    const mio = f
      ? await get(`UPDATE config SET value = ?, updated_at = CURRENT_TIMESTAMP WHERE key = ? AND value = ? RETURNING key`, [nuevo, WA_TURNO, f.value])
      : await get(`INSERT INTO config (key, value, updated_at) VALUES (?, ?, CURRENT_TIMESTAMP) ON CONFLICT (key) DO NOTHING RETURNING key`, [WA_TURNO, nuevo]);
    return mio ? { ok: true } : { ok: false, esperar: 5000 };
  }
  /** Nadie coge turno hasta `hasta` (ms). Queda escrito el porqué, para el panel y la campana. */
  async function frenar(motivo, hasta, { aMano = false } = {}) {
    const v = JSON.stringify({ proximo: Math.round(hasta), van: 0, freno: { motivo, en: new Date(ahora()).toISOString(), hasta: Math.round(hasta), ...(aMano && { aMano }) } });
    await get(`INSERT INTO config (key, value, updated_at) VALUES (?, ?, CURRENT_TIMESTAMP)
      ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = EXCLUDED.updated_at RETURNING key`, [WA_TURNO, v]);
  }
  async function estado() {
    const e = leer((await fila())?.value), f = e.freno;
    return { proximo: Number(e.proximo) > ahora() ? e.proximo : null, freno: f && f.hasta > ahora() ? f : null };
  }
  return { mirar, pedir, frenar, estado };
}
