// Precios de compra (28 dic 2026, trabajo 6 de la auditoría). PURO: de las líneas ya leídas de las facturas saca
//   1. qué proveedor ha subido precios y cuánto cuesta al mes,
//   2. qué local paga más que otro al MISMO proveedor por lo mismo,
//   3. qué proveedor vende más barato el mismo producto.
// Regla de la casa: si un dato no es seguro, no se dice. Solo entran líneas en las que cantidad × precio da el importe, nunca se
// convierten cajas en unidades, un precio tiene que haberse mantenido antes de poder decir que ha subido, y un salto enorme se
// aparta como «puede estar mal leído» en vez de contarse. Dos nombres distintos no son el mismo producto hasta que alguien lo dice.
import { medidaDeCompra } from "./cantidades-compra.js";

export const SUBIDA_MIN = 3, SALTO_RARO = 40, DIAS = 90;
const IGUAL = 0.015; // un céntimo de redondeo no es otro precio
const NO_ES = /^\s*(portes?|transportes?|servicios?|logistica|punt[oe]? verd|punto verde|ibee|envas|c\.\s?c\.|deposito|fianza|descuento|abono)/i;
const plano = (s) => String(s || "").normalize("NFD").replace(/\p{M}/gu, "");
const mediana = (v) => { const a = [...v].sort((x, y) => x - y), m = a.length >> 1; return a.length % 2 ? a[m] : (a[m - 1] + a[m]) / 2; };
const parecido = (a, b) => Math.abs(a / b - 1) <= IGUAL;
const dia = (iso) => Date.parse(iso + "T12:00:00Z") / 86400000;
const pct1 = (x) => Math.round(x * 1000) / 10;
const e2 = (x) => Math.round(x * 100) / 100;
const distintas = (l) => new Set(l.map((x) => x.factura_id)).size;
const SUELTAS = new Set(["ud", "botella", "lata", "bote", "garrafa"]);

/** ¿Vale esta línea para comparar precios? Con la aritmética de la propia factura por delante. */
export function lineaFiable(l) {
  const p = Number(l.precio), leido = Number(l.precio_leido ?? l.precio), c = Number(l.cantidad), i = Number(l.importe);
  return !l.dudosa && p > 0 && c > 0 && i > 0 && Math.abs(i / c / leido - 1) <= 0.03 && /^\d{4}-\d{2}-\d{2}/.test(l.fecha || "")
    && !!l.clave && !!l.proveedor && !NO_ES.test(plano(l.nombre)) && !["servicio", "servicios"].includes(String(l.unidad || "").toLowerCase());
}
const agrupar = (lista, clave) => { const m = new Map(); for (const x of lista) { const k = clave(x); if (!m.has(k)) m.set(k, []); m.get(k).push(x); } return m; };

/**
 * Cuánto se compra al mes. Por MESES ENTEROS, no por «los últimos 90 días»: la factura mensual lleva fecha del día 30 y trae las
 * compras de todo el mes, así que una ventana que empezaba el 29 de septiembre se comía septiembre entero y salía de más.
 */
export function alMes(compras, hoy) {
  const por = new Map(); for (const x of compras) por.set(x.fecha.slice(0, 7), (por.get(x.fecha.slice(0, 7)) || 0) + x.cantidad);
  const atras = (n) => { const d = new Date(hoy.slice(0, 7) + "-15T12:00:00Z"); d.setUTCMonth(d.getUTCMonth() - n); return d.toISOString().slice(0, 7); };
  const primero = compras.map((x) => x.fecha).sort()[0].slice(0, 7), meses = [atras(1), atras(2)].filter((m) => m >= primero);
  if (meses.length) return meses.reduce((s, m) => s + (por.get(m) || 0), 0) / meses.length;
  return por.get(hoy.slice(0, 7)) || 0; // empezó este mes: lo que lleva, sin estirarlo
}
/** Un producto, un proveedor, un local: su precio de ahora, desde cuándo y cuánto se compra al mes. */
function serie(compras, hoy) {
  const l = [...compras].sort((a, b) => b.fecha.localeCompare(a.fecha) || b.factura_id - a.factura_id || b.linea_id - a.linea_id);
  const ahora = l[0].precio; let n = 0; while (n < l.length && parecido(l[n].precio, ahora)) n++;
  return { l, ahora, desde: l[n - 1].fecha, ultima: l[0].fecha, facturas: distintas(l.slice(0, n)), previas: l.slice(n, n + 8), alMes: alMes(compras, hoy) };
}
/** ¿Ha subido? null si no se puede asegurar. */
function subida(s, hoy, minimo) {
  const p = s.previas; if (distintas(p) < 2 || dia(hoy) - dia(s.desde) > DIAS) return null;
  const v = p.map((x) => x.precio), antes = mediana(v), quieto = Math.max(...v) / Math.min(...v) - 1 <= IGUAL;
  const pct = pct1(s.ahora / antes - 1);
  if (pct < minimo || (p.length < 3 && !quieto)) return null;
  if (v.filter((x) => x >= s.ahora * (1 - IGUAL)).length / v.length > 0.2) return null; // ya se había pagado a eso: va y viene
  if (s.facturas < 2 && !(quieto && distintas(p) >= 3)) return null;                      // una sola compra solo vale si antes no se movía
  return { antes, pct };
}

