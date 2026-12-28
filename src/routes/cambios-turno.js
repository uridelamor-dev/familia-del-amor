// Rutas del cambio de turno entre compañeros. Las reglas, en src/modules/horarios/cambio-turno.js.
import { VIVOS, turnosDe, foto, mismaFoto, intercambiar, avisosNuevos, avisosDe, opciones, enCristiano, diaTexto } from "../modules/horarios/cambio-turno.js";

export const CAMBIOS_TURNO_SCHEMA = `
CREATE TABLE IF NOT EXISTS hor_cambios_turno (
 id SERIAL PRIMARY KEY,
 local TEXT NOT NULL,
 lunes TEXT NOT NULL,
 pide_id INTEGER NOT NULL, pide_dia TEXT NOT NULL, pide_turnos TEXT NOT NULL,
 con_id INTEGER NOT NULL, con_dia TEXT NOT NULL, con_turnos TEXT NOT NULL,
 estado TEXT NOT NULL DEFAULT 'pendiente',
 creado_en TEXT NOT NULL,
 respondido_en TEXT,
 resuelto_en TEXT, resuelto_por TEXT, motivo TEXT,
 semana_nueva INTEGER,
 CHECK (estado IN ('pendiente','aceptado','aprobado','no_acepta','denegado','cancelado','caducado'))
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_hor_cambios_turno_vivo ON hor_cambios_turno (pide_id, pide_dia) WHERE estado IN ('pendiente','aceptado');
CREATE INDEX IF NOT EXISTS idx_hor_cambios_turno_local ON hor_cambios_turno (local, estado);`;

class Aviso extends Error { constructor(http, m) { super(m); this.http = http; } }
const ISO = /^\d{4}-\d{2}-\d{2}$/;

