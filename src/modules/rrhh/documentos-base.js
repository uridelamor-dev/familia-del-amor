// Documentos base: lo que tiene que tener y firmar todo el mundo. Se escriben o se suben una vez y
// se REPARTEN a quien le falta, cada uno con su nombre y la empresa que le paga la nómina.
// Repartir es siempre un botón, nunca automático. Cambiar un texto ya repartido crea otra versión:
// lo firmado no se toca.
import { randomUUID, createHash } from "node:crypto";
import { prepararFirma } from "./firmas/panel.js";
import { crearPdfBase, rellenar } from "./documentos-base-pdf.js";
import { DOCUMENTOS_BASE } from "./documentos-base-textos.js";

export const BASE_SCHEMA = `CREATE TABLE IF NOT EXISTS rrhh_doc_base(
 id SERIAL PRIMARY KEY, clave TEXT UNIQUE, nombre TEXT NOT NULL, texto TEXT, pdf BYTEA,
 firma BOOLEAN NOT NULL DEFAULT TRUE, version INTEGER NOT NULL DEFAULT 1, archivado BOOLEAN NOT NULL DEFAULT FALSE,
 autor TEXT, actualizado_en TIMESTAMPTZ NOT NULL DEFAULT NOW());
CREATE TABLE IF NOT EXISTS rrhh_doc_base_envios(
 base_id INTEGER NOT NULL, version INTEGER NOT NULL, worker_id INTEGER NOT NULL, documento_id INTEGER NOT NULL,
 texto TEXT, autor TEXT, creado_en TIMESTAMPTZ NOT NULL DEFAULT NOW(), PRIMARY KEY(base_id,version,worker_id));`;

export async function sembrarBase(query) {
  for (const d of DOCUMENTOS_BASE) await query("INSERT INTO rrhh_doc_base(clave,nombre,texto) VALUES($1,$2,$3) ON CONFLICT(clave) DO NOTHING", [d.clave, d.nombre, d.texto]);
}

