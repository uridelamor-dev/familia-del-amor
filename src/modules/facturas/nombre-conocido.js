// Con qué nombre se guarda un producto que ya hemos comprado antes. PURO (menos la consulta).
//
// La misma cerveza salía en dos fichas: unas líneas se agrupaban por el código del proveedor
// («ref:NIF:ED30») y otras —las corregidas a mano o leídas sin código— por su nombre. Ninguna de
// las dos decía cuánto se había comprado. Ahora la ficha es SIEMPRE el nombre, y el código sirve
// para reconocerlo cuando el papel se lee mal («ESTRELLA DAMM 24L» con código ED30 es la de 30 L).
//
// El código solo no manda: en las fotos también se lee mal (FD13 y FDT13 son dos cervezas). Por eso
// un nombre que ya existe gana al código, y el código solo cambia un nombre que se le parece.
import { claveProducto } from "./lineas.js";
import { normNif, nifValido, esNifPropio } from "./emisor.js";

const cod = (v) => String(v || "").trim().toUpperCase();
const palabras = (t) => new Set(claveProducto(t).split(" ").filter(Boolean));

/** ¿Hablan de lo mismo? Al menos la mitad de las palabras del nombre más corto están en el otro. */
export function seParecen(a, b) {
  const x = palabras(a), y = palabras(b);
  const min = Math.min(x.size, y.size);
  return min > 0 && [...x].filter((p) => y.has(p)).length * 2 >= min;
}

/** `filas`: [{codigo, clave, descripcion, veces}] de lo ya comprado a este proveedor. */
export function nombresConocidos(filas = []) {
  const claves = new Set(), porCodigo = new Map();
  for (const f of filas) {
    if (!f?.clave || String(f.clave).startsWith("ref:")) continue;
    claves.add(f.clave);
    const c = cod(f.codigo);
    if (!c) continue;
    if (!porCodigo.has(c)) porCodigo.set(c, []);
    porCodigo.get(c).push({ clave: f.clave, descripcion: f.descripcion, veces: Number(f.veces) || 0 });
  }
  const codigos = new Map();
  for (const [c, lista] of porCodigo) {
    lista.sort((a, b) => b.veces - a.veces);
    const total = lista.reduce((s, x) => s + x.veces, 0);
    // Un código repartido entre dos nombres no identifica a ninguno.
    if (lista[0].veces * 3 >= total * 2) codigos.set(c, lista[0]);
  }
  return { claves, codigos };
}

/** {descripcion, clave, leido}: `leido` solo si se ha cambiado el nombre que traía el papel. */
export function identificarProducto(descripcion, codigo, conocidos) {
  const clave = claveProducto(descripcion);
  if (!clave || conocidos?.claves.has(clave)) return { descripcion, clave, leido: null };
  const k = conocidos?.codigos.get(cod(codigo));
  if (!k || !seParecen(descripcion, k.descripcion)) return { descripcion, clave, leido: null };
  return { descripcion: k.descripcion, clave: k.clave, leido: descripcion };
}

export async function cargarNombresConocidos(dbAll, nif) {
  const n = normNif(nif);
  if (!dbAll || !nifValido(n) || esNifPropio(n)) return nombresConocidos();
  try {
    return nombresConocidos(await dbAll(
      `SELECT l.catalogo->>'codigo' AS codigo, l.clave, MAX(l.descripcion) AS descripcion, COUNT(*)::int AS veces
         FROM factura_lineas l JOIN facturas f ON f.id = l.factura_id
        WHERE REGEXP_REPLACE(REGEXP_REPLACE(UPPER(f.nif), '[^A-Z0-9]', '', 'g'), '^(NIFES|ES|NIF)', '') = ?
          AND COALESCE(l.clave,'') <> '' AND COALESCE(l.catalogo->>'clase','producto') <> 'cargo'
        GROUP BY 1, 2`, [n]));
  } catch (e) {
    console.error("[Facturas] nombres conocidos:", e.message);
    return nombresConocidos();
  }
}
