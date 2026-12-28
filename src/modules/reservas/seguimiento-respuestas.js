// Quién nos está contestando a «¿qué tal la visita?», mirado en la base (Uriel, dic 2026).
//
// Se guardaba en memoria y por teléfono. WhatsApp entrega casi todo con un identificador privado (@lid),
// así que no coincidía nunca: 274 preguntas y cero respuestas guardadas. Aquí manda el TELÉFONO, resuelto
// por quien llama, y la fila de `followup_scheduled`, que sobrevive a publicar y a reiniciar.
import { clasificarRespuesta, DUDOSO } from "./seguimiento.js";

export const PLAZO_HORAS = 72;
const t9 = (x) => String(x || "").replace(/\D/g, "").slice(-9);
const llano = (s) => String(s || "").normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().replace(/[^a-z0-9ñ ]/g, " ").replace(/\s+/g, " ").trim();
export const esPreguntaVisita = (t) => /(?:como te fue|com et va anar|how was your visit)/i.test(llano(t));
/** «Hola» no es una opinión: se saluda y se sigue esperando. */
export const soloSaluda = (t) => /^(?:hola|buenas|buenos dias|buenas tardes|buenas noches|bon dia|bona tarda|bona nit|hello|hi|hey)?(?: (?:hola|sara|buenas|que tal))*$/.test(llano(t));

/** Pone en cada reserva lo que contestó esa persona de ESA visita (`visita`), o null. */
export function unirVisitas(reservas, visitas) {
  const k = (tel, local, dia) => `${t9(tel)}|${local}|${dia}`, m = new Map(visitas.map((v) => [k(v.jid, v.local, v.dia), v]));
  for (const r of reservas) { const v = t9(r.telefono).length === 9 ? m.get(k(r.telefono, r.local, r.dia)) : null; r.visita = v ? { respuesta: v.respuesta, veredicto: v.veredicto, jid: v.jid } : null; }
  return reservas;
}

export function crearSeguimientoRespuestas({ dbAll, dbGet, dbRun, esAutomatica = () => false }) {
  /** La pregunta que esta persona tiene sin contestar, o null. Ante la duda, null: contesta Sara normal. */
  async function pendiente({ jid, telefono, citado = null }) {
    const tel = t9(telefono);
    if (tel.length < 9) return null;
    const f = await dbGet(`SELECT id, nombre, local, dia, enviado_en FROM followup_scheduled
      WHERE sent = 1 AND respuesta IS NULL AND resultado IS NULL AND enviado_en IS NOT NULL
        AND RIGHT(REGEXP_REPLACE(jid, '[^0-9]', '', 'g'), 9) = ?
        AND (enviado_en::timestamp AT TIME ZONE 'Europe/Madrid') > NOW() - INTERVAL '${PLAZO_HORAS} hours'
      ORDER BY id DESC LIMIT 1`, [tel]);
    if (!f) return null;
    if (citado) return esPreguntaVisita(citado) ? f : null;      // ha señalado a qué contesta
    // Después de preguntarle le ha llegado una campaña: «¡Gracias, igualmente!» es para esa.
    const campana = await dbGet(`SELECT 1 AS x FROM campana_envios WHERE RIGHT(REGEXP_REPLACE(telefono, '[^0-9]', '', 'g'), 9) = ? AND estado = 'enviado'
      AND enviado_en::timestamptz > (?::timestamp AT TIME ZONE 'Europe/Madrid') LIMIT 1`, [tel, f.enviado_en]);
    if (campana) return null;
    // Ya se ha hablado de más cosas desde entonces: lo de ahora será de esas.
    const n = await dbGet(`SELECT COUNT(*)::int AS n FROM whatsapp_messages WHERE jid = ? AND tipo = 'intercambio' AND mensaje <> ''
      AND creado_en::timestamptz > (?::timestamp AT TIME ZONE 'Europe/Madrid')`, [jid, f.enviado_en]);
    return Number(n?.n) > 2 ? null : f;
  }

  /**
   * Las respuestas de antes del arreglo, que siguen en las conversaciones. SOLO rellena lo que está vacío y
   * NO escribe a nadie: ni gracias, ni reseña. Lo que no se entiende con las palabras queda «dudoso».
   */
  async function recuperar({ telefonoDe, desde = "2026-09-01" }) {
    const filas = await dbAll(`SELECT id, jid, enviado_en, (enviado_en::timestamp AT TIME ZONE 'Europe/Madrid') AS cuando FROM followup_scheduled
      WHERE sent = 1 AND respuesta IS NULL AND resultado IS NULL AND enviado_en IS NOT NULL AND dia >= ?`, [desde]);
    if (!filas.length) return { miradas: 0, recuperadas: 0 };
    const jids = await dbAll(`SELECT DISTINCT jid FROM whatsapp_messages WHERE tipo = 'intercambio' AND mensaje <> '' AND creado_en >= ?`, [desde]);
    const por = new Map();
    for (const { jid } of jids) { const t = t9(await telefonoDe(jid)); if (t.length === 9) por.set(t, [...(por.get(t) || []), jid]); }
    let recuperadas = 0;
    for (const f of filas) {
      const suyos = por.get(t9(f.jid));
      if (!suyos) continue;
      const fin = new Date(new Date(f.cuando).getTime() + PLAZO_HORAS * 3600000);
      const campana = await dbGet(`SELECT MIN(enviado_en::timestamptz) AS t FROM campana_envios WHERE RIGHT(REGEXP_REPLACE(telefono, '[^0-9]', '', 'g'), 9) = ? AND estado = 'enviado' AND enviado_en::timestamptz > ?`, [t9(f.jid), f.cuando]);
      const hasta = campana?.t && new Date(campana.t) < fin ? new Date(campana.t) : fin;
      const m = (await dbAll(`SELECT mensaje, creado_en FROM whatsapp_messages WHERE jid = ANY(?) AND tipo = 'intercambio' AND mensaje <> ''
        AND creado_en::timestamptz > ? AND creado_en::timestamptz < ? ORDER BY creado_en::timestamptz LIMIT 4`, [suyos, f.cuando, hasta])).find((x) => !soloSaluda(x.mensaje) && !esAutomatica(x.mensaje));
      if (!m) continue;
      const v = clasificarRespuesta(m.mensaje);
      // Una pregunta («¿abrís hoy?») no es una opinión, salvo que las palabras digan que fue bien o mal.
      if (v === DUDOSO && (/[?¿]/.test(m.mensaje) || /\b(?:reserv|mesa|cancel|anular)/i.test(m.mensaje))) continue;
      await dbRun(`UPDATE followup_scheduled SET respuesta = ?, respondido_en = ?, veredicto = ?, resultado = 'recuperado' WHERE id = ? AND respuesta IS NULL`,
        [m.mensaje.slice(0, 900), m.creado_en, v, f.id]);
      recuperadas += 1;
    }
    return { miradas: filas.length, recuperadas };
  }
  return { pendiente, recuperar };
}
