// La copia de cada noche: base → comprimida → cifrada → Drive, sin pasar por el disco.
import { volcar } from "./volcado.js";
import { abrir, sellar } from "./cifrado.js";
import { avisoCopias, copiasQueSobran, driveJusto, nombreCopia, tocaCopia } from "./reglas.js";

export const COPIAS_SCHEMA = `CREATE TABLE IF NOT EXISTS copias_seguridad (
  id SERIAL PRIMARY KEY, dia TEXT NOT NULL, estado TEXT NOT NULL DEFAULT 'haciendo', empezada TIMESTAMPTZ NOT NULL DEFAULT now(), acabada TIMESTAMPTZ,
  archivo TEXT, nombre TEXT, bytes BIGINT, md5 TEXT, tablas INTEGER, filas BIGINT, error TEXT, autor TEXT NOT NULL DEFAULT 'solo', borrada TIMESTAMPTZ, probada TIMESTAMPTZ);
CREATE UNIQUE INDEX IF NOT EXISTS idx_copias_una ON copias_seguridad((1)) WHERE estado='haciendo';`;
const SQL_COPIAS = "SELECT * FROM copias_seguridad WHERE empezada>now()-interval '400 days' ORDER BY id DESC";
const callar = () => {};
const fila = (r) => ({ ...r, empezada: new Date(r.empezada).toISOString(), bytes: r.bytes == null ? null : Number(r.bytes) });
export const leerCopias = async (q) => (await q.query(SQL_COPIAS)).rows.map(fila);

export function crearCopias({ pool, llavero, drive, reloj, getConfig, setConfig, log = console }) {
  const claves = () => [llavero.actual, llavero.anterior].filter(Boolean);
  async function hacer(autor = "solo") {
    if (!llavero.puedeCifrar) throw Object.assign(new Error("Falta DATA_ENC_KEY: no se saca una copia sin cifrar."), { status: 409 });
    const r = reloj();
    // Una copia a medias de hace más de una hora es de un servidor que se apagó.
    await pool.query("UPDATE copias_seguridad SET estado='mal',acabada=now(),error='Se quedó a medias' WHERE estado='haciendo' AND empezada<now()-interval '1 hour'");
    const { rows: [c] } = await pool.query("INSERT INTO copias_seguridad(dia,autor) VALUES($1,$2) ON CONFLICT DO NOTHING RETURNING id", [r.fecha, autor]);
    if (!c) throw Object.assign(new Error("Ya se está haciendo una copia."), { status: 409 });
    const acabar = (async () => {
      let client = null, fallo = null;
      try {
        const antes = await getConfig("copias_drive_carpeta"), carpeta = await drive.carpeta("Copias de seguridad del panel", antes);
        if (carpeta !== antes) await setConfig("copias_drive_carpeta", carpeta);
        client = await pool.connect();
        // Sin quien lo escuche, un corte de la base a mitad de copia tumbaría el panel entero.
        client.on("error", callar);
        const resumen = {}, nombre = nombreCopia(r.fecha, r.hhmm);
        const s = await drive.subir(sellar(volcar(client, resumen), { clave: llavero.actual.clave, kid: llavero.actual.kid }), { nombre, carpeta });
        await pool.query("UPDATE copias_seguridad SET estado='bien',acabada=now(),archivo=$2,nombre=$3,bytes=$4,md5=$5,tablas=$6,filas=$7 WHERE id=$1", [c.id, s.id, nombre, s.bytes, s.md5, resumen.tablas, resumen.filas]);
        await limpiar(s.bytes).catch((e) => log.error("[copias] limpiar:", e.message));
      } catch (e) {
        fallo = e; log.error("[copias]", e.message);
        await pool.query("UPDATE copias_seguridad SET estado='mal',acabada=now(),error=$2 WHERE id=$1", [c.id, String(e.message).slice(0, 300)]).catch(() => {});
      } finally { if (client && !fallo) client.off("error", callar); client?.release(fallo || undefined); }
      return !fallo;
    })();
    return { id: c.id, acabar };
  }
  /** Solo borra archivos que ha subido este módulo, y solo después de que la de hoy esté comprobada en Drive. */
  async function limpiar(bytes) {
    const justo = driveJusto(await drive.cuota().catch(() => null), bytes);
    for (const c of copiasQueSobran(await leerCopias(pool), { justo })) { await drive.borrar(c.archivo); await pool.query("UPDATE copias_seguridad SET borrada=now() WHERE id=$1", [c.id]); }
  }
  /** Baja la última copia, la descifra entera y cuenta las filas: que se puede abrir de verdad, no solo que existe. */
  async function probar() {
    const c = (await leerCopias(pool)).find((x) => x.estado === "bien" && x.archivo && !x.borrada);
    if (!c) throw Object.assign(new Error("Todavía no hay ninguna copia."), { status: 409 });
    const { filas, tablas } = await contar(abrir(await drive.bajar(c.archivo), { claves: claves() }));
    if (filas !== Number(c.filas) || tablas !== c.tablas) throw new Error(`La copia no cuadra: ${tablas} tablas y ${filas} filas, y deberían ser ${c.tablas} y ${c.filas}`);
    await pool.query("UPDATE copias_seguridad SET probada=now() WHERE id=$1", [c.id]);
    return { id: c.id, filas, tablas };
  }
  async function tick() {
    const copias = await leerCopias(pool), r = reloj();
    if (!tocaCopia(copias, r)) return false;
    const bien = await (await hacer()).acabar;
    // El primer día de cada mes, además, se abre.
    if (bien && r.fecha.endsWith("-01")) await probar().catch((e) => log.error("[copias] probar:", e.message));
    return bien;
  }
  async function estado() {
    const copias = await leerCopias(pool), bien = copias.filter((c) => c.estado === "bien"), u = bien[0];
    return { ultima: u ? { cuando: u.empezada, bytes: u.bytes, tablas: u.tablas, filas: Number(u.filas) } : null, guardadas: bien.filter((c) => !c.borrada).length,
      haciendo: copias.some((c) => c.estado === "haciendo"), fallo: copias[0]?.estado === "mal" ? copias[0].error : null, probada: bien.map((c) => c.probada).filter(Boolean).sort().at(-1) || null, aviso: avisoCopias(copias), cifra: llavero.puedeCifrar };
  }
  return { hacer, probar, tick, estado, limpiar };
}

/** Cuenta tablas y filas de un volcado sin cargarlo. De cada línea solo mira el principio: una fila puede llevar un PDF entero. */
export async function contar(trozos) {
  let filas = 0, tablas = 0, dentro = false, cab = "", largo = 0, fin = false;
  for await (const b of trozos) {
    for (let i = 0; i < b.length;) {
      const n = b.indexOf(10, i), hasta = n < 0 ? b.length : n;
      if (cab.length < 300) cab += b.toString("latin1", i, Math.min(hasta, i + 300));
      largo += hasta - i;
      if (n < 0) break;
      i = n + 1;
      if (dentro) { if (largo === 2 && cab === "\\.") dentro = false; else filas++; }
      else if (cab.startsWith("COPY public.")) dentro = true;
      else if (/^CREATE (UNLOGGED )?TABLE /.test(cab)) tablas++;
      else if (cab.startsWith("-- Fin de la copia")) fin = true;
      cab = ""; largo = 0;
    }
  }
  if (!fin) throw new Error("La copia está incompleta.");
  return { filas, tablas };
}
