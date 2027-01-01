// Cada trabajador, sus nóminas (dic 2026). Aquí solo se apunta QUÉ recibo es de QUIÉN: el PDF sigue
// cifrado en el archivo de Nóminas y se descifra al abrirlo su dueño.
// Reglas: solo por DNI EXACTO (nunca por nombre), solo recibos ya aceptados por Dirección, y si el DNI
// de la ficha cambia después, deja de verse.
// NADIE VE UNA NÓMINA SIN VISTO BUENO (28 dic 2026, Uriel): el botón las mandaba todas de golpe, sin enseñar cuáles, y salieron
// algunas erróneas. Ahora se ven una a una y solo salen las MARCADAS. Lo enviado por error se retira: deja de verse en el acto,
// queda apuntado quién y cuándo, y solo vuelve a salir si se marca otra vez.
import { normalizarDni, dniValido } from "./nominas-enlace.js";
export const REPARTO_SCHEMA = `CREATE TABLE IF NOT EXISTS nominas_repartidas(
 id SERIAL PRIMARY KEY, worker_id INTEGER NOT NULL, dni TEXT NOT NULL, archivo BIGINT NOT NULL, pagina INTEGER NOT NULL,
 periodo TEXT NOT NULL, empresa TEXT, actor TEXT NOT NULL, creado_en TIMESTAMPTZ NOT NULL DEFAULT NOW(), UNIQUE(archivo,pagina));
ALTER TABLE nominas_repartidas ADD COLUMN IF NOT EXISTS retirada_en TIMESTAMPTZ;
CREATE TABLE IF NOT EXISTS nominas_reparto_registro(id SERIAL PRIMARY KEY, archivo BIGINT NOT NULL, pagina INTEGER NOT NULL, worker_id INTEGER NOT NULL,
 accion TEXT NOT NULL CHECK(accion IN ('enviar','retirar')), actor TEXT NOT NULL, creado_en TIMESTAMPTZ NOT NULL DEFAULT NOW());`;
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
    let due = todas.length > 1 ? todas.filter((w) => Number(w.activo ?? 1) !== 0) : todas;
    // Quien trabaja en dos locales de empresas distintas tiene una ficha en cada uno (29 dic 2026): cada nómina va a la de su empresa.
    if (due.length > 1) { const suya = due.filter((w) => w.empresa && w.empresa === r.empresa); if (suya.length === 1) due = suya; }
    if (repartidos.has(`${r.archivoId}:${r.pagina}`)) { ya++; continue; }
    if (due.length !== 1) { sinFicha.set(dni, { nombre: r.nombre, motivo: todas.length > 1 ? "El DNI está en dos fichas" : "Sin ficha activa con ese DNI" }); continue; }
    nuevos.push({ worker_id: due[0].id, persona: due[0].nombre || r.nombre, dni, archivo: String(r.archivoId), pagina: r.pagina, periodo: r.periodo, empresa: r.empresa || null });
  }
  const meses = {}; for (const n of nuevos) meses[n.periodo] = (meses[n.periodo] || 0) + 1;
  return { nuevos, ya, sinFicha: [...sinFicha.values()], meses, personas: new Set(nuevos.map((n) => n.worker_id)).size };
}

