// El recuento (28 dic 2026, pedido de Uriel). PURO.
//
// Un solo recuento por local, con los ~30 productos en los que se va el dinero, hecho en el móvil andando por el local. De ahí sale
// todo: qué pedir, qué se ha gastado de más y el inventario del mes.
//
// Reglas de la casa:
//   · la lista sale de las facturas, no se escribe;
//   · cada producto se cuenta en la unidad en la que se compra (si se compra por cajas, cajas y sueltas): así se puede comparar;
//   · lo que no se sabe seguro no se dice: sin compras claras no se propone cuánto pedir ni se calcula el gasto;
//   · nada de precios para el encargado (eso lo quita la ruta).
import { medidaDeCompra } from "../facturas/cantidades-compra.js";
import { lineaFiable, alMes } from "../facturas/precios-compra.js";

export const CUANTOS = 30, DIAS_LISTA = 90, MARGEN = 1.25;
/** Compras que no están en ninguna estantería: envases que van y vienen, alquileres, servicios. */
const NO_SE_CUENTA = /\b(vacios?|euronorma|tanqueta|envas\w*|alquiler|lloguer|lloger|ventas mes|cargo servicio|portes?|transportes?|servicios?|deposito|fianza|botellas? carbonico)\b/i;
const plano = (s) => String(s || "").normalize("NFD").replace(/\p{M}/gu, "");
const red = (x, d = 3) => Math.round(x * 10 ** d) / 10 ** d;
const dia = (iso) => Date.parse(String(iso).slice(0, 10) + "T12:00:00Z") / 86400000;
export const sumaDias = (iso, n) => new Date(Date.parse(iso + "T12:00:00Z") + n * 86400000).toISOString().slice(0, 10);
const agrupar = (l, k) => { const m = new Map(); for (const x of l) { const c = k(x); if (!m.has(c)) m.set(c, []); m.get(c).push(x); } return m; };

const PLURAL = { ud: "unidades", caja: "cajas", botella: "botellas", lata: "latas", bolsa: "bolsas", barril: "barriles", docena: "docenas", kg: "kilos", l: "litros", garrafa: "garrafas", bote: "botes", cubo: "cubos", pack: "packs", paquete: "paquetes", fardo: "fardos", rollo: "rollos" };
const SINGULAR = { ud: "unidad", kg: "kilo", l: "litro" };
export const plural = (m) => PLURAL[m] || String(m || "");
export const singular = (m) => SINGULAR[m] || String(m || "");
/** De «cajas», «kilos»… (lo que guarda el producto) a la medida con la que se comparan las compras. */
export const medidaBase = (u) => medidaDeCompra(u) || Object.keys(PLURAL).find((k) => PLURAL[k] === u) || null;

/** Cuántos vienen en la caja, según el propio nombre: «C24», «R30», «C/6», «35ud», «65 UD.», «2UND», «40 U.». */
export function cuantosTrae(nombre) {
  const s = plano(nombre).toLowerCase();
  const m = /\b[cr]\s?\/?\s?(\d{1,3})\b(?!\s*(?:kg|gr?|cl|ml|l)\b)/.exec(s) || /\b(\d{1,3})\s*u(?:ds?|nds?|nid(?:ades)?)?\b\.?/.exec(s);
  const n = m ? Number(m[1]) : 0;
  return n >= 2 && n <= 400 ? n : null;
}
/**
 * Cómo se cuenta: { g: {n, v}, p: {n, v} } — grande y pequeña, y cuánto vale cada una en la unidad en la que se compra. null = solo esa unidad.
 * Una caja de 24 latas comprada por cajas: caja = 1, suelta = 1/24. Unas cápsulas compradas por unidades en cajas de 150: caja = 150, suelta = 1;
 * esto último solo si TODAS las compras son cajas enteras, porque el número del nombre también puede ser otra cosa.
 */
export function comoContar(nombre, medida, cantidades = []) {
  const n = cuantosTrae(nombre);
  if (medida === "docena") return { g: { n: "docenas", v: 1 }, p: { n: "sueltos", v: red(1 / 12, 6) } };
  if (!n) return null;
  if (medida === "caja") return { g: { n: "cajas", v: 1 }, p: { n: "sueltas", v: red(1 / n, 6) } };
  if (medida === "ud" && cantidades.length && cantidades.every((c) => c >= n && Math.abs(c / n - Math.round(c / n)) < 1e-6)) return { g: { n: "cajas", v: n }, p: { n: "sueltas", v: 1 } };
  return null;
}
/** Lo que una persona puede decir al corregirlo. Devuelve el objeto limpio, null (una sola unidad) o undefined si no vale. */
export function sanearContar(c) {
  if (c == null) return null;
  const lado = (x) => { const n = String(x?.n || "").trim().slice(0, 16), v = Number(x?.v); return n && v > 0 && v <= 100000 ? { n, v: red(v, 6) } : null; };
  const g = lado(c.g), p = lado(c.p);
  return g && p && g.v > p.v ? { g, p } : undefined;
}

