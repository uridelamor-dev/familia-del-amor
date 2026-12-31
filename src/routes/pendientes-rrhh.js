// Rutas de /pendientes/. Las reglas, en src/modules/rrhh/pendientes-rrhh.js.
// Los datos (horas, teléfono, nombre, fechas, baja) se guardan por las rutas de siempre de la ficha, con sus comprobaciones y
// su registro. Aquí solo se dice qué falta y se apunta lo que no cambia la ficha: «sigue aquí», «de vacaciones», «no lo sé».
import { preguntas, hastaCuando, faltaDe, TIPOS } from "../modules/rrhh/pendientes-rrhh.js";

export function registrarPendientesRRHH(app, { auth, soloDireccion, pool, dbAll, plantilla, hoy, puedeLocal, activo, encender, auditar }) {
  const personas = async () => dbAll(`SELECT u.id,u.nombre,u.local,u.telefono,u.fecha_alta,u.creado_en,a.tipo_jornada,
      CASE WHEN a.inicio_visto_en IS NULL THEN a.inicio_dicho END AS inicio_dicho,
      (a.inicio_visto_en IS NOT NULL OR EXISTS(SELECT 1 FROM fic_auditoria f WHERE f.entidad='usuario' AND f.accion='corregir_fechas' AND f.entidad_id::text=u.id::text)) AS alta_sabida,
      EXISTS(SELECT 1 FROM hor_contratos c WHERE c.worker_id=u.id AND (c.hasta IS NULL OR c.hasta>=?)) AS tiene_horas,
      EXISTS(SELECT 1 FROM fic_eventos e WHERE e.worker_id=u.id AND e.anulado_por IS NULL AND e.dia_negocio>=to_char(?::date-30,'YYYY-MM-DD')) AS ha_fichado,
      EXISTS(SELECT 1 FROM hor_ausencias x WHERE x.worker_id=u.id AND x.estado='aprobada' AND x.desde<=? AND x.hasta>=?) AS ausente
    FROM users u LEFT JOIN rrhh_datos_alta a ON a.worker_id=u.id
    WHERE ${plantilla("u")} AND u.rol<>'direccion' AND COALESCE(u.activo,1)=1 AND COALESCE(u.local,'')<>'' AND (NULLIF(u.fecha_baja,'') IS NULL OR u.fecha_baja>=?)`,
    [hoy(), hoy(), hoy(), hoy(), hoy()]);
  const dichos = async () => Object.fromEntries((await dbAll(`SELECT DISTINCT ON (worker_id,tipo) worker_id,tipo,dicho,hasta FROM rrhh_pendientes_dichos ORDER BY worker_id,tipo,id DESC`)).map((d) => [`${d.worker_id}:${d.tipo}`, d]));
  const lista = async (para, puede = () => true) => preguntas((await personas()).filter((p) => puede(p.local)), await dichos(), { hoy: hoy(), para });
  const ruta = (hacer) => async (req, res) => {
    res.set("Cache-Control", "no-store");
    try { const r = await hacer(req); res.status(r.http || 200).json({ ok: !r.http, ...r }); }
    catch (e) { console.error("[pendientes-rrhh]", e.message); res.status(500).json({ ok: false, error: "No se ha podido hacer. Prueba otra vez." }); }
  };
  // Dirección ve lo que RR. HH. no sabe; con ?como=rrhh, lo mismo que le sale a ella.
  const como = (req) => req.user.rol === "direccion" && req.query.como !== "rrhh" ? "direccion" : "rrhh";
  app.get("/api/rrhh/pendientes", auth, ruta(async (req) => ({ para: como(req), hoy: hoy(), preguntas: await lista(como(req), (l) => puedeLocal(req, l)) })));
  app.post("/api/rrhh/pendientes/dicho", auth, ruta(async (req) => {
    const id = Number(req.body?.worker_id) || 0, { tipo, dicho } = req.body || {}, para = como(req);
    const hasta = hastaCuando(dicho, { hoy: hoy(), esDireccion: para === "direccion" });
    if (!TIPOS.includes(tipo) || hasta === undefined || (dicho !== "no_se" && tipo !== "sigue")) return { http: 400, error: "No se entiende la respuesta." };
    const p = (await personas()).find((x) => x.id === id);
    if (!p || !puedeLocal(req, p.local)) return { http: 404, error: "Esa persona ya no está en el equipo." };
    if (!faltaDe(p, hoy()).includes(tipo)) return {};   // ya está puesto: no queda nada que apuntar
    await pool.query("INSERT INTO rrhh_pendientes_dichos(worker_id,tipo,dicho,hasta,autor) VALUES($1,$2,$3,$4,$5)", [id, tipo, dicho, hasta, req.user.username]);
    return {};
  }));
  // El WhatsApp de aviso viene apagado: lo enciende Dirección.
  app.get("/api/rrhh/pendientes/aviso", soloDireccion, ruta(async () => ({ activo: await activo() })));
  app.put("/api/rrhh/pendientes/aviso", soloDireccion, ruta(async (req) => {
    if (typeof req.body?.activo !== "boolean") return { http: 400, error: "Di si lo enciendes o lo apagas." };
    await encender(req.body.activo); await auditar(req.body.activo ? "encender" : "apagar", req.user.username); return { activo: req.body.activo };
  }));
  return { lista };
}
