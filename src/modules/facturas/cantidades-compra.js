// Cuánto se ha comprado de un producto, POR MEDIDA. PURO.
//
// `unidadComparable` es estricta a propósito: sirve para comparar PRECIOS, y el precio de «una
// caja» no se compara con el de otra sin saber cuánto trae. Pero para decir cuánto se ha comprado
// eso dejaba sin respuesta a la cerveza, el pan o el vino: «24 cajas» es un dato bueno aunque no
// se pueda comparar con nada. Aquí cada medida se suma con la suya y nunca se convierten entre sí:
// «24 cajas · 6 botellas» es verdad; «30» no lo es.
import { unidadComparable } from "./precio-referencia.js";

const ENVASES = {
  caja: "caja", cajas: "caja", caj: "caja", cj: "caja", cja: "caja", caixa: "caja", caixes: "caja",
  barril: "barril", barriles: "barril", brl: "barril",
  botella: "botella", botellas: "botella", ampolla: "botella", ampolles: "botella",
  lata: "lata", latas: "lata", llauna: "lata", garrafa: "garrafa", garrafas: "garrafa",
  fardo: "fardo", fardos: "fardo", paquete: "paquete", paquetes: "paquete", pack: "pack", packs: "pack",
  bolsa: "bolsa", bolsas: "bolsa", docena: "docena", docenas: "docena", dotzena: "docena",
  cubo: "cubo", cubos: "cubo", rollo: "rollo", rollos: "rollo", bote: "bote", botes: "bote",
};

/** La medida con la que se cuenta una compra, o null si no se sabe cuál es. */
export function medidaDeCompra(valor) {
  const u = String(valor ?? "").trim().toLowerCase().replace(/\.$/, "");
  return unidadComparable(u) || ENVASES[u] || null;
}

const red3 = (x) => Math.round(x * 1000) / 1000;

/**
 * Suma cada medida por su lado. `lecturas`: [{unidad, cantidad, dudosa}].
 * Lo que no trae medida conocida sale con `unidad: null` y su nombre original en `sinMedida`:
 * se enseña, pero no se mezcla con lo demás. Una línea sin cantidad se cuenta, no vale cero.
 */
export function cantidadesDeCompra(lecturas = []) {
  const porMedida = new Map();
  for (const l of lecturas || []) {
    const unidad = medidaDeCompra(l.unidad);
    const clave = unidad || "?" + String(l.unidad ?? "").trim().toLowerCase();
    if (!porMedida.has(clave)) porMedida.set(clave, { unidad, escrita: unidad ? null : String(l.unidad ?? "").trim() || null, cantidad: 0, veces: 0, sinCantidad: 0, dudosas: 0 });
    const m = porMedida.get(clave), c = l.cantidad == null || l.cantidad === "" ? null : Number(l.cantidad);
    m.veces += 1;
    if (c == null || !Number.isFinite(c)) m.sinCantidad += 1; else m.cantidad = red3(m.cantidad + c);
    if (l.dudosa) m.dudosas += 1;
  }
  return ordenar([...porMedida.values()]);
}

const ordenar = (lista) => lista.sort((a, b) => (a.unidad ? 0 : 1) - (b.unidad ? 0 : 1) || b.veces - a.veces ||
  String(a.unidad || a.escrita || "").localeCompare(String(b.unidad || b.escrita || "")));

/** Las cantidades de varios locales, ya sumadas en cada uno. */
export function fusionarCantidades(listas = []) {
  const junto = new Map();
  for (const m of listas.flat()) {
    if (!m) continue;
    const clave = m.unidad || "?" + (m.escrita || "").toLowerCase(), a = junto.get(clave);
    if (!a) { junto.set(clave, { ...m }); continue; }
    a.cantidad = red3(a.cantidad + m.cantidad);
    for (const k of ["veces", "sinCantidad", "dudosas"]) a[k] += m[k];
  }
  return ordenar([...junto.values()]);
}

/** Los euros de un producto, separando lo que aún no tiene factura. */
export function importesDeCompra(compras = []) {
  const suma = (f) => Math.round(compras.filter(f).reduce((s, c) => s + (Number(c.importe) || 0), 0) * 100) / 100;
  return {
    importe: suma(() => true),
    importeAlbaranes: suma((c) => c.tipo === "albaran"),
    albaranes: new Set(compras.filter((c) => c.tipo === "albaran").map((c) => c.factura_id)).size,
    sinImporte: compras.filter((c) => c.importe == null).length,
  };
}
