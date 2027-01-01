// Ensayo del lector de Compras: vuelve a leer una compra YA confirmada con la IA que se le diga y dice en qué falla. No guarda la lectura.
import { CLAVE_LECTOR, LECTORES, costeLectura, fallosLectura, lectorActivo, modeloPermitido } from "../modules/facturas/modelo-lector.js";

export function registrarEnsayoLector(app, { auth, soloDireccion, dbGet, dbAll, dbRun, archivo, leer }) {
  app.get("/api/facturas/lector", auth, async (_req, res) => {
    const activo = await lectorActivo(dbAll);
    res.json({ ok: true, data: { activo, modelos: LECTORES[activo] } });
  });
  app.put("/api/facturas/lector", soloDireccion, async (req, res) => {
    const lector = req.body?.lector;
    if (!Object.hasOwn(LECTORES, String(lector))) return res.status(400).json({ ok: false, error: "Elige «clasico» o «nuevo»." });
    try {
      await dbRun("INSERT INTO config(key,value) VALUES (?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value", [CLAVE_LECTOR, lector]);
      res.json({ ok: true, data: { activo: lector } });
    } catch (e) { console.error("[lector]", e.message); res.status(500).json({ ok: false, error: "No se ha podido guardar." }); }
  });
  app.post("/api/facturas/:id/ensayo-lector", soloDireccion, async (req, res) => {
    const modelo = modeloPermitido(req.body?.modelo);
    if (!modelo || !/^[1-9]\d{0,14}$/.test(req.params.id)) return res.status(400).json({ ok: false, error: "Di qué compra y con qué modelo." });
    try {
      const f = await dbGet("SELECT id,local,tipo,nif,fecha,numero_factura,proveedor,base_imponible,cuota_iva,total,drive_url FROM facturas WHERE id=?", [Number(req.params.id)]);
      const a = f?.drive_url ? await archivo(f) : null;
      if (!a) return res.status(404).json({ ok: false, error: "Esa compra no tiene archivo." });
      const t0 = Date.now(), uso = {};
      const d = await leer(a.datos, a.mime, { modelo, uso });
      const v = (k) => d[k] ?? null;
      res.json({ ok: true, data: { id: f.id, modelo, fallos: fallosLectura(d, f), segundos: Math.round((Date.now() - t0) / 1000), coste: costeLectura(modelo, uso),
        leido: { tipo: v("tipo"), nif: v("nif_proveedor"), numero: v("numero_factura"), fecha: v("fecha"), base: v("base_imponible"), iva: v("cuota_iva"), total: v("total") } } });
    } catch (e) { console.error("[ensayo-lector]", e.message); res.status(502).json({ ok: false, error: "No se ha podido leer: " + String(e.message).slice(0, 160) }); }
  });
}
