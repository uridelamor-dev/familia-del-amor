// Rutas de «unir la reserva con su mesa»: la tablet (con su token) y el panel (con sesión).
import { ErrorMesa, DIAS_SIGUIENDO, resumenConsumo } from "../modules/reservas/mesas.js";

const idDe = (v) => (/^\d{1,9}$/.test(v) ? Number(v) : null);

export function registrarMesas(app, { mesas, dbGet, dbAll, requireAuth, kioscoCupo, pulsoRateLimit, ficDispositivo, hoyDe, barras, localesPermitidos, MATCH_TEL9 }) {
  const fallo = (res, e) => {
    if (e instanceof ErrorMesa) return res.status(e.http).json({ ok: false, error: e.message });
    console.error("[mesas]", e.message);
    res.status(500).json({ ok: false, error: "No se ha podido hacer. Prueba otra vez." });
  };

  // ── Tablet: solo las reservas de hoy de su centro.
  const deTablet = (cupo, hacer) => async (req, res) => {
    if (!kioscoCupo(req, res, cupo, 40) || !pulsoRateLimit(req, res, 120, "fichar-" + cupo)) return;
    res.set("Cache-Control", "no-store");
    try {
      const disp = await ficDispositivo(req.params.token);
      if (!disp) return res.status(404).json({ ok: false, error: "Este dispositivo no está dado de alta" });
      const hoy = await hoyDe(disp.local), id = idDe(req.params.id);
      const r = id && await dbGet(`SELECT id, local, dia, hora FROM reservas WHERE id = ? AND local = ANY(?) AND dia = ?`, [id, barras(disp.local), hoy]);
      if (!r) return res.status(404).json({ ok: false, error: "Esa reserva ya no está. Puede que la hayan cancelado." });
      res.json({ ok: true, ...(await hacer(req, r, hoy, `Tablet: ${disp.nombre}`.slice(0, 80))) });
    } catch (e) { fallo(res, e); }
  };
  app.get("/api/fichar/:token/reserva/:id/mesas", deTablet("mesas", (req, r, hoy) => mesas.lista(r, hoy, { todas: req.query.todas === "1" })));
  app.post("/api/fichar/:token/reserva/:id/mesa", deTablet("mesa", (req, r, hoy, autor) => mesas.unir(r, String(req.body?.cuenta || ""), { hoy, autor })));

  // ── Panel: el mismo día o los tres siguientes, por si en el momento no dio tiempo.
  const dePanel = (hacer) => [requireAuth(["direccion", "encargado", "marketing"]), async (req, res) => {
    res.set("Cache-Control", "no-store");
    try {
      const id = idDe(req.params.id), r = id && await dbGet(`SELECT id, local, dia, hora FROM reservas WHERE id = ?`, [id]);
      if (!r) return res.status(404).json({ ok: false, error: "Reserva no encontrada" });
      const permitidos = localesPermitidos(req, r.local);
      if (permitidos && !permitidos.includes(r.local)) return res.status(403).json({ ok: false, error: "Sin permiso sobre esta reserva" });
      const hoy = await hoyDe(r.local), dias = Math.round((Date.parse(hoy) - Date.parse(r.dia)) / 86400000);
      res.json({ ok: true, ...(await hacer(req, r, hoy, dias >= 0 && dias <= DIAS_SIGUIENDO)) });
    } catch (e) { fallo(res, e); }
  }];
  app.get("/api/reservas/:id/mesa", ...dePanel(async (req, r, _hoy, aTiempo) => {
    const c = await dbGet(`SELECT mesa, estado, importe_centimos, cobrada, puntos, detalle FROM reserva_cuentas WHERE reserva_id = ?`, [r.id]);
    // El importe es de Dirección (y de Marketing en la ficha del cliente), no de quien lleva la sala.
    const cuenta = c && { mesa: c.mesa, estado: c.estado, puntos: c.puntos, importe: req.user.rol === "direccion" && c.importe_centimos != null ? Number(c.importe_centimos) : null,
      detalle: req.user.rol === "direccion" ? c.detalle || null : null };
    return { cuenta: cuenta || null, puede: aTiempo && c?.puntos !== "dados" && await mesas.disponible(r.local, { esperar: true }) };
  }));
  const tarde = () => { throw new ErrorMesa("Solo se puede unir el mismo día o los tres siguientes."); };
  app.get("/api/reservas/:id/mesas", ...dePanel((req, r, hoy, aTiempo) => aTiempo ? mesas.lista(r, hoy, { todas: req.query.todas === "1" }) : tarde()));
  app.post("/api/reservas/:id/mesa", ...dePanel((req, r, hoy, aTiempo) => aTiempo ? mesas.unir(r, String(req.body?.cuenta || ""), { hoy, autor: req.user.username }) : tarde()));

  // Para la agenda: qué mesa y cuánto, de las reservas de esos días. Solo Dirección.
  app.get("/api/reservas-cuentas", requireAuth(["direccion"]), async (req, res) => {
    res.set("Cache-Control", "no-store");
    try {
      const f = (v) => (/^\d{4}-\d{2}-\d{2}$/.test(v) ? v : null), desde = f(req.query.from), hasta = f(req.query.to);
      if (!desde || !hasta) return res.status(400).json({ ok: false, error: "Faltan las fechas" });
      res.json({ ok: true, data: await dbAll(`SELECT c.reserva_id, c.mesa, c.estado, c.importe_centimos::float8 AS importe FROM reserva_cuentas c
        JOIN reservas r ON r.id = c.reserva_id WHERE r.dia >= ? AND r.dia <= ? AND r.estado_sala NOT IN ('prevista','no_presentada')`, [desde, hasta]) });
    } catch (e) { fallo(res, e); }
  });
  // Para la lista de Clientes: lo gastado por cada teléfono en sus reservas ya cobradas.
  app.get("/api/clientes-gasto", requireAuth(["direccion", "marketing"]), async (_req, res) => {
    res.set("Cache-Control", "no-store");
    try {
      res.json({ ok: true, data: await dbAll(`SELECT RIGHT(regexp_replace(r.telefono, '[^0-9]', '', 'g'), 9) AS tel9, COUNT(*)::int AS visitas, SUM(c.importe_centimos)::float8 AS total
        FROM reserva_cuentas c JOIN reservas r ON r.id = c.reserva_id
        WHERE c.estado = 'cobrada' AND c.importe_centimos > 0 AND r.estado_sala NOT IN ('prevista','no_presentada')
          AND LENGTH(regexp_replace(r.telefono, '[^0-9]', '', 'g')) >= 9 GROUP BY 1`) });
    } catch (e) { fallo(res, e); }
  });
  app.get("/api/agora/mesas-campos", requireAuth(["direccion"]), async (req, res) => {
    try {
      const local = String(req.query.local || "");
      res.json({ ok: true, data: await mesas.campos(local, /^\d{4}-\d{2}-\d{2}$/.test(req.query.dia) ? req.query.dia : await hoyDe(local)) });
    } catch (e) { fallo(res, e); }
  });

  // Lo que consume un cliente cuando viene con reserva. Dirección y Marketing.
  app.get("/api/contactos/:telefono/consumo-reservas", requireAuth(["direccion", "marketing"]), async (req, res) => {
    res.set("Cache-Control", "no-store");
    try {
      if (String(req.params.telefono).replace(/\D/g, "").length < 9) return res.json({ ok: true, resumen: resumenConsumo([]), filas: [] });
      const filas = await dbAll(`SELECT r.local, r.dia, r.hora, r.personas::int AS personas, c.mesa, c.estado, c.importe_centimos::float8 AS importe_centimos, c.detalle
        FROM reservas r JOIN reserva_cuentas c ON c.reserva_id = r.id
        WHERE ${MATCH_TEL9("r.telefono")} AND r.estado_sala NOT IN ('prevista','no_presentada') ORDER BY r.dia DESC, r.hora DESC LIMIT 200`, [req.params.telefono]);
      res.json({ ok: true, resumen: resumenConsumo(filas), filas: filas.slice(0, 30) });
    } catch (e) { fallo(res, e); }
  });
}
