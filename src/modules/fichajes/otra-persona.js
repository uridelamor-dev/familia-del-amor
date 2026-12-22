// «Fichó otra persona» (dic 2026): lo que se ve en las fotos de la revisión y hay que recordar
// cuando la foto ya se ha borrado. Apunta el HECHO (qué fichaje, de quién, quién era si se sabe),
// nunca la foto. No toca `fic_eventos` ni las horas: eso lo decide quien valida.
// Solo Dirección y RR. HH. Quitar una marca no la borra: deja quién la quitó y cuándo.
export const INCIDENCIA = "otra_persona";

export async function ensureSchemaOtraPersona(x) {
  await x.run(`CREATE TABLE IF NOT EXISTS fic_otra_persona (
    id SERIAL PRIMARY KEY,
    evento_id INTEGER NOT NULL,
    worker_id INTEGER NOT NULL,
    local TEXT NOT NULL,
    dia TEXT NOT NULL,
    tipo TEXT NOT NULL,
    minuto_local INTEGER NOT NULL,
    ficho_id INTEGER,
    nota TEXT,
    autor TEXT NOT NULL,
    creado_en TIMESTAMPTZ NOT NULL DEFAULT now(),
    quitado_por TEXT,
    quitado_en TIMESTAMPTZ
  )`);
  await x.run(`CREATE UNIQUE INDEX IF NOT EXISTS idx_fic_otra_viva ON fic_otra_persona (evento_id) WHERE quitado_en IS NULL`);
  await x.run(`CREATE INDEX IF NOT EXISTS idx_fic_otra_dia ON fic_otra_persona (worker_id, dia)`);
}

/** Una línea por persona: cuántos DÍAS ficharon por ella y cuántos fichó ella por otros. */
export function resumenPorPersona(marcas = []) {
  const p = new Map();
  const de = (id, nombre) => p.get(id) || p.set(id, { worker_id: id, nombre: nombre || "—", dias: new Set(), porOtros: new Set(), marcas: [] }).get(id);
  for (const m of marcas) {
    const a = de(Number(m.worker_id), m.nombre); a.dias.add(m.dia); a.marcas.push(m);
    if (m.ficho_id) de(Number(m.ficho_id), m.ficho).porOtros.add(`${m.worker_id}|${m.dia}`);
  }
  return [...p.values()].map((x) => ({ ...x, dias: x.dias.size, porOtros: x.porOtros.size }))
    .sort((a, b) => b.dias - a.dias || b.porOtros - a.porOtros || a.nombre.localeCompare(b.nombre, "es"));
}

const CAMPOS = `m.id, m.evento_id, m.worker_id, m.local, m.dia, m.tipo, m.minuto_local, m.ficho_id, m.nota, m.autor, u.nombre, o.nombre AS ficho
  FROM fic_otra_persona m LEFT JOIN users u ON u.id = m.worker_id LEFT JOIN users o ON o.id = m.ficho_id
  WHERE m.quitado_en IS NULL`;

export function crearOtraPersona({ dbGet, dbAll, dbRun, auditar }) {
  return {
    /** Las marcas vivas de unas personas en unas fechas. */
    entre: (ids, desde, hasta) => (ids.length
      ? dbAll(`SELECT ${CAMPOS} AND m.worker_id = ANY(?) AND m.dia BETWEEN ? AND ? ORDER BY m.dia, m.id`, [ids, desde, hasta]) : []),
    delAnio: (locales, anio) => dbAll(`SELECT ${CAMPOS} AND m.local = ANY(?) AND m.dia BETWEEN ? AND ? ORDER BY m.dia DESC, m.id DESC`,
      [locales, `${anio}-01-01`, `${anio}-12-31`]),
    /** Los días de este año en que fichó otro por esta persona, esté en el local que esté. */
    async diasDe(workerId, anio) {
      return Number((await dbGet(`SELECT count(DISTINCT dia)::int AS n FROM fic_otra_persona WHERE quitado_en IS NULL AND worker_id = ? AND dia BETWEEN ? AND ?`,
        [workerId, `${anio}-01-01`, `${anio}-12-31`]))?.n || 0);
    },
    async marcar({ eventoId, fichoId = null, nota = "", autor, puede, valeFicho }) {
      const ev = await dbGet(`SELECT id, worker_id, local, dia_negocio, tipo, minuto_local, anulado_por FROM fic_eventos WHERE id = ?`, [eventoId]);
      if (!ev || !puede(ev.local)) return { http: 404, error: "Fichaje no encontrado" };
      if (ev.anulado_por || !["entrada", "salida"].includes(ev.tipo)) return { http: 409, error: "Ese fichaje ya no cuenta. Recarga la revisión." };
      if (fichoId && (Number(fichoId) === Number(ev.worker_id) || !await valeFicho(Number(fichoId), ev.local))) return { http: 400, error: "Elige a otra persona del equipo" };
      const r = await dbRun(`INSERT INTO fic_otra_persona (evento_id, worker_id, local, dia, tipo, minuto_local, ficho_id, nota, autor)
        VALUES (?,?,?,?,?,?,?,?,?) ON CONFLICT (evento_id) WHERE quitado_en IS NULL DO NOTHING RETURNING id`,
      [ev.id, ev.worker_id, ev.local, ev.dia_negocio, ev.tipo, ev.minuto_local, fichoId || null, String(nota || "").trim().slice(0, 300) || null, autor]);
      if (!r?.id) return { http: 409, error: "Ese fichaje ya estaba marcado" };
      await auditar("evento", ev.id, "otra_persona", autor, { local: ev.local, workerId: ev.worker_id, detalle: { ficho_id: fichoId || null } });
      return { http: 200, dias: await this.diasDe(ev.worker_id, ev.dia_negocio.slice(0, 4)), anio: ev.dia_negocio.slice(0, 4) };
    },
    async quitar(id, { autor, puede }) {
      const m = await dbGet(`SELECT id, evento_id, worker_id, local FROM fic_otra_persona WHERE id = ? AND quitado_en IS NULL`, [id]);
      if (!m || !puede(m.local)) return { http: 404, error: "Esa marca ya no está" };
      await dbRun(`UPDATE fic_otra_persona SET quitado_por = ?, quitado_en = now() WHERE id = ? AND quitado_en IS NULL`, [autor, id]);
      await auditar("evento", m.evento_id, "otra_persona_quitar", autor, { local: m.local, workerId: m.worker_id });
      return { http: 200 };
    },
  };
}