const seCuenta = (l) => !NO_SE_CUENTA.test(plano(l.nombre));
const fiable = (l) => lineaFiable(l) && seCuenta(l);
/** Para sumar cantidades vale también el albarán sin precios; si los trae, tienen que cuadrar. */
const cantidadFiable = (l) => (Number(l.importe) > 0 || Number(l.precio) > 0 ? lineaFiable(l) : !l.dudosa && Number(l.cantidad) > 0 && !!l.clave);
/** Lo que cuenta como dinero: la factura, no también sus albaranes. */
export const contables = (lineas) => { const hay = new Set(lineas.filter((l) => !l.de).map((l) => l.factura_id)); return lineas.filter((l) => !l.de || !hay.has(l.de)); };

/**
 * La lista: lo que más dinero mueve en este local en los últimos tres meses y se compra de verdad a menudo.
 * Lo comprado una o dos veces solo entra si va a peso, a litros o por botellas (un jamón al mes sí; un tostador, no).
 */
export function proponerLista(lineas, { hoy, cuantos = CUANTOS } = {}) {
  const desde = sumaDias(hoy, -DIAS_LISTA), buenas = contables(lineas).filter((l) => l.fecha <= hoy && l.fecha >= desde && fiable(l));
  const total = buenas.reduce((s, l) => s + Number(l.importe), 0), prod = [];
  for (const [clave, todas] of agrupar(buenas, (l) => l.clave)) {
    // Si se ha comprado con dos medidas distintas, manda la que más se usa.
    const [medida, compras] = [...agrupar(todas, (l) => medidaDeCompra(l.unidad) || "?")].sort((a, b) => b[1].length - a[1].length)[0];
    if (medida === "?") continue;
    const ult = [...compras].sort((a, b) => b.fecha.localeCompare(a.fecha))[0], fechas = new Set(compras.map((l) => l.fecha)).size;
    if (fechas < 3 && !["kg", "l", "botella"].includes(medida)) continue;
    prod.push({ clave, nombre: ult.nombre, proveedor: ult.proveedor, medida, importe: red(todas.reduce((s, l) => s + Number(l.importe), 0), 2), veces: fechas, ultima: ult.fecha, contar: comoContar(ult.nombre, medida, compras.map((l) => Number(l.cantidad))) });
  }
  prod.sort((a, b) => b.importe - a.importe);
  const lista = prod.slice(0, cuantos), suma = lista.reduce((s, p) => s + p.importe, 0);
  return { lista, otros: prod.slice(cuantos, cuantos + 60), parte: total ? Math.round(suma / total * 100) : 0 };
}

/** Las compras de un producto de la lista, en su unidad. `raras` = líneas suyas que no se pueden sumar (otra unidad, lectura dudosa). */
function comprasDe(p, lineas) {
  const base = medidaBase(p.unidad), mias = lineas.filter((l) => l.clave === p.clave);
  const ok = mias.filter((l) => cantidadFiable(l) && medidaDeCompra(l.unidad) === base);
  return { ok: ok.map((l) => ({ ...l, cantidad: Number(l.cantidad), importe: Number(l.importe) })), raras: mias.filter((l) => !ok.includes(l) && Number(l.cantidad) !== 0) };
}

/**
 * Las compras con la fecha en la que ENTRÓ el género. La factura del mes lleva fecha del último día y trae las entregas de todo el mes:
 * si tenemos sus albaranes y suman lo mismo, valen los albaranes; si no cuadran, ese producto queda `incierto` en ese tramo.
 * Un documento: { id, tipo, fecha, de } — `de` es la factura que recoge ese albarán o tique.
 */
