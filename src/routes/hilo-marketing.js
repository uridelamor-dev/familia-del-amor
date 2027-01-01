// Campañas → «De un vistazo» y lo que ha costado cada campaña. Las cuentas, en src/modules/campaigns/hilo-marketing.js.
import { cargarHiloMarketing } from "../modules/campaigns/hilo-marketing.js";

/** «120», «120,50» o «1.200,50» → céntimos. null si no es un importe. */
export function aCentimos(v) {
  const t = String(v ?? "").trim().replace(/\s|€/g, "");
  if (!/^(\d{1,3}(\.\d{3})+|\d{1,6})(,\d{1,2})?$/.test(t) && !/^\d{1,6}\.\d{1,2}$/.test(t)) return null;
  const n = /^\d+\.\d{1,2}$/.test(t) ? Number(t) : Number(t.replace(/\./g, "").replace(",", "."));
  return Number.isFinite(n) && n <= 100000 ? Math.round(n * 100) : null;
}

export function registrarHiloMarketing(app, { auth, manda, dbAll, dbGet, dbRun }) {
  const db = { all: dbAll, get: dbGet, run: dbRun };
  app.get("/api/campanas-hilo", auth, async (req, res) => {
    res.set("Cache-Control", "no-store");
    try { res.json({ ok: true, data: await cargarHiloMarketing(db, req.user) }); }
    catch (e) { console.error("[hilo-marketing]", e.message); res.status(500).json({ ok: false, error: "No se ha podido mirar cómo van las campañas. Prueba otra vez." }); }
  });
  app.put("/api/campanas-hilo/coste", auth, manda, async (req, res) => {
    try {
      const { origen, ref } = req.body || {}, centimos = aCentimos(req.body?.importe), nota = String(req.body?.nota || "").trim().slice(0, 200);
      if (!["campana", "correo", "permiso", "captacion"].includes(origen) || !/^[\w-]{1,80}$/.test(String(ref || ""))) return res.status(400).json({ ok: false, error: "Campaña no válida." });
      if (centimos == null) return res.status(400).json({ ok: false, error: "Escribe el importe en euros, por ejemplo 120,50. Si no ha costado nada, pon 0." });
      await dbRun(`INSERT INTO campana_costes (origen,ref,centimos,nota,autor) VALUES (?,?,?,?,?) ON CONFLICT (origen,ref) DO UPDATE SET centimos=EXCLUDED.centimos,nota=EXCLUDED.nota,autor=EXCLUDED.autor,actualizado_en=now() RETURNING ref`,
        [origen, String(ref), centimos, nota || null, req.user?.username || null]);
      res.json({ ok: true });
    } catch (e) { console.error("[hilo-marketing] coste:", e.message); res.status(500).json({ ok: false, error: "No se ha podido guardar. Prueba otra vez." }); }
  });
}