export function mirarPrecios(lineas, { hoy, umbrales = new Map(), vistos = new Map(), parejas = [] } = {}) {
  const validas = lineas.filter(lineaFiable).map((l) => ({ ...l, precio: Number(l.precio), cantidad: Number(l.cantidad), fecha: l.fecha.slice(0, 10), medida: medidaDeCompra(l.unidad) || "?" + String(l.unidad || "").trim().toLowerCase() }))
    .filter((l) => l.fecha <= hoy);
  const subidas = [], raras = [], locales = [], productos = [];
  for (const [id, compras] of agrupar(validas, (l) => JSON.stringify([l.proveedor, l.clave, l.medida]))) {
    const { proveedor, clave, medida } = compras[0], nombre = [...compras].sort((a, b) => b.fecha.localeCompare(a.fecha))[0].nombre;
    const base = { id, proveedor, clave, nombre, unidad: medida.replace(/^\?/, "") };
    const series = [...agrupar(compras, (l) => l.local)].map(([local, l]) => ({ local, ...serie(l, hoy) }));
    const reciente = [...series].sort((a, b) => b.ultima.localeCompare(a.ultima))[0];
    productos.push({ ...base, medida, series, precio: reciente.ahora, ultima: reciente.ultima, alMes: series.reduce((s, x) => s + x.alMes, 0) });

    // 1. Subidas. Cada local se mira con su propio precio: mezclarlos haría de «Lloret paga más» una subida.
    const minimo = Math.max(1, umbrales.get(clave) ?? SUBIDA_MIN), arriba = series.map((s) => ({ ...s, ...subida(s, hoy, minimo) })).filter((s) => s.pct);
    if (arriba.length) {
      const r = arriba.sort((a, b) => b.alMes - a.alMes || b.pct - a.pct)[0];
      const f = { ...base, antes: r.antes, ahora: r.ahora, pct: r.pct, desde: arriba.map((x) => x.desde).sort()[0], locales: arriba.map((x) => x.local), factura_id: r.l[0].factura_id };
      if (r.pct > SALTO_RARO) raras.push(f);
      else if (!(vistos.get(id) >= r.ahora * (1 - IGUAL))) subidas.push({ ...f, alMes: arriba.filter((x) => x.pct <= SALTO_RARO).reduce((s, x) => s + (x.ahora - x.antes) * x.alMes, 0) });
    }
    // 2. Entre locales. Los dos precios tienen que haber convivido: si uno compró antes de la subida, no es que pague menos.
    const vivos = series.filter((s) => dia(hoy) - dia(s.ultima) <= 60).sort((a, b) => a.ahora - b.ahora);
    for (const barato of vivos) {
      const caros = vivos.filter((s) => { const d = pct1(s.ahora / barato.ahora - 1); return d >= SUBIDA_MIN && d <= SALTO_RARO && s.facturas + barato.facturas >= 3 && barato.ultima >= s.desde && s.ultima >= barato.desde; });
      if (!caros.length) continue;
      locales.push({ ...base, barato: { local: barato.local, precio: barato.ahora }, caros: caros.map((s) => ({ local: s.local, precio: s.ahora })), alMes: caros.reduce((t, s) => t + (s.ahora - barato.ahora) * s.alMes, 0) });
      break;
    }
  }

  // 3. Entre proveedores: el mismo producto del diccionario, el mismo nombre exacto o una pareja que alguien ha confirmado.
  const padre = new Map(), raiz = (k) => { while (padre.has(k)) k = padre.get(k); return k; };
  const contestada = new Set();
  for (const p of parejas) { if (p.igual == null) continue; contestada.add([p.a, p.b].sort().join("\n")); if (p.igual) { const a = raiz(p.a), b = raiz(p.b); if (a !== b) padre.set(a, b); } }
  const vivos = productos.filter((p) => dia(hoy) - dia(p.ultima) <= 75), suelta = (m) => (SUELTAS.has(m) ? "ud" : m);
  const proveedores = [];
  for (const grupo of agrupar(vivos.filter((p) => !p.medida.startsWith("?")), (p) => raiz(p.clave) + "\n" + suelta(p.medida)).values()) {
    const uno = [...agrupar(grupo, (p) => p.proveedor).values()].map((l) => l.sort((a, b) => b.ultima.localeCompare(a.ultima))[0]).sort((a, b) => a.precio - b.precio);
    if (uno.length < 2) continue;
    const barato = uno[0], caros = uno.slice(1).filter((p) => Math.abs(dia(p.ultima) - dia(barato.ultima)) <= 31 && pct1(p.precio / barato.precio - 1) >= 2 && p.precio / barato.precio - 1 <= 0.6);
    if (!caros.length) continue;
    // El barato se compró antes de que el otro subiera: puede haber subido también y no lo sabemos.
    const viejo = caros.every((c) => barato.ultima < c.series.map((s) => s.desde).sort().at(-1));
    proveedores.push({ nombre: caros[0].nombre, unidad: barato.unidad, sinConfirmar: viejo, barato: { proveedor: barato.proveedor, precio: barato.precio, ultima: barato.ultima, nombre: barato.nombre },
      caros: caros.map((c) => ({ proveedor: c.proveedor, precio: c.precio, ultima: c.ultima })), alMes: caros.reduce((t, c) => t + (c.precio - barato.precio) * c.alMes, 0) });
  }
  const mas = (a, b) => b.alMes - a.alMes;
  const porProveedor = [...agrupar(subidas, (s) => s.proveedor)].map(([proveedor, l]) => ({ proveedor, productos: l.sort(mas), alMes: l.reduce((t, x) => t + x.alMes, 0), desde: l.map((x) => x.desde).sort().at(-1) })).sort(mas);
  const cent = (x) => ({ ...x, alMes: e2(x.alMes) });
  return { subidas: porProveedor.map((p) => ({ ...cent(p), productos: p.productos.map(cent) })), raras, locales: locales.sort(mas).map(cent), proveedores: proveedores.sort(mas).map(cent),
    dudas: posiblesIguales(vivos.map((p) => ({ ...p, grupo: raiz(p.clave) })), contestada) };
}

