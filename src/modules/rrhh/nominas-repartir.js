// Cada trabajador, sus nóminas (dic 2026). Aquí solo se apunta QUÉ recibo es de QUIÉN: el PDF sigue
// cifrado en el archivo de Nóminas y se descifra al abrirlo su dueño.
// Reglas: solo por DNI EXACTO (nunca por nombre), solo recibos ya aceptados por Dirección, y si el DNI
// de la ficha cambia después, deja de verse. Repartir es un botón, nunca automático.
import { normalizarDni, dniValido } from "./nominas-enlace.js";
export const REPARTO_SCHEMA = `CREATE TABLE IF NOT EXISTS nominas_repartidas(
 id SERIAL PRIMARY KEY, worker_id INTEGER NOT NULL, dni TEXT NOT NULL, archivo BIGINT NOT NULL, pagina INTEGER NOT NULL,
 periodo TEXT NOT NULL, empresa TEXT, actor TEXT NOT NULL, creado_en TIMESTAMPTZ NOT NULL DEFAULT NOW(), UNIQUE(archivo,pagina));`;
const MESES = ["Enero", "Febrero", "Marzo", "Abril", "Mayo", "Junio", "Julio", "Agosto", "Septiembre", "Octubre", "Noviembre", "Diciembre"];
export const nombreNomina = (periodo) => `Nómina ${MESES[Number(periodo.slice(5, 7)) - 1]} ${periodo.slice(0, 4)}`;

/** Qué recibos se pueden repartir. Un DNI en dos fichas no se reparte a ninguna. */
export function planReparto({ fichas = [], recibos = [], repartidos = new Set(), desde = "2026-01" }) {
  const porDni = new Map();
  for (const w of fichas) { const d = normalizarDni(w.dni); if (dniValido(d)) porDni.set(d, [...(porDni.get(d) || []), w]); }
  const nuevos = [], sinFicha = new Map(); let ya = 0;
  for (const r of recibos) {
    if (String(r.periodo) < desde || !Number.isInteger(r.pagina) || !r.archivoId) continue;
    const dni = normalizarDni(r.nif), todas = porDni.get(dni) || [];
    // Una cuenta archivada (`.antigua`, apagada) comparte DNI con la ficha viva: manda la viva.
    const due = todas.length > 1 ? todas.filter((w) => Number(w.activo ?? 1) !== 0) : todas;
    if (repartidos.has(`${r.archivoId}:${r.pagina}`)) { ya++; continue; }
    if (due.length !== 1) { sinFicha.set(dni, { nombre: r.nombre, motivo: todas.length > 1 ? "El DNI está en dos fichas" : "Sin ficha activa con ese DNI" }); continue; }
    nuevos.push({ worker_id: due[0].id, dni, archivo: String(r.archivoId), pagina: r.pagina, periodo: r.periodo, empresa: r.empresa || null });
  }
  const meses = {}; for (const n of nuevos) meses[n.periodo] = (meses[n.periodo] || 0) + 1;
  return { nuevos, ya, sinFicha: [...sinFicha.values()], meses, personas: new Set(nuevos.map((n) => n.worker_id)).size };
}

export function crearRepartoNominas({ pool, archivo }) {
  const plan = async (fichas) => {
    const { rows } = await pool.query("SELECT archivo,pagina FROM nominas_repartidas");
    return planReparto({ fichas, recibos: await archivo.recibosAceptados(), repartidos: new Set(rows.map((r) => `${r.archivo}:${r.pagina}`)) });
  };
  const mias = `SELECT n.id,n.archivo,n.pagina,n.periodo,n.creado_en FROM nominas_repartidas n JOIN users u ON u.id=n.worker_id
    WHERE n.worker_id=$1 AND regexp_replace(upper(COALESCE(u.dni,'')),'[^A-Z0-9]','','g')=n.dni`;
  return {
    plan,
    async repartir(fichas, actor) {
      const p = await plan(fichas); let n = 0;
      for (const r of p.nuevos) n += (await pool.query(`INSERT INTO nominas_repartidas(worker_id,dni,archivo,pagina,periodo,empresa,actor)
        VALUES($1,$2,$3,$4,$5,$6,$7) ON CONFLICT(archivo,pagina) DO NOTHING RETURNING id`, [r.worker_id, r.dni, r.archivo, r.pagina, r.periodo, r.empresa, actor])).rows.length;
      return { repartidas: n, personas: p.personas };
    },
    // En Mi app van con los demás documentos; el id negativo dice que es una nómina.
    async lista(userId) {
      return (await pool.query(mias + " ORDER BY n.periodo DESC,n.id DESC", [userId])).rows
        .map((r) => ({ id: -Number(r.id), nombre: nombreNomina(r.periodo) + ".pdf", estado: "disponible", creado_en: r.creado_en, firmado_en: null, posicion: null, tipo: "nomina" }));
    },
    async abrir(userId, id) {
      const { rows: [r] } = await pool.query(mias + " AND n.id=$2", [userId, -Number(id)]);
      return r ? { nombre: nombreNomina(r.periodo) + ".pdf", bytes: await archivo.reciboPdf(String(r.archivo), Number(r.pagina), "trabajador:" + userId) } : null;
    },
  };
}
export function registrarRepartoNominas(app, { reparto, protegido, fichas }) {
  app.get("/api/rrhh/nominas/reparto", ...protegido(async (req, res) => {
    const p = await reparto.plan(await fichas(req)); res.json({ ok: true, data: { nuevas: p.nuevos.length, personas: p.personas, ya: p.ya, meses: p.meses, sinFicha: p.sinFicha } });
  }));
  app.post("/api/rrhh/nominas/reparto", ...protegido(async (req, res) => { res.json({ ok: true, data: await reparto.repartir(await fichas(req), req.actorNominas) }); }));
}