/** La empresa de cada persona: la que le paga la nómina; si aún no tiene, la titular de su local. */
export function empresaDe(w, { porDni = new Map(), porLocal = new Map(), nifs = new Map() }) {
  if (!w.local) return null; // el texto nombra su local: sin él saldría un hueco
  const dni = String(w.dni || "").toUpperCase().replace(/[^A-Z0-9]/g, "");
  const empresa = (dni && porDni.get(dni)) || porLocal.get(w.local) || null;
  return empresa && nifs.get(empresa) ? { empresa, nif: nifs.get(empresa) } : null;
}
const nombreArchivo = (n) => String(n).replace(/[\\/<>:"|?*\x00-\x1f]/g, " ").replace(/\s+/g, " ").trim().slice(0, 160) + ".pdf";

export function registrarDocumentosBase(app, { auth, authUser, pool, upload, personas, empresas }) {
  const falla = (m, status = 400) => Object.assign(Error(m), { publico: true, status });
  const wrap = (fn) => async (req, res) => { res.set("Cache-Control", "no-store"); try { await fn(req, res); } catch (e) {
    if (!e.publico) console.error("[documentos base]", e.code || e.message);
    res.status(e.publico ? e.status : 500).json({ ok: false, error: e.publico ? e.message : "No se pudo completar. Vuelve a intentarlo." }); } };
  const q = async (s, p) => (await pool.query(s, p)).rows;
  const base = async (id) => (await q("SELECT * FROM rrhh_doc_base WHERE id=$1 AND NOT archivado", [Number(id) || 0]))[0] || (() => { throw falla("Ese documento ya no está.", 404); })();

  app.get("/api/rrhh/documentos-base", auth, wrap(async (req, res) => {
    const gente = await personas(req), ids = gente.map((w) => Number(w.id)), datos = await empresas();
    const docs = await q("SELECT id,clave,nombre,texto,firma,version,(pdf IS NOT NULL) AS subido FROM rrhh_doc_base WHERE NOT archivado ORDER BY id");
    const envios = await q(`SELECT e.base_id,e.version,e.worker_id,s.estado FROM rrhh_doc_base_envios e
      LEFT JOIN rrhh_firmas_panel s ON s.documento_id=e.documento_id AND s.estado<>'cancelado' WHERE e.worker_id=ANY($1::int[])`, [ids]);
    const sin = gente.filter((w) => !empresaDe(w, datos));
    // Solo quien trabaja ahora: `personas` ya deja fuera las bajas. Qué le falta a cada uno por firmar.
    const firmables = docs.filter((d) => d.firma), firmado = new Set(envios.filter((e) => e.estado === "firmado").map((e) => `${e.base_id}:${e.version}:${e.worker_id}`));
    const estado = gente.filter((w) => !sin.includes(w)).map((w) => ({ nombre: w.nombre, local: w.local, faltan: firmables.filter((d) => !firmado.has(`${d.id}:${d.version}:${w.id}`)).length }));
    res.json({ ok: true, porFirmar: firmables.length, estado, personas: gente.length - sin.length, sinEmpresa: sin.map((w) => w.nombre), locales: [...new Set(gente.map((w) => w.local).filter(Boolean))].sort(),
      data: docs.map((d) => { const l = envios.filter((e) => e.base_id === d.id && e.version === d.version), tienen = new Set(l.map((e) => Number(e.worker_id)));
        return { ...d, repartidos: l.length, firmados: l.filter((e) => e.estado === "firmado").length,
          pendientes: d.firma ? gente.filter((w) => l.some((e) => Number(e.worker_id) === Number(w.id) && e.estado !== "firmado")).map((w) => w.nombre) : [],
          faltan: gente.filter((w) => !tienen.has(Number(w.id)) && !sin.includes(w)).length }; }) });
  }));

  app.get("/api/rrhh/documentos-base/:id/ver", auth, wrap(async (req, res) => {
    const d = await base(req.params.id), datos = await empresas(), gente = await personas(req);
    const w = gente.find((x) => x.local === String(req.query.local || "") && empresaDe(x, datos)) || gente.find((x) => empresaDe(x, datos)) || {};
    const { bytes } = await crearPdfBase(d, { ...(empresaDe(w, datos) || {}), local: w.local, nombre: "Nombre del trabajador", dni: "DNI" });
    res.set("Content-Type", "application/pdf").send(bytes);
  }));

  const leer = (b) => {
    const nombre = String(b?.nombre || "").trim().slice(0, 120), texto = String(b?.texto || "").trim();
    if (!nombre) throw falla("Ponle un nombre al documento.");
    if (texto.length > 40000) throw falla("El texto es demasiado largo.");
    return { nombre, texto, firma: !(b?.firma === false || b?.firma === "0" || b?.firma === "false") };
  };
  app.post("/api/rrhh/documentos-base", auth, (req, res, next) => upload.single("archivo")(req, res, (e) => e ? res.status(400).json({ ok: false, error: "El PDF supera los 15 MB." }) : next()), wrap(async (req, res) => {
    const d = leer(req.body), f = req.file;
    if (!f && !d.texto) throw falla("Escribe el texto o sube un PDF.");
    if (f) { try { await crearPdfBase({ ...d, pdf: f.buffer }, {}); } catch { throw falla("El archivo no es un PDF válido o está protegido con contraseña."); } }
    const [r] = await q("INSERT INTO rrhh_doc_base(nombre,texto,pdf,firma,autor) VALUES($1,$2,$3,$4,$5) RETURNING id", [d.nombre, f ? null : d.texto, f?.buffer || null, d.firma, req.user.username]);
    res.json({ ok: true, id: r.id });
  }));
  // Si ya se había repartido, el cambio es otra versión y hay que volver a repartirla.
  app.put("/api/rrhh/documentos-base/:id", auth, wrap(async (req, res) => {
    const d = leer(req.body), a = await base(req.params.id);
    if (!a.pdf && !d.texto) throw falla("Escribe el texto.");
    const cambia = a.nombre !== d.nombre || a.firma !== d.firma || (!a.pdf && a.texto !== d.texto);
    if (!cambia) return res.json({ ok: true, version: a.version });
    const [r] = await q(`UPDATE rrhh_doc_base SET nombre=$1,texto=$2,firma=$3,autor=$4,actualizado_en=NOW(),
      version=version+(CASE WHEN EXISTS(SELECT 1 FROM rrhh_doc_base_envios e WHERE e.base_id=$5 AND e.version=rrhh_doc_base.version) THEN 1 ELSE 0 END)
      WHERE id=$5 RETURNING version`, [d.nombre, a.pdf ? null : d.texto, d.firma, req.user.username, a.id]);
    res.json({ ok: true, version: r.version });
  }));
  app.post("/api/rrhh/documentos-base/:id/archivar", auth, wrap(async (req, res) => {
    const a = await base(req.params.id); await q("UPDATE rrhh_doc_base SET archivado=TRUE,autor=$2,actualizado_en=NOW() WHERE id=$1", [a.id, req.user.username]); res.json({ ok: true });
  }));

  // Lo mismo que dice su PDF, en letra grande para leerlo en el móvil. Solo el suyo. Un PDF subido no
  // tiene texto: se enseña el PDF.
  app.get("/api/mis-documentos/:id/texto", authUser, wrap(async (req, res) => {
    const [r] = await q("SELECT texto FROM rrhh_doc_base_envios WHERE documento_id=$1 AND worker_id=$2", [Number(req.params.id) || 0, req.user.id]);
    res.json({ ok: true, texto: r?.texto || null });
  }));
  app.post("/api/rrhh/documentos-base/:id/repartir", auth, wrap(async (req, res) => {
    const d = await base(req.params.id), datos = await empresas();
    // La pantalla dice qué versión se ha leído: si alguien la cambió entre medias, no se reparte otra.
    if (Number(req.body?.version) !== d.version) throw falla("El documento ha cambiado. Ábrelo otra vez antes de repartirlo.", 409);
    const gente = await personas(req); let repartidos = 0; const fallos = [];
    let quedan = false;
    for (const w of gente) {
      // De 30 en 30: la pantalla vuelve a llamar hasta acabar y ninguna petición se eterniza.
      if (repartidos >= 30) { quedan = true; break; }
      const e = empresaDe(w, datos); if (!e) continue;
      const c = await pool.connect();
      try {
        await c.query("BEGIN");
        await c.query("SELECT pg_advisory_xact_lock(4260,$1::int)", [w.id]);
        const { rows: ya } = await c.query("SELECT 1 FROM rrhh_doc_base_envios WHERE base_id=$1 AND version=$2 AND worker_id=$3", [d.id, d.version, w.id]);
        if (ya.length) { await c.query("COMMIT"); continue; }
        const suyo = { ...e, local: w.local, nombre: w.nombre, dni: w.dni };
        const { bytes, posicion } = await crearPdfBase(d, suyo), textoSuyo = d.pdf ? null : rellenar(d.texto, suyo);
        const id = randomUUID(), huella = createHash("sha256").update(`base:${d.id}:${d.version}:${w.id}`).digest("hex");
        await c.query("INSERT INTO rrhh_doc_archivos(id,worker_id,huella,contenido) VALUES($1,$2,$3,$4)", [id, w.id, huella, bytes]);
        const { rows: [doc] } = await c.query("INSERT INTO hr_documentos(worker_id,tipo,nombre,url,sensible,autor,creado_en) VALUES($1,'normativa',$2,$3,0,$4,$5) RETURNING id,worker_id,nombre",
          [w.id, nombreArchivo(d.nombre), "lote:" + id, req.user.username, new Date().toISOString()]);
        if (posicion) await prepararFirma({ documento: doc, bytes, posicion, autor: req.user.id }, c.query.bind(c));
        // De la versión anterior sin firmar ya no hace falta la firma.
        await c.query(`UPDATE rrhh_firmas_panel SET estado='cancelado' WHERE estado='pendiente' AND documento_id IN
          (SELECT documento_id FROM rrhh_doc_base_envios WHERE base_id=$1 AND worker_id=$2 AND version<$3)`, [d.id, w.id, d.version]);
        await c.query("INSERT INTO rrhh_doc_base_envios(base_id,version,worker_id,documento_id,autor,texto) VALUES($1,$2,$3,$4,$5,$6)", [d.id, d.version, w.id, doc.id, req.user.username, textoSuyo]);
        await c.query("COMMIT"); repartidos++;
      } catch (err) { await c.query("ROLLBACK").catch(() => {}); console.error("[documentos base] repartir:", err.code || err.message); fallos.push(w.nombre); } finally { c.release(); }
    }
    res.json({ ok: true, repartidos, fallos, quedan });
  }));
}