export function registrarCambiosTurno(app, { pool, posicionales, dbAll, dbGet, dbRun, requireAuth, ROLES, centro, localPanel, puedeLocal, reloj, lunesDe, sumaDias, cargar, detectar, publicar, auditar, activo, encender }) {
  const fallo = (res, e) => {
    if (e instanceof Aviso) return res.status(e.http).json({ ok: false, error: e.message });
    if (e.code === "23505") return res.status(409).json({ ok: false, error: "Ya tienes pedido un cambio para ese día. Cancélalo antes de pedir otro." });
    console.error("[cambio-turno]", e.message);
    res.status(500).json({ ok: false, error: "No se ha podido hacer. Prueba otra vez." });
  };
  // APAGADO de casa (Uriel, 28 dic 2026: «aún es pronto, vamos a liar a los trabajadores»). Apagado no existe para nadie:
  // las listas dicen `activo: false` y todo lo demás contesta 404. Se enciende sin publicar, con el PUT de abajo.
  const ruta = (hacer, { lista = false } = {}) => async (req, res) => {
    res.set("Cache-Control", "no-store");
    try {
      if (!(await activo())) return lista ? res.json({ ok: true, activo: false, data: [] }) : res.status(404).json({ ok: false, error: "Los cambios de turno todavía no están en marcha." });
      res.json({ ok: true, activo: true, ...(await hacer(req)) });
    } catch (e) { fallo(res, e); }
  };
  app.put("/api/horarios/cambios-turno/activo", requireAuth(["direccion"]), async (req, res) => {
    if (typeof req.body?.activo !== "boolean") return res.status(400).json({ ok: false, error: "Di si lo enciendes o lo apagas." });
    try { await encender(req.body.activo); await auditar(null, req.body.activo ? "encender" : "apagar", req.user.username, null, null); res.json({ ok: true, activo: req.body.activo }); } catch (e) { fallo(res, e); }
  });
  // Un cambio que no se ha resuelto antes de que llegue uno de sus dos días ya no se puede hacer.
  const caducar = () => dbRun(`UPDATE hor_cambios_turno SET estado = 'caducado', resuelto_en = ? WHERE estado IN ('pendiente','aceptado') AND LEAST(pide_dia, con_dia) <= ?`, [reloj().ahora, reloj().hoy]);
  const publicada = (local, lunes) => dbGet(`SELECT * FROM hor_semanas WHERE local = ? AND lunes = ? AND estado = 'publicado'`, [local, lunes]);
  const quienSoy = async (req) => {
    const yo = await dbGet(`SELECT id, nombre, username, local FROM users WHERE id = ?`, [req.user.id]);
    if (!yo?.local) throw new Aviso(400, "Tu cuenta no tiene local asignado. Díselo a tu encargado.");
    return { ...yo, centro: centro(yo.local) };
  };
  const conflictosDe = (c) => (asigs) => detectar({ ...c.fijo, asignaciones: asigs });
  const pinta = (f, yo) => {
    const mio = String(f.pide_id) === String(yo);
    const [t, s] = [JSON.parse(f.pide_turnos), JSON.parse(f.con_turnos)];
    return { id: f.id, estado: f.estado, lo_pido_yo: mio, otro: mio ? f.con_nombre : f.pide_nombre, motivo: f.motivo || null,
      doy: mio ? { dia: f.pide_dia, turnos: t } : { dia: f.con_dia, turnos: s }, recibo: mio ? { dia: f.con_dia, turnos: s } : { dia: f.pide_dia, turnos: t } };
  };
  const SEL = `SELECT c.*, COALESCE(a.nombre, a.username) AS pide_nombre, COALESCE(b.nombre, b.username) AS con_nombre
    FROM hor_cambios_turno c JOIN users a ON a.id = c.pide_id JOIN users b ON b.id = c.con_id`;

  // ── Mi app ──────────────────────────────────────────────────────────────────
  // Lo vivo, y lo resuelto en la última semana para que se entere de cómo acabó.
  app.get("/api/mi-horario/cambio-turno", requireAuth(), ruta(async (req) => {
    await caducar();
    const filas = await dbAll(`${SEL} WHERE (c.pide_id = ? OR c.con_id = ?) AND (c.estado IN ('pendiente','aceptado') OR (c.pide_id = ? AND c.estado IN ('aprobado','denegado','no_acepta','caducado') AND c.resuelto_en >= ?))
      ORDER BY c.id DESC LIMIT 20`, [req.user.id, req.user.id, req.user.id, sumaDias(reloj().hoy, -3)]);
    const data = filas.map((f) => pinta(f, req.user.id));
    // A quien le toca contestar se le dice lo que le supone a él.
    for (const [i, f] of filas.entries()) {
      if (f.estado !== "pendiente" || data[i].lo_pido_yo) continue;
      const s = await publicada(f.local, f.lunes); if (!s) continue;
      const c = await cargar(s), luego = intercambiar(c.asignaciones, { a: f.pide_id, diaA: f.pide_dia, b: f.con_id, diaB: f.con_dia });
      if (luego) data[i].avisos = avisosDe(avisosNuevos(conflictosDe(c)(c.asignaciones), conflictosDe(c)(luego), [f.con_id]), f.con_id);
    }
    return { data };
  }, { lista: true }));

  app.get("/api/mi-horario/cambio-turno/opciones", requireAuth(), ruta(async (req) => {
    const dia = String(req.query.dia || ""); if (!ISO.test(dia)) throw new Aviso(400, "Día no válido.");
    const yo = await quienSoy(req), s = await publicada(yo.centro, lunesDe(dia));
    if (!s) return { data: [] };
    const c = await cargar(s);
    return { data: opciones({ asigs: c.asignaciones, yo: yo.id, dia, manana: sumaDias(reloj().hoy, 1), equipo: c.fijo.trabajadores, conflictos: conflictosDe(c) }) };
  }));

  app.post("/api/mi-horario/cambio-turno", requireAuth(), ruta(async (req) => {
    const { dia, con, con_dia } = req.body || {};
    if (!ISO.test(String(dia)) || !ISO.test(String(con_dia)) || !Number.isInteger(con)) throw new Aviso(400, "Elige el turno por el que lo cambias.");
    await caducar();
    const yo = await quienSoy(req), s = await publicada(yo.centro, lunesDe(dia));
    if (!s) throw new Aviso(409, "Ese horario ya no está publicado.");
    const c = await cargar(s);
    const op = opciones({ asigs: c.asignaciones, yo: yo.id, dia, manana: sumaDias(reloj().hoy, 1), equipo: c.fijo.trabajadores, conflictos: conflictosDe(c) })
      .find((o) => o.con === con && o.dia === con_dia);
    if (!op) throw new Aviso(409, "Ese cambio ya no se puede hacer. Vuelve a mirar las opciones.");
    const f = await dbRun(`INSERT INTO hor_cambios_turno (local, lunes, pide_id, pide_dia, pide_turnos, con_id, con_dia, con_turnos, creado_en) VALUES (?,?,?,?,?,?,?,?,?) RETURNING id`,
      [yo.centro, s.lunes, yo.id, dia, JSON.stringify(foto(turnosDe(c.asignaciones, yo.id, dia))), con, con_dia, JSON.stringify(op.turnos), reloj().ahora]);
    await auditar(f.id, "pedir", req.user.username, yo.centro, yo.id);
    return { id: f.id, mensaje: `Pedido. ${op.nombre.split(" ")[0]} lo verá en su app; cuando acepte, lo tiene que aprobar tu encargado.` };
  }));

  const cambiar = async (req, de, a, cuando, quien) => {
    const f = await dbRun(`UPDATE hor_cambios_turno SET estado = ?, ${cuando} = ? WHERE id = ? AND ${quien} = ? AND estado = ANY(?) RETURNING id, local`,
      [a, reloj().ahora, Number(req.params.id) || 0, req.user.id, de]);
    if (!f) throw new Aviso(409, "Ese cambio ya no está pendiente.");
    await auditar(f.id, a, req.user.username, f.local, req.user.id);
  };
  app.post("/api/mi-horario/cambio-turno/:id/responder", requireAuth(), ruta(async (req) => {
    if (typeof req.body?.acepta !== "boolean") throw new Aviso(400, "Di si aceptas o no.");
    await caducar();
    if (!req.body.acepta) { await cambiar(req, ["pendiente"], "no_acepta", "resuelto_en", "con_id"); return { mensaje: "Le decimos que no puedes." }; }
    await cambiar(req, ["pendiente"], "aceptado", "respondido_en", "con_id");
    return { mensaje: "Aceptado. Falta que lo apruebe tu encargado: hasta entonces, tu horario no cambia." };
  }));
  // Cancelar puede quien lo pide, y también quien aceptó y se lo repiensa, hasta que se apruebe.
  app.post("/api/mi-horario/cambio-turno/:id/cancelar", requireAuth(), ruta(async (req) => {
    const f = await dbGet(`SELECT pide_id FROM hor_cambios_turno WHERE id = ? AND (pide_id = ? OR con_id = ?)`, [Number(req.params.id) || 0, req.user.id, req.user.id]);
    if (!f) throw new Aviso(404, "No encontrado.");
    await cambiar(req, VIVOS, "cancelado", "resuelto_en", String(f.pide_id) === String(req.user.id) ? "pide_id" : "con_id");
    return { mensaje: "Cancelado. Tu horario sigue igual." };
  }));

  // ── Panel: lo que los dos ya han aceptado y espera el visto bueno ──────────────
  app.get("/api/horarios/cambios-turno", requireAuth(ROLES), ruta(async (req) => {
    const local = localPanel(req, req.query.local); if (!local) throw new Aviso(403, "Sin acceso a este establecimiento");
    await caducar();
    const filas = await dbAll(`${SEL} WHERE c.local = ? AND c.estado = 'aceptado' ORDER BY LEAST(c.pide_dia, c.con_dia), c.id`, [local]), data = [];
    for (const f of filas) {
      const s = await publicada(f.local, f.lunes), c = s && await cargar(s);
      const r = c ? revisar(c, f) : { error: "Esa semana ya no está publicada." };
      const horas = r.luego ? [f.pide_id, f.con_id].map((id, i) => ({ nombre: i ? f.con_nombre : f.pide_nombre, antes: total(c.asignaciones, id), ahora: total(r.luego, id) })).filter((h) => h.antes !== h.ahora) : [];
      data.push({ id: f.id, lunes: f.lunes, a: { nombre: f.pide_nombre, dia: f.pide_dia, turnos: JSON.parse(f.pide_turnos) }, b: { nombre: f.con_nombre, dia: f.con_dia, turnos: JSON.parse(f.con_turnos) },
        imposible: r.error || null, avisos: r.avisos || [], horas });
    }
    return { data };
  }, { lista: true }));
  const total = (asigs, id) => asigs.filter((x) => String(x.worker_id) === String(id) && (x.tipo || "turno") === "turno").reduce((s, x) => s + (+x.fin_min - +x.inicio_min), 0);
  /** ¿Sigue pudiéndose hacer, tal y como lo pidieron, sobre esta semana? */
  function revisar(c, f) {
    const A = turnosDe(c.asignaciones, f.pide_id, f.pide_dia), B = turnosDe(c.asignaciones, f.con_id, f.con_dia);
    if (!mismaFoto(foto(A), JSON.parse(f.pide_turnos)) || !mismaFoto(foto(B), JSON.parse(f.con_turnos))) return { error: "El horario ha cambiado desde que lo pidieron." };
    const luego = intercambiar(c.asignaciones, { a: f.pide_id, diaA: f.pide_dia, b: f.con_id, diaB: f.con_dia });
    if (!luego) return { error: "Uno de los dos ya trabaja ese día." };
    const nuevos = avisosNuevos(conflictosDe(c)(c.asignaciones), conflictosDe(c)(luego), [f.pide_id, f.con_id]);
    const no = nuevos.find((x) => x.severidad === "bloquea");
    return no ? { error: enCristiano(no.mensaje) } : { luego, avisos: nuevos.map((x) => enCristiano(x.mensaje)) };
  }

  app.post("/api/horarios/cambios-turno/:id/resolver", requireAuth(ROLES), ruta(async (req) => {
    const id = Number(req.params.id) || 0, quien = req.user.nombre || req.user.username;
    if (typeof req.body?.aprobar !== "boolean") throw new Aviso(400, "Di si lo apruebas o no.");
    await caducar();
    const cx = await pool.connect(), q = (sql, p = []) => cx.query(posicionales(sql), p);
    try {
      await q("BEGIN");
      const f = (await q(`SELECT * FROM hor_cambios_turno WHERE id = ? FOR UPDATE`, [id])).rows[0];
      if (!f || !puedeLocal(req, f.local)) throw new Aviso(404, "No encontrado.");
      if (f.estado !== "aceptado") throw new Aviso(409, "Ese cambio ya no está pendiente.");
      const cerrar = (estado, semana = null) => q(`UPDATE hor_cambios_turno SET estado = ?, resuelto_en = ?, resuelto_por = ?, motivo = ?, semana_nueva = ? WHERE id = ?`,
        [estado, reloj().ahora, quien, String(req.body?.motivo || "").trim().slice(0, 200) || null, semana, id]);
      if (!req.body.aprobar) {
        await cerrar("denegado"); await q("COMMIT");
        await auditar(id, "denegar", quien, f.local, f.pide_id);
        return { mensaje: "Denegado. Lo verán en su app." };
      }
      // El mismo candado que «Cambiar horario»: que nadie cree otra versión a la vez.
      await q("SELECT pg_advisory_xact_lock(hashtext(?))", [`hor-version:${f.local}:${f.lunes}`]);
      const semanas = (await q(`SELECT * FROM hor_semanas WHERE local = ? AND lunes = ? FOR UPDATE`, [f.local, f.lunes])).rows;
      const pub = semanas.find((s) => s.estado === "publicado"), bor = semanas.find((s) => s.estado === "borrador");
      if (!pub) throw new Aviso(409, "Esa semana ya no está publicada.");
      const r = revisar(await cargar(pub), f);
      if (r.error) throw new Aviso(409, r.error);

      // Si alguien está preparando otra versión, el cambio se hace también allí: publicarla no debe deshacerlo.
      let aviso = "";
      if (bor) {
        const b = await cargar(bor), rb = revisar(b, f);
        if (rb.luego) await mover(q, b.asignaciones, rb.luego);
        else aviso = " Ojo: hay un borrador de esa semana con otros turnos y ahí no se ha podido cambiar.";
        await q(`UPDATE hor_semanas SET estado = 'descartado' WHERE id = ?`, [bor.id]);   // solo un borrador por semana: se aparta mientras se publica
      }
      const v = Math.max(...semanas.map((s) => Number(s.version)));
      const nueva = (await q(`INSERT INTO hor_semanas (local, lunes, version, estado, origen, creado_en, creado_por) VALUES (?,?,?,'borrador',?,?,?) RETURNING *`,
        [f.local, f.lunes, v + 1, `cambio:${id}`, reloj().ahora, quien])).rows[0];
      for (const a of r.luego) await q(`INSERT INTO hor_asignaciones (semana_id, local, worker_id, dia, area_id, tramo_id, inicio_min, fin_min, fin_abierto, tipo, nota, orden, creado_en) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)`,
        [nueva.id, a.local, a.worker_id, a.dia, a.area_id, a.tramo_id, a.inicio_min, a.fin_min, !!a.fin_abierto, a.tipo || "turno", a.nota || null, a.orden || 0, reloj().ahora]);
      const p = await publicar(q, nueva, { quien, aceptarAvisos: true });
      if (!p.val.ok) throw new Aviso(409, "Esa semana tiene un fallo que no deja publicarla. Ábrela en Horarios y arréglalo antes.");
      if (bor) await q(`UPDATE hor_semanas SET estado = 'borrador', version = ? WHERE id = ?`, [v + 2, bor.id]);
      await cerrar("aprobado", nueva.id);
      await q("COMMIT");
      await auditar(id, "aprobar", quien, f.local, f.pide_id);
      return { mensaje: `Hecho: ${diaTexto(f.pide_dia)} y ${diaTexto(f.con_dia)} ya están cambiados en el horario.${aviso}` };
    } catch (e) { await q("ROLLBACK").catch(() => {}); throw e; } finally { cx.release(); }
  }));
  async function mover(q, antes, luego) {
    for (const [i, a] of luego.entries()) if (a.worker_id !== antes[i].worker_id) await q(`UPDATE hor_asignaciones SET worker_id = ? WHERE id = ?`, [a.worker_id, a.id]);
  }
}
