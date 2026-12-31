// Panel → copias de seguridad. Solo Dirección.
import { randomBytes } from "node:crypto";
import { Readable } from "node:stream";
import { leerCopias } from "../modules/copias/servicio.js";

export function registrarCopias(app, { soloDireccion, copias, pool, drive }) {
  const con = (f) => async (req, res) => { try { await f(req, res); } catch (e) { if (!e.status) console.error("[copias]", e.message); res.status(e.status || 500).json({ ok: false, error: e.status ? e.message : "No se ha podido. Prueba otra vez." }); } };
  // Un enlace de un solo uso y diez minutos, para llevar la copia (cifrada) a otra base y probar a recuperarla.
  const enlaces = new Map();
  app.get("/api/copias", soloDireccion, con(async (_q, res) => res.json({ ok: true, data: await copias.estado() })));
  app.post("/api/copias", soloDireccion, con(async (req, res) => { const { id, acabar } = await copias.hacer(req.user.username); acabar.catch(() => {}); res.json({ ok: true, id }); }));
  app.post("/api/copias/probar", soloDireccion, con(async (_q, res) => { copias.probar().catch((e) => console.error("[copias] probar:", e.message)); res.json({ ok: true }); }));
  app.post("/api/copias/enlace", soloDireccion, con(async (_q, res) => {
    const c = (await leerCopias(pool)).find((x) => x.estado === "bien" && x.archivo && !x.borrada);
    if (!c) throw Object.assign(new Error("Todavía no hay ninguna copia."), { status: 409 });
    const t = randomBytes(32).toString("base64url"); enlaces.clear(); enlaces.set(t, { archivo: c.archivo, bytes: c.bytes, hasta: Date.now() + 600000 });
    res.json({ ok: true, url: `/api/copias/bajar/${t}` });
  }));
  app.get("/api/copias/bajar/:t", con(async (req, res) => {
    const e = enlaces.get(req.params.t); enlaces.delete(req.params.t);
    if (!e || e.hasta < Date.now()) throw Object.assign(new Error("Este enlace ya no vale."), { status: 404 });
    const cuerpo = Readable.fromWeb(await drive.bajar(e.archivo));
    res.set({ "Content-Type": "application/octet-stream", "Content-Length": String(e.bytes), "Cache-Control": "no-store" });
    cuerpo.on("error", () => res.destroy()); cuerpo.pipe(res);
  }));
}
