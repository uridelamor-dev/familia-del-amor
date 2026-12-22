// Foto al fichar la llegada y la salida (dic 2026, como Skello). Viene APAGADA por local.
//
// Sirve para una sola cosa: que una PERSONA pueda mirar si quien fichó es quien dice ser. No hay
// comparación automática de caras ni la puede haber (sería dato biométrico). Por eso:
//  · se guarda aparte del registro de jornada: borrar una foto nunca toca un fichaje;
//  · se borra sola a los 30 días;
//  · solo la ven Dirección y RR. HH., y queda apuntado quién la ha mirado;
//  · si falla la cámara o la subida, el fichaje vale igual;
//  · «¡No soy yo!» borra la foto: es de alguien que se equivocó de PIN.
export const DIAS_FOTO = 30;
export const VEN_FOTOS = ["direccion", "rrhh"];
const MAX_BYTES = 70 * 1024;

export async function ensureSchemaFotos(x) {
  await x.run(`ALTER TABLE hor_config ADD COLUMN IF NOT EXISTS foto_fichaje BOOLEAN NOT NULL DEFAULT FALSE`);
  await x.run(`CREATE TABLE IF NOT EXISTS fic_fotos (
    evento_id INTEGER PRIMARY KEY,
    local TEXT NOT NULL,
    worker_id INTEGER NOT NULL,
    foto BYTEA NOT NULL,
    epoch_ms BIGINT NOT NULL
  )`);
  await x.run(`CREATE INDEX IF NOT EXISTS idx_fic_fotos_epoch ON fic_fotos (epoch_ms)`);
}

/** El JPEG en base64 que manda la tablet, o null si no es un JPEG de tamaño razonable. */
export function fotoValida(b64) {
  if (typeof b64 !== "string" || b64.length > MAX_BYTES * 4 / 3 + 4 || !/^[A-Za-z0-9+/]+={0,2}$/.test(b64)) return null;
  const b = Buffer.from(b64, "base64");
  return b.length > 500 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff && b.at(-2) === 0xff && b.at(-1) === 0xd9 ? b64 : null;
}
export const limiteFotos = (ahora) => ahora - DIAS_FOTO * 86400000;

/** Qué fotos hay de cada tramo, en el orden de la línea: [{inicio, fin}] con el id del fichaje o null. */
export function fotosDeTramos(tramos, conFoto) {
  const id = (v) => (v != null && conFoto.has(Number(v)) ? Number(v) : null);
  const r = (tramos || []).map((t) => ({ inicio: id(t.idInicio), fin: id(t.idFin) }));
  return r.some((t) => t.inicio || t.fin) ? r : null;
}

export function crearFotos({ dbGet, dbAll, dbRun, auditar, ahora = Date.now }) {
  const activa = async (local) => !!(await dbGet(`SELECT foto_fichaje FROM hor_config WHERE local = ?`, [local]))?.foto_fichaje;
  return {
    activa,
    /** Devuelve {http, error?}. 404 = el fichaje aún no ha llegado (la tablet lo reintenta). */
    async guardar(disp, { clienteId, foto }) {
      if (!await activa(disp.local)) return { http: 410, error: "La foto al fichar está apagada" };
      const buena = fotoValida(foto);
      if (!buena) return { http: 400, error: "Foto no válida" };
      const ev = await dbGet(`SELECT id, tipo, worker_id, local, epoch_ms, dispositivo_id, anulado_por FROM fic_eventos WHERE idempotencia_key = ?`, [String(clienteId || "").slice(0, 64)]);
      if (!ev) return { http: 404, error: "Ese fichaje todavía no ha llegado" };
      if (Number(ev.dispositivo_id) !== Number(disp.id) || ev.anulado_por || !["entrada", "salida"].includes(ev.tipo) || Number(ev.epoch_ms) < ahora() - 3 * 86400000)
        return { http: 410, error: "Ese fichaje no admite foto" };
      await dbRun(`INSERT INTO fic_fotos (evento_id, local, worker_id, foto, epoch_ms) VALUES (?, ?, ?, decode(?, 'base64'), ?)
        ON CONFLICT (evento_id) DO NOTHING RETURNING evento_id`, [ev.id, ev.local, ev.worker_id, buena, ev.epoch_ms]);
      return { http: 200 };
    },
    async conFoto(ids) {
      if (!ids.length) return new Set();
      return new Set((await dbAll(`SELECT evento_id FROM fic_fotos WHERE evento_id = ANY(?) AND epoch_ms >= ?`, [ids, limiteFotos(ahora())])).map((f) => Number(f.evento_id)));
    },
    /** La foto, solo si no ha caducado y quien pregunta puede ver ese local. */
    async leer(id, { puede, autor }) {
      const f = await dbGet(`SELECT evento_id, local, worker_id, encode(foto, 'base64') AS foto FROM fic_fotos WHERE evento_id = ? AND epoch_ms >= ?`, [id, limiteFotos(ahora())]);
      if (!f || !puede(f.local)) return null;
      await auditar("evento", f.evento_id, "ver_foto", autor, { local: f.local, workerId: f.worker_id });
      return Buffer.from(f.foto.replace(/\s/g, ""), "base64");
    },
    olvidar: (ids) => (ids.length ? dbRun(`DELETE FROM fic_fotos WHERE evento_id = ANY(?)`, [ids]) : null),
    limpiar: () => dbRun(`DELETE FROM fic_fotos WHERE epoch_ms < ?`, [limiteFotos(ahora())]),
    async estado(local) {
      const n = await dbGet(`SELECT count(*)::int AS n FROM fic_fotos WHERE local = ? AND epoch_ms >= ?`, [local, limiteFotos(ahora())]);
      const t = await dbGet(`SELECT empresa, cif FROM facturas_locales WHERE local = ? LIMIT 1`, [local]).catch(() => null);
      return { activa: await activa(local), guardadas: n?.n || 0, dias: DIAS_FOTO, titular: t?.empresa || null, nif: t?.cif || null };
    },
    async cambiar(local, encendida, autor) {
      await dbRun(`INSERT INTO hor_config (local, foto_fichaje) VALUES (?, ?) ON CONFLICT (local) DO UPDATE SET foto_fichaje = excluded.foto_fichaje`, [local, encendida]);
      await auditar("config", null, encendida ? "foto_fichaje_encendida" : "foto_fichaje_apagada", autor, { local });
    },
  };
}
