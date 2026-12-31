// La copia de seguridad, en su propio proceso. La lanza el panel (src/modules/copias/servicio.js, `aparte`), no una persona.
//   node scripts/copia-seguridad.mjs hacer <id> · probar
import os from "node:os";
import pg from "pg";
import { cargarLlavero } from "../src/modules/seguridad/clave-datos.js";
import { instanteMadrid } from "../src/modules/horarios/tiempo.js";
import { crearDrive } from "../src/modules/copias/drive.js";
import { crearCopias } from "../src/modules/copias/servicio.js";
try { os.setPriority(19); } catch { /* sin permiso: va igual, solo que sin ceder el paso */ }
const url = process.env.DATABASE_URL, pool = new pg.Pool({ connectionString: url, ssl: url?.includes("neon") ? { rejectUnauthorized: false } : false, max: 2 });
pool.on("error", () => {});
const getConfig = async (k) => (await pool.query("SELECT value FROM config WHERE key=$1", [k])).rows[0]?.value ?? null;
const setConfig = (k, v) => pool.query("INSERT INTO config(key,value,updated_at) VALUES($1,$2,CURRENT_TIMESTAMP) ON CONFLICT(key) DO UPDATE SET value=EXCLUDED.value,updated_at=EXCLUDED.updated_at", [k, String(v)]);
let pase = null;
async function token() {
  if (pase && pase.hasta > Date.now()) return pase.t;
  const refresh = await getConfig("google_drive_refresh_token"); if (!refresh) throw new Error("Google Drive no está conectado");
  const r = await fetch("https://oauth2.googleapis.com/token", { method: "POST", signal: AbortSignal.timeout(30000), headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ client_id: process.env.GOOGLE_DRIVE_CLIENT_ID || "", client_secret: process.env.GOOGLE_DRIVE_CLIENT_SECRET || "", refresh_token: refresh, grant_type: "refresh_token" }) });
  const j = await r.json().catch(() => ({})); if (!j.access_token) throw new Error("Google no ha dado permiso para entrar en Drive");
  pase = { t: j.access_token, hasta: Date.now() + 40 * 60000 }; return pase.t;
}
const copias = crearCopias({ pool, llavero: cargarLlavero({ env: process.env }), drive: crearDrive({ token }), getConfig, setConfig,
  reloj: () => { const r = instanteMadrid(new Date()); return { fecha: r.fecha, hora: Math.floor(r.minutoDia / 60), hhmm: r.hora.slice(0, 5) }; }, log: { error: (...x) => console.error(...x.slice(-1)) } });
const [accion, id] = process.argv.slice(2);
let bien = false;
try { if (accion === "hacer") bien = await copias.trabajar(Number(id)); else if (accion === "probar") bien = !!(await copias.probar()); else console.error("Falta qué hacer"); }
catch (e) { console.error(e.message); }
await pool.end().catch(() => {});
process.exit(bien ? 0 : 1);
