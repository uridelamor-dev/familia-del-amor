// AVISOS DE LA CONEXIÓN DE FIDELIZACIÓN CON ÁGORA. PURO.
//
// En diciembre de 2026 la clave de Lloret y la de La Tapa Ibérica caducaron sin que nadie se
// enterase: en caja «no encontraba al cliente» y en el panel solo se veía entrando en Ágora.
// Solo se avisa de locales donde ya se ha usado: uno sin estrenar no está roto.
import { estadoVerificacion } from "./agora.js";

export const SIN_TICKETS_DIAS = 30;
const corto = (l) => String(l).replace(/^La Tapeta - /, "").replace(/ - (Tordera|Palafolls)$/, "");

/** filas: la última integración de cada local, con `ultima_factura` y `rechazo` (ISO del último
 *  intento en caja con una clave que no vale, posterior a la última validación buena). */
export function avisosConexion(filas, { ahora = new Date().toISOString() } = {}) {
  const avisos = [];
  for (const f of filas || []) {
    if (!f.ultima_factura) continue;
    const base = { local: f.local, view: "promos" };
    const estado = estadoVerificacion(f, { ahora });
    if (["caducada", "desactivada", "revocada"].includes(estado) || f.rechazo) {
      avisos.push({ ...base, id: "fidelizacion:rota:" + f.local, sev: "crit",
        titulo: `La fidelización no funciona en ${corto(f.local)}`,
        detalle: estado === "desactivada" ? "La conexión con Ágora está apagada: en caja no se puede identificar a ningún cliente."
          : estado === "caducada" || estado === "revocada" ? "La clave de Ágora ya no vale: en caja no se puede identificar a ningún cliente."
          : "La caja está usando una clave antigua: hay que poner en Ágora la última que se generó." });
      continue;
    }
    const dias = (Date.parse(ahora) - Date.parse(f.ultima_factura)) / 86400000;
    if (dias >= SIN_TICKETS_DIAS) avisos.push({ ...base, id: "fidelizacion:sin-tickets:" + f.local, sev: "info", desde: f.ultima_factura,
      titulo: `Nadie fideliza en ${corto(f.local)}`,
      detalle: `El último ticket fidelizado es del ${String(f.ultima_factura).slice(0, 10).split("-").reverse().join("/")}. La conexión está encendida: comprueba si el equipo lo usa.` });
  }
  return avisos;
}

export const SQL_CONEXIONES = `
  SELECT i.*, f.ultima AS ultima_factura, r.ultimo AS rechazo
    FROM (SELECT DISTINCT ON (local) * FROM fid_integraciones ORDER BY local, id DESC) i
    LEFT JOIN (SELECT local, MAX(recibido_en) AS ultima FROM fid_facturas WHERE NOT es_prueba GROUP BY local) f ON f.local = i.local
    LEFT JOIN (SELECT v.local, MAX(v.creado_en) AS ultimo FROM fid_validaciones v
      WHERE v.resultado IN ('revocada','caducada','desactivada')
        AND NOT EXISTS (SELECT 1 FROM fid_validaciones b WHERE b.local = v.local AND b.creado_en > v.creado_en AND b.resultado NOT IN ('revocada','caducada','desactivada'))
      GROUP BY v.local) r ON r.local = i.local AND r.ultimo > i.creado_en
   WHERE cardinality($1::text[]) = 0 OR i.local = ANY($1)`;
