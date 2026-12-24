// Analítica → «Qué se vende». Solo lectura de lo ya guardado: aquí no se espera a ningún TPV.
const FECHA = /^\d{4}-\d{2}-\d{2}$/;

export function registrarVentasProductos(app, { productos, requireAuth, localesDe }) {
  const ruta = (hacer) => [requireAuth(["direccion", "contabilidad"]), async (req, res) => {
    res.set("Cache-Control", "no-store");
    try {
      const desde = String(req.query.from || ""), hasta = String(req.query.to || "");
      if (!FECHA.test(desde) || !FECHA.test(hasta) || desde > hasta) return res.status(400).json({ ok: false, error: "Elige bien las fechas." });
      if (Date.parse(hasta) - Date.parse(desde) > 400 * 86400000) return res.status(400).json({ ok: false, error: "Como mucho, un año." });
      const data = await hacer(req, { desde, hasta, locales: localesDe(req) });
      if (!data) return res.status(404).json({ ok: false, error: "Ese producto ya no está." });
      res.json({ ok: true, data });
    } catch (e) {
      console.error("[productos] consulta:", e.message);
      res.status(500).json({ ok: false, error: "No se han podido leer las ventas. Prueba otra vez." });
    }
  }];
  app.get("/api/ventas/productos", ...ruta((req, q) => productos.consultar({ ...q, modo: req.query.modo === "ano" ? "ano" : "anterior" })));
  app.get("/api/ventas/productos/detalle", ...ruta((req, q) => productos.detalle({ ...q, clave: String(req.query.clave || "").slice(0, 200) })));
}