const VACIAS = new Set("de del la el los con sin sr ret amb extra kg kgs ud uds und unid caja gr grs cl lt extra i y a en".split(" "));
const palabras = (s) => [...new Set(plano(s).toLowerCase().replace(/(\d)([a-z])/g, "$1 $2").replace(/([a-z])(\d)/g, "$1 $2").split(/[^a-z]+/).filter((t) => t.length > 1 && !VACIAS.has(t)))];
/** El formato que dice el nombre: «1/3» y «33cl» son 33; «C24», «24u» y «R30» son cuántos vienen. Si los dos lo dicen y no coincide, no es lo mismo. */
export function formato(nombre) {
  const s = plano(nombre).toLowerCase().replace(/(\d),(\d)/g, "$1.$2");
  const cl = /(\d+(?:\.\d+)?)\s*cl\b/.exec(s), ml = /(\d+)\s*ml\b/.exec(s), l = /(\d+(?:\.\d+)?)\s*(?:l|lt|litros?)\b/.exec(s);
  const n = /\b[crb]-?(\d{2})\b/.exec(s) || /\b(\d{2,3})\s*u(?:ds?|nid)?\b/.exec(s);
  return { medida: /\b1\/3\b/.test(s) ? 33 : /\b1\/5\b/.test(s) ? 20 : cl ? Number(cl[1]) : ml ? Number(ml[1]) / 10 : l ? Number(l[1]) * 100 : /\b1\.5\b/.test(s) ? 150 : null, cuantos: n ? Number(n[1]) : null };
}
const choca = (a, b) => a != null && b != null && a !== b;
/** Pares que PARECEN lo mismo en dos proveedores. Solo se pregunta: aquí no se une nada. */
export function posiblesIguales(productos, contestada = new Set()) {
  const l = productos.filter((p) => !p.medida.startsWith("?")).map((p) => ({ ...p, t: palabras(p.nombre), f: formato(p.nombre) })).filter((p) => p.t.some((t) => t.length >= 4)), r = [];
  for (let i = 0; i < l.length; i++) for (let j = i + 1; j < l.length; j++) {
    const a = l[i], b = l[j];
    if (a.proveedor === b.proveedor || a.grupo === b.grupo || (SUELTAS.has(a.medida) ? "ud" : a.medida) !== (SUELTAS.has(b.medida) ? "ud" : b.medida)) continue;
    const [corto, largo] = a.t.length <= b.t.length ? [a.t, b.t] : [b.t, a.t];
    if (!corto.every((t) => largo.includes(t)) || corto.length / largo.length < 0.5 || !corto.some((t) => t.length >= 4)) continue;
    if (choca(a.f.medida, b.f.medida) || choca(a.f.cuantos, b.f.cuantos)) continue;
    const d = Math.max(a.precio, b.precio) / Math.min(a.precio, b.precio) - 1;
    if (d < 0.02 || d > 0.5 || contestada.has([a.clave, b.clave].sort().join("\n"))) continue;
    const barato = a.precio <= b.precio ? a : b, caro = barato === a ? b : a;
    r.push({ a: barato, b: caro, igualdad: corto.length / largo.length, alMes: (caro.precio - barato.precio) * caro.alMes });
  }
  const c = (p) => ({ clave: p.clave, nombre: p.nombre, proveedor: p.proveedor, precio: p.precio, unidad: p.unidad });
  return r.sort((x, y) => y.igualdad * y.alMes - x.igualdad * x.alMes).map((x) => ({ a: c(x.a), b: c(x.b), alMes: e2(x.alMes) }));
}
