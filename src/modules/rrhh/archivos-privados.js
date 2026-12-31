// Los archivos sueltos de personal (documentos y currículos): en la base, y en disco solo mientras dure.
import fs from "node:fs";
import path from "node:path";
export const ARCHIVOS_PRIVADOS_SCHEMA = `CREATE TABLE IF NOT EXISTS archivos_privados (
  nombre TEXT PRIMARY KEY, datos BYTEA NOT NULL, creado_en TIMESTAMPTZ NOT NULL DEFAULT now());`;
export function crearArchivosPrivados({ dir, q }) {
  const en = (nombre) => path.join(dir, path.basename(String(nombre)));
  return {
    /** Lo que ya está en disco pasa a la base. Si no se puede, lanza: quien llama no debe decir «guardado». */
    async guardar(nombre) { await q("INSERT INTO archivos_privados(nombre,datos) VALUES($1,$2) ON CONFLICT(nombre) DO UPDATE SET datos=EXCLUDED.datos", [path.basename(nombre), fs.readFileSync(en(nombre))]); },
    /** La ruta en disco, trayéndolo de la base si hace falta. null = no está en ningún sitio. */
    async ruta(nombre) {
      if (fs.existsSync(en(nombre))) return en(nombre);
      const { rows: [r] } = await q("SELECT datos FROM archivos_privados WHERE nombre=$1", [path.basename(nombre)]);
      if (!r) return null;
      fs.mkdirSync(dir, { recursive: true });
      const tmp = `${en(nombre)}.${process.pid}.${Date.now()}.tmp`;
      fs.writeFileSync(tmp, r.datos); fs.renameSync(tmp, en(nombre));
      return en(nombre);
    },
    async borrar(nombre) { await q("DELETE FROM archivos_privados WHERE nombre=$1", [path.basename(nombre)]); fs.rmSync(en(nombre), { force: true }); },
  };
}