export function entradas(lineas) {
  const out = [], inciertos = [];
  for (const [clave, l] of agrupar(lineas, (x) => x.clave)) {
    const hijos = agrupar(l.filter((x) => x.de), (x) => x.de), propias = l.filter((x) => !x.de), facturas = agrupar(propias, (x) => x.factura_id);
    for (const [id, suyas] of facturas) {
      const alb = hijos.get(id) || []; hijos.delete(id);
      const suma = (v) => v.reduce((s, x) => s + Number(x.cantidad || 0), 0), a = suma(alb), f = suma(suyas), fecha = suyas[0].fecha;
      if (alb.length && Math.abs(a - f) <= Math.max(0.01, Math.abs(f) * 0.01)) { out.push(...alb); continue; }
      out.push(...suyas);
      const finDeMes = sumaDias(fecha, 1).slice(8, 10) === "01";
      if (alb.length || (suyas[0].tipo !== "albaran" && finDeMes)) inciertos.push({ clave, desde: fecha.slice(0, 7) + "-01", hasta: fecha });
    }
    // Albaranes cuya factura no trae este producto: la entrega está escrita, pero no se cobró. Vale la entrega.
    for (const alb of hijos.values()) out.push(...alb);
  }
  return { lineas: out, inciertos };
}

/** Lo que se gasta a la semana, por lo que se compra. null si no hay compras bastantes para decirlo. */
export function gastoSemanal(p, lineas, hoy) {
  const { ok } = comprasDe(p, lineas.filter((l) => l.fecha <= hoy));
  if (new Set(ok.map((l) => l.fecha)).size < 3) return null;
  const mes = alMes(ok, hoy);
  return mes > 0 ? mes / 4.345 : null;
}

/** Hacia arriba, a lo que se puede pedir: cajas, barriles o botellas enteras; si se compra por unidades en cajas, cajas enteras. */
export function redondearPedido(cant, contar, medida) {
  if (!(cant > 0)) return 0;
  const paso = contar && contar.g.v > 1 && medida === "ud" ? contar.g.v : 1;
  return red(Math.ceil(cant / paso - 0.05) * paso);
}

/**
 * Qué pedir. Lo necesario es lo que se gasta en `dias` más un cuarto por si acaso, o el tope que alguien haya puesto a mano.
 * `pedidos`: lo ya pedido y no recibido, para no pedirlo dos veces.
 */
export function quePedir(productos, contado, lineas, { hoy, dias = 7, pedidos = {} } = {}) {
  return productos.map((p) => {
    const hay = contado[p.id]; if (hay == null) return null;
    const medida = medidaBase(p.unidad), semana = gastoSemanal(p, lineas, hoy), fijo = Number(p.stock_objetivo) > 0 ? Number(p.stock_objetivo) : null;
    const necesario = fijo ?? (semana == null ? null : semana * dias / 7 * MARGEN), camino = Number(pedidos[p.id]) || 0;
    if (necesario == null) return { id: p.id, hay, necesario: null, pedir: null, camino };
    return { id: p.id, hay, necesario: red(necesario, 2), pedir: Math.max(0, redondearPedido(necesario - hay - camino, p.contar, medida)), camino };
  }).filter(Boolean);
}

/**
 * Qué se ha gastado entre dos recuentos y si es lo normal para lo que se ha vendido.
 * gastado = lo que había + lo que entró − lo que hay. Lo normal = lo comprado por cada euro vendido en los dos meses enteros anteriores.
 * `falta`: sale negativo, así que hay una entrega sin su papel. `null`: no se puede decir.
 */
export function queSeHaGastado(productos, antes, ahora, lineas, { ventas, ventasBase, hoy }) {
  const { lineas: entra, inciertos } = entradas(lineas), dentro = (f) => f > antes.corte && f <= ahora.corte, dias = dia(ahora.corte) - dia(antes.corte);
  return productos.map((p) => {
    const a = antes.contado[p.id], b = ahora.contado[p.id]; if (a == null || b == null || dias < 1) return null;
    if (inciertos.some((i) => i.clave === p.clave && i.hasta > antes.corte && i.desde <= ahora.corte)) return null;
    const { ok, raras } = comprasDe(p, entra); if (raras.some((l) => dentro(l.fecha))) return null;
    const entrado = ok.filter((l) => dentro(l.fecha)).reduce((s, l) => s + l.cantidad, 0), gastado = red(a + entrado - b);
    const ult = ok.filter((l) => l.importe > 0).sort((x, y) => y.fecha.localeCompare(x.fecha))[0], precio = ult ? ult.importe / ult.cantidad : null;
    const f = { id: p.id, antes: a, entrado: red(entrado), ahora: b, gastado, precio };
    if (gastado < -Math.max(0.05, a * 0.03)) return { ...f, falta: true };
    const mes = new Set(ok.map((l) => l.fecha)).size >= 3 ? alMes(ok, hoy) : 0;
    if (!(mes > 0) || !(ventas > 0) || !(ventasBase > 0)) return f;
    const normal = mes / ventasBase * ventas, demas = gastado - normal;
    return { ...f, normal: red(normal, 2), demas: red(demas, 2), eurosDemas: precio == null ? null : red(demas * precio, 2) };
  }).filter(Boolean);
}
/** De todo lo que se ha gastado de más, lo que merece mirarse: una unidad entera, más de un 20 % y de 15 €. Una semana suelta baila. */
export const llamaLaAtencion = (l) => l.filter((x) => x.demas >= 1 && x.demas / x.normal > 0.2 && x.eurosDemas >= 15).sort((a, b) => b.eurosDemas - a.eurosDemas).slice(0, 5);