const clave = (r) => `${r.archivo}:${r.pagina}`;
export function crearRepartoNominas({ pool, archivo }) {
  const plan = async (fichas) => {
    // Lo retirado vuelve a estar por revisar: no cuenta como repartido.
    const { rows } = await pool.query("SELECT archivo,pagina,worker_id,periodo,empresa,retirada_en FROM nominas_repartidas");
    const vivas = rows.filter((r) => !r.retirada_en), retiradas = new Set(rows.filter((r) => r.retirada_en).map(clave));
    const p = planReparto({ fichas, recibos: await archivo.recibosAceptados(), repartidos: new Set(vivas.map(clave)) });
    // Dos del mismo mes y empresa pueden estar bien (una paga extra) o ser la mala y la corregida: se avisa y decide una persona.
    const mes = (r) => `${r.worker_id}|${r.periodo}|${r.empresa || ""}`, cuenta = {};
    for (const r of [...vivas, ...p.nuevos]) cuenta[mes(r)] = (cuenta[mes(r)] || 0) + 1;
    for (const n of p.nuevos) { n.otra = cuenta[mes(n)] > 1; n.retirada = retiradas.has(clave(n)); }
    return p;
  };
  const enTransaccion = async (fn) => {
    const c = await pool.connect();
    try { await c.query("BEGIN"); const r = await fn(c); await c.query("COMMIT"); return r; } catch (e) { await c.query("ROLLBACK").catch(() => {}); throw e; } finally { c.release(); }
  };
  const anotar = (c, r, accion, actor) => c.query("INSERT INTO nominas_reparto_registro(archivo,pagina,worker_id,accion,actor) VALUES($1,$2,$3,$4,$5)", [r.archivo, r.pagina, r.worker_id, accion, actor]);
  const mias = `SELECT n.id,n.archivo,n.pagina,n.periodo,n.creado_en FROM nominas_repartidas n JOIN users u ON u.id=n.worker_id
    WHERE n.worker_id=$1 AND n.retirada_en IS NULL AND regexp_replace(upper(COALESCE(u.dni,'')),'[^A-Z0-9]','','g')=n.dni`;
  return {
    plan,
    /** Solo salen las elegidas, y solo si de verdad se pueden repartir ahora. */
    async repartir(fichas, actor, elegidas) {
      if (!Array.isArray(elegidas) || !elegidas.length) throw Object.assign(Error("Marca las nóminas que quieres enviar."), { status: 400 });
      const pedidas = new Set(elegidas.map(String)), van = (await plan(fichas)).nuevos.filter((r) => pedidas.has(clave(r)));
      const n = await enTransaccion(async (c) => {
        let hechas = 0;
        for (const r of van) {
          const ok = (await c.query(`INSERT INTO nominas_repartidas(worker_id,dni,archivo,pagina,periodo,empresa,actor) VALUES($1,$2,$3,$4,$5,$6,$7)
            ON CONFLICT(archivo,pagina) DO UPDATE SET worker_id=EXCLUDED.worker_id,dni=EXCLUDED.dni,periodo=EXCLUDED.periodo,empresa=EXCLUDED.empresa,actor=EXCLUDED.actor,creado_en=now(),retirada_en=NULL
            WHERE nominas_repartidas.retirada_en IS NOT NULL RETURNING id`, [r.worker_id, r.dni, r.archivo, r.pagina, r.periodo, r.empresa, actor])).rows.length;
          if (ok) { hechas++; await anotar(c, r, "enviar", actor); }
        }
        return hechas;
      });
      return { repartidas: n, personas: new Set(van.map((r) => r.worker_id)).size, fuera: pedidas.size - n };
    },
    async retirar(elegidas, actor) {
      if (!Array.isArray(elegidas) || !elegidas.length) throw Object.assign(Error("Marca las nóminas que quieres retirar."), { status: 400 });
      return enTransaccion(async (c) => {
        const { rows } = await c.query("UPDATE nominas_repartidas SET retirada_en=now() WHERE retirada_en IS NULL AND archivo||':'||pagina = ANY($1::text[]) RETURNING archivo,pagina,worker_id", [elegidas.map(String)]);
        for (const r of rows) await anotar(c, r, "retirar", actor);
        return { retiradas: rows.length };
      });
    },
    async enviadas() {
      return (await pool.query(`SELECT n.archivo::text AS archivo,n.pagina,n.periodo,n.empresa,n.creado_en,COALESCE(u.nombre,'Ficha borrada') AS persona
        FROM nominas_repartidas n LEFT JOIN users u ON u.id=n.worker_id WHERE n.retirada_en IS NULL ORDER BY n.periodo DESC,persona,n.id`)).rows;
    },
    /** El recibo, para mirarlo antes de dar el visto bueno. Solo los que están en estas listas. */
    async ver(fichas, archivoId, pagina, actor) {
      const k = `${archivoId}:${pagina}`;
      if (!(await this.enviadas()).some((r) => clave(r) === k) && !(await plan(fichas)).nuevos.some((r) => clave(r) === k)) throw Object.assign(Error("Recibo no encontrado."), { status: 404 });
      return archivo.reciboPdf(String(archivoId), Number(pagina), actor);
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
const vista = (r) => ({ k: clave(r), persona: r.persona, periodo: r.periodo, empresa: r.empresa, ...(r.otra ? { otra: true } : {}), ...(r.retirada ? { retirada: true } : {}) });
export function registrarRepartoNominas(app, { reparto, protegido, fichas }) {
  app.get("/api/rrhh/nominas/reparto", ...protegido(async (req, res) => {
    const p = await reparto.plan(await fichas(req));
    res.json({ ok: true, data: { nuevas: p.nuevos.map(vista), enviadas: (await reparto.enviadas()).map(vista), sinFicha: p.sinFicha } });
  }));
  app.post("/api/rrhh/nominas/reparto", ...protegido(async (req, res) => { res.json({ ok: true, data: await reparto.repartir(await fichas(req), req.actorNominas, req.body?.recibos) }); }));
  app.post("/api/rrhh/nominas/reparto/retirar", ...protegido(async (req, res) => { res.json({ ok: true, data: await reparto.retirar(req.body?.recibos, req.actorNominas) }); }));
  app.get("/api/rrhh/nominas/reparto/pdf/:id/:pagina", ...protegido(async (req, res) => {
    const { id, pagina } = req.params;
    if (!/^\d{1,15}$/.test(id) || !/^[1-9]\d{0,2}$/.test(pagina)) return res.status(404).json({ ok: false, error: "Recibo no encontrado." });
    const pdf = await reparto.ver(await fichas(req), id, pagina, req.actorNominas);
    res.set("Content-Disposition", 'inline; filename="recibo.pdf"').type("application/pdf").send(pdf);
  }));
}