/** ¿Un número que no puede ser? Se pregunta una vez antes de seguir; no se impide. */
export function numeroRaro(valor, ultimo, semana) {
  if (!(valor > 0)) return false;
  const tope = Math.max(ultimo > 0 ? ultimo * 4 : 0, semana > 0 ? semana * 8 : 0);
  return tope > 0 && valor > Math.max(tope, 3);
}

/**
 * Los sitios de un local, en el orden en que se recorren: «Barra», «Congelador 1», «Congelador 2»… Los pone cada local.
 * Devuelve { sitios: [{ id, nombre }] } (id = null si es nuevo) o { error }.
 */
export function sanearSitios(lista, existentes = []) {
  const ids = new Set(existentes.map((s) => s.id)), vistos = new Set(), usados = new Set(), sitios = [];
  if (!Array.isArray(lista) || !lista.length) return { error: "Pon al menos un sitio." };
  if (lista.length > 25) return { error: "Son demasiados sitios." };
  for (const x of lista) {
    const nombre = String(x?.nombre || "").replace(/\s+/g, " ").trim().slice(0, 30), k = plano(nombre).toLowerCase(), id = ids.has(Number(x?.id)) ? Number(x.id) : null;
    if (!nombre) return { error: "Hay un sitio sin nombre." };
    if (vistos.has(k) || (id && usados.has(id))) return { error: `«${nombre}» está dos veces.` };
    vistos.add(k); if (id) usados.add(id); sitios.push({ id, nombre });
  }
  return { sitios };
}
/** Lo contado en cada sitio, sumado por producto. Si en alguno se saltó, no se sabe cuánto hay: ese producto no cuenta. */
export function sumarSitios(lineas) {
  const m = new Map(); for (const l of lineas) m.set(l.producto_id, l.saltado || l.cantidad == null || m.get(l.producto_id) === null ? null : (m.get(l.producto_id) || 0) + l.cantidad);
  return Object.fromEntries([...m].filter(([, v]) => v !== null).map(([k, v]) => [k, red(v)]));
}

/** De qué día es el recuento: contado por la mañana, es como quedó el día antes (lo de hoy aún no ha entrado ni se ha vendido). */
export const corteDe = (fecha, hora) => (Number(String(hora).slice(0, 2)) < 13 ? sumaDias(fecha, -1) : fecha);
/** A qué mes sirve de inventario final: el que se hace del 26 en adelante, o en los tres primeros días del siguiente. */
export function mesQueCierra(corte) {
  const d = Number(corte.slice(8, 10));
  return d >= 26 ? corte.slice(0, 7) : d <= 3 ? sumaDias(corte.slice(0, 7) + "-01", -1).slice(0, 7) : null;
}

const n2 = (x) => String(red(x, 2)).replace(".", ",");
/** «4 cajas y 6 sueltas» · «2,5 barriles». */
export function enPalabras(cant, contar, unidad) {
  const m = medidaBase(unidad), uno = (n, x) => (Number(x) === 1 ? (singular(m) !== "" && n === plural(m) ? singular(m) : n.replace(/es$/, (s) => (/(barril|unidad)es$/.test(n) ? "" : s)).replace(/s$/, "")) : n);
  if (cant == null) return "";
  if (!contar) return `${n2(cant)} ${uno(plural(m) || unidad || "", cant)}`;
  let g = Math.floor(cant / contar.g.v + 1e-6), p = red((cant - g * contar.g.v) / contar.p.v, 1);
  if (Math.abs(p - Math.round(p)) < 0.06) p = Math.round(p);
  if (p * contar.p.v >= contar.g.v - 1e-6) { g += 1; p = 0; }
  const partes = [g ? `${n2(g)} ${uno(contar.g.n, g)}` : "", p ? `${n2(p)} ${uno(contar.p.n, p)}` : ""].filter(Boolean);
  return partes.join(" y ") || `0 ${contar.g.n}`;
}
/** El pedido, tal cual se le manda al proveedor. */
export function textoPedido({ local, lineas }) {
  return [`Hola, pedido para ${local}:`, "", ...lineas.map((l) => `- ${enPalabras(l.cantidad, l.contar, l.unidad)} · ${l.nombre}`), "", "Gracias."].join("\n");
}
