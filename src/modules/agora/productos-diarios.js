// QUÉ SE VENDE, EN UNIDADES Y EN EUROS (Uriel, dic 2026).
//
// Hasta ahora el detalle por producto se pedía al TPV en el momento: solo contestaban Blanes y
// Lloret, no se guardaba y no se podía comparar. Aquí se lee cada jornada CERRADA de la API de
// integración —la misma y con la misma clave que «la reserva y su mesa»— y se guarda.
//
// SOLO SE LEE de Ágora:  GET /api/export/?business-day=AAAA-MM-DD&filter=Invoices
//
// REGLAS:
//  · El total de la jornada se guarda aparte del detalle. Si las líneas no suman la caja, la
//    diferencia se enseña («sin detalle»); nunca se reparte a ojo.
//  · Solo se comparan locales que tienen los DOS periodos completos. Uno a medias no baja: falta.
//  · Un día que no se ha podido leer se dice. No es un día sin ventas.
import { normHost } from "../../integrations/agora/registry.js";
import { horaAgora } from "../reservas/mesas.js";

export const PRODUCTOS_SCHEMA = `
CREATE TABLE IF NOT EXISTS ventas_producto (
 local TEXT NOT NULL,
 dia TEXT NOT NULL,
 hora SMALLINT NOT NULL,
 producto TEXT NOT NULL,
 formato TEXT NOT NULL DEFAULT '',
 familia TEXT NOT NULL DEFAULT '',
 uds NUMERIC(14,3) NOT NULL,
 centimos BIGINT NOT NULL,
 PRIMARY KEY (local, dia, hora, producto, formato)
);
CREATE TABLE IF NOT EXISTS ventas_producto_dias (
 local TEXT NOT NULL,
 dia TEXT NOT NULL,
 estado TEXT NOT NULL,
 facturas INTEGER NOT NULL DEFAULT 0,
 total_centimos BIGINT NOT NULL DEFAULT 0,
 detalle_centimos BIGINT NOT NULL DEFAULT 0,
 intentos INTEGER NOT NULL DEFAULT 1,
 leido_en TIMESTAMPTZ NOT NULL DEFAULT NOW(),
 PRIMARY KEY (local, dia)
);`;

export const MAX_INTENTOS = 3;
export const SIN_HORA = -1;
const FECHA = /^\d{4}-\d{2}-\d{2}$/;
const txt = (v) => (v == null ? "" : String(v).replace(/\s+/g, " ").trim());
const cent = (v) => { if (v == null || v === "") return null; const n = Math.round(Number(v) * 100); return Number.isSafeInteger(n) ? n : null; };
const anulada = (f) => f.Canceled === true || f.Cancelled === true || !!f.CancellationDate
  || ["cancelled", "canceled", "voided"].includes(txt(f.Status).toLowerCase());
export const sumaDias = (iso, n) => new Date(Date.parse(iso + "T12:00:00Z") + n * 86400000).toISOString().slice(0, 10);
const diasEntre = (a, b) => Math.round((Date.parse(b + "T12:00:00Z") - Date.parse(a + "T12:00:00Z")) / 86400000);

/** Las facturas de una jornada → filas por hora y producto, y el total de caja. null si no es lo esperado. */
export function leerJornada(json) {
  const l = Array.isArray(json) ? json : json?.Invoices;
  if (!Array.isArray(l)) return null;
  const por = new Map();
  let facturas = 0, total = 0;
  for (const f of l) {
    if (!f || typeof f !== "object" || anulada(f)) continue;
    const bruto = cent(f.Totals?.GrossAmount);
    // Una devolución resta. Unas versiones la mandan en negativo y otras en positivo.
    const devuelve = !!f.RelatedInvoice || /refund/i.test(txt(f.DocumentType));
    const signo = devuelve && !(bruto < 0) ? -1 : 1;
    if (!devuelve) facturas += 1;
    let suma = 0;
    for (const it of Array.isArray(f.InvoiceItems) ? f.InvoiceItems : []) {
      suma += cent(it?.Totals?.GrossAmount) || 0;
      for (const x of Array.isArray(it?.Lines) ? it.Lines : []) {
        const producto = txt(x?.ProductName).slice(0, 120), q = Number(x?.Quantity), c = cent(x?.TotalAmount) || 0;
        if (!producto || !Number.isFinite(q)) continue;
        const cuando = horaAgora(x.CreationDate) || horaAgora(f.Date), hora = cuando ? Number(cuando.slice(11, 13)) : SIN_HORA;
        const formato = txt(x.SaleFormatName).slice(0, 60), k = JSON.stringify([hora, producto, formato]);
        const y = por.get(k) || { hora, producto, formato, familia: "", uds: 0, centimos: 0 };
        y.uds = Math.round((y.uds + signo * q) * 1000) / 1000;
        y.centimos += signo * c;
        y.familia = txt(x.FamilyName).slice(0, 80) || y.familia;
        por.set(k, y);
      }
    }
    total += signo * (bruto ?? suma);
  }
  const filas = [...por.values()].filter((x) => x.uds !== 0 || x.centimos !== 0);
  return { filas, facturas, total, detalle: filas.reduce((s, x) => s + x.centimos, 0) };
}

const llano = (s) => txt(s).toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");
/**
 * El mismo producto en dos locales: «Copa Cervesa» y «Cervesa Copa». Se juntan por sus palabras,
 * sin orden, acentos ni mayúsculas. Lo que se llama distinto NO se junta: sería adivinar.
 */
export const claveProducto = (n) => llano(n).split(/[^a-z0-9]+/).filter(Boolean).sort().join(" ") || llano(n);
const FORMATO_MUDO = /^(|unidad|unitat|ud\.?|uds\.?|normal|estandar|standard|racion normal)$/;
const pegado = (s) => llano(s).replace(/[^a-z0-9]+/g, "");
const palabras = (s) => llano(s).split(/[^a-z0-9]+/).filter((w) => w.length >= 4);
/**
 * En Ágora el formato suele ser la variante con su nombre entero («BIKINI» → «BIKINI TRUFADO»): se enseña
 * esa, sin repetir. Si solo cambia un punto o un espacio, es el mismo producto. Y si el formato no nombra
 * al producto («Cerveza» → «Copa»), van los dos. Variantes distintas no se juntan nunca: sería adivinar.
 */
export function nombreProducto(producto, formato) {
  const p = txt(producto), f = txt(formato);
  if (FORMATO_MUDO.test(llano(f)) || pegado(p).includes(pegado(f))) return p;
  const de = new Set(palabras(p));
  return palabras(f).some((w) => de.has(w)) ? f : `${p} · ${f}`;
}

/** Con qué se compara. Un mes, contra los mismos días del mes; lo demás, a semanas enteras (sábado con sábado). */
export function periodoAnterior(desde, hasta, modo) {
  if (!FECHA.test(desde) || !FECHA.test(hasta) || desde > hasta) return null;
  const mes = desde.endsWith("-01") && desde.slice(0, 7) === hasta.slice(0, 7);
  if (mes) {
    let [a, m] = desde.split("-").map(Number);
    if (modo === "ano") a -= 1; else if (--m === 0) { m = 12; a -= 1; }
    const ultimo = (x, y) => new Date(Date.UTC(x, y, 0)).getUTCDate(), base = `${a}-${String(m).padStart(2, "0")}`;
    const dh = Number(hasta.slice(8)), entero = dh === ultimo(Number(desde.slice(0, 4)), Number(desde.slice(5, 7)));
    const fin = entero ? ultimo(a, m) : Math.min(dh, ultimo(a, m));
    return { desde: base + "-01", hasta: `${base}-${String(fin).padStart(2, "0")}` };
  }
  const n = modo === "ano" ? 364 : Math.ceil((diasEntre(desde, hasta) + 1) / 7) * 7;
  return { desde: sumaDias(desde, -n), hasta: sumaDias(hasta, -n) };
}

/** ¿Está entero ese periodo en ese local? `con` = días con venta en caja; `leidos` = días con detalle. */
export function cobertura(con, leidos) {
  const faltan = [...con].filter((d) => !leidos.has(d));
  return { dias: con.size, leidos: con.size - faltan.length, completo: con.size > 0 && !faltan.length };
}

/** En el TPV las familias llevan un número delante para ordenarlas («7# MENÚ»). En la pantalla estorba. */
export const nombreFamilia = (f) => { const t = txt(f).replace(/^\d+\s*#\s*/, "").toLowerCase(); return t ? t[0].toUpperCase() + t.slice(1) : ""; };

const n3 = (x) => Math.round(x * 1000) / 1000;
/**
 * @param ahora, antes  [{ local, producto, formato, familia, uds, centimos, dias }]
 * @param comparables   Set de locales con los dos periodos enteros
 */
export function resumirProductos({ ahora, antes, comparables }) {
  const limpias = (l) => l.map((f) => ({ ...f, familia: nombreFamilia(f.familia) }));
  ahora = limpias(ahora); antes = limpias(antes);
  const por = new Map(), familias = new Map();
  const fila = (f) => {
    const nombre = nombreProducto(f.producto, f.formato), k = claveProducto(nombre);
    let x = por.get(k);
    if (!x) por.set(k, x = { clave: k, nombre, familia: f.familia, uds: 0, c: 0, udsC: 0, cC: 0, udsA: 0, cA: 0, dias: 0, locales: {}, _n: new Map(), _f: new Map() });
    return x;
  };
  const familia = (n) => { const k = n || "Sin familia"; let x = familias.get(k); if (!x) familias.set(k, x = { nombre: k, uds: 0, c: 0, cC: 0, cA: 0 }); return x; };
  const voto = (m, k, q) => k && m.set(k, (m.get(k) || 0) + Math.abs(q));
  for (const f of ahora) {
    const x = fila(f), q = Number(f.uds), c = Number(f.centimos);
    x.uds += q; x.c += c; x.dias = Math.max(x.dias, Number(f.dias) || 0);
    const l = x.locales[f.local] ||= { uds: 0, c: 0 }; l.uds = n3(l.uds + q); l.c += c;
    voto(x._n, nombreProducto(f.producto, f.formato), q); voto(x._f, f.familia, q);
    const g = familia(f.familia); g.uds += q; g.c += c;
    if (comparables.has(f.local)) { x.udsC += q; x.cC += c; g.cC += c; }
  }
  for (const f of antes) {
    if (!comparables.has(f.local)) continue;
    const x = fila(f), q = Number(f.uds), c = Number(f.centimos);
    x.udsA += q; x.cA += c;
    if (!x._n.size) x.nombre = nombreProducto(f.producto, f.formato);
    const g = familia(f.familia); g.cA += c;
  }
  const mas = (m, si) => [...m.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] || si;
  const productos = [...por.values()].map(({ _n, _f, ...x }) => ({ ...x, nombre: mas(_n, x.nombre), familia: mas(_f, x.familia), uds: n3(x.uds), udsC: n3(x.udsC), udsA: n3(x.udsA) }))
    .sort((a, b) => b.c - a.c);
  return { productos, familias: [...familias.values()].map((g) => ({ ...g, uds: n3(g.uds) })).sort((a, b) => b.c - a.c) };
}

/** Cuántos días se leen de una vez. De madrugada se recupera lo atrasado; en pleno servicio, nada. */
export function tanda(hora) {
  if (hora >= 1 && hora < 8) return 8;
  if ((hora >= 13 && hora < 16) || (hora >= 20 || hora < 1)) return 0;
  return 3;
}
/** El último día que ya ha cerrado: a las 6 de la mañana, el de ayer. */
export const ultimaCerrada = (hoy, hora) => sumaDias(hoy, hora >= 6 ? -1 : -2);

export function crearProductosDiarios({ dbAll, dbGet, dbRun, configs, fetchFn = fetch, ahora = Date.now, reloj }) {
  let enCurso = null;
  const descanso = new Map();       // local → hasta cuándo no se le insiste (TPV apagado)

  /** Un TPV por local, con clave. El mismo TPV para dos locales mezclaría las ventas: fuera. */
  async function tpvs() {
    const todos = await configs(), veces = new Map(), salida = [];
    for (const c of todos) veces.set(normHost(c.host), (veces.get(normHost(c.host)) || 0) + 1);
    for (const c of todos) if (c.token && !c.localId && veces.get(normHost(c.host)) === 1) salida.push({ local: c.local, base: normHost(c.host), token: c.token });
    return salida;
  }
  async function pedir(t, dia) {
    const r = await fetchFn(`${t.base}/api/export/?business-day=${dia}&filter=Invoices`, { headers: { "Api-Token": t.token, Accept: "application/json" }, redirect: "error", signal: AbortSignal.timeout(30000) });
    if (!r.ok) throw new Error("agora_" + r.status);
    const j = leerJornada(await r.json());
    if (!j) throw new Error("respuesta_invalida");
    return j;
  }
  /** El día entero de una vez, en una sola sentencia: nunca queda medio día guardado. */
  async function guardar(local, dia, j, enCaja) {
    // Había venta en caja y el TPV no manda ni una factura: no es un día vacío, es que no la tiene.
    const estado = !j.facturas && enCaja > 0 ? "sin_detalle" : "ok";
    await dbRun(`WITH n AS (SELECT * FROM jsonb_to_recordset(?::jsonb) AS x(hora smallint, producto text, formato text, familia text, uds numeric, centimos bigint)),
        b AS (DELETE FROM ventas_producto v WHERE v.local = ? AND v.dia = ? AND NOT EXISTS (SELECT 1 FROM n WHERE n.hora = v.hora AND n.producto = v.producto AND n.formato = v.formato)),
        i AS (INSERT INTO ventas_producto (local, dia, hora, producto, formato, familia, uds, centimos) SELECT ?, ?, hora, producto, formato, familia, uds, centimos FROM n
          ON CONFLICT (local, dia, hora, producto, formato) DO UPDATE SET familia = excluded.familia, uds = excluded.uds, centimos = excluded.centimos)
      INSERT INTO ventas_producto_dias (local, dia, estado, facturas, total_centimos, detalle_centimos) VALUES (?, ?, ?, ?, ?, ?)
        ON CONFLICT (local, dia) DO UPDATE SET estado = excluded.estado, facturas = excluded.facturas, total_centimos = excluded.total_centimos,
          detalle_centimos = excluded.detalle_centimos, intentos = ventas_producto_dias.intentos + 1, leido_en = NOW()`,
    [JSON.stringify(j.filas), local, dia, local, dia, local, dia, estado, j.facturas, j.total, j.detalle]);
    return estado;
  }
  /** Qué días le faltan a un local, del más reciente al más antiguo. */
  const pendientes = (local, hasta, max) => dbAll(`SELECT v.dia, v.ventas::float8 AS ventas FROM ventas_diarias v
      LEFT JOIN ventas_producto_dias d ON d.local = v.local AND d.dia = v.dia
    WHERE v.local = ? AND v.dia <= ? AND v.ventas > 0 AND (d.dia IS NULL OR (d.estado <> 'ok' AND d.intentos < ${MAX_INTENTOS} AND d.leido_en < NOW() - INTERVAL '6 hours'))
    ORDER BY v.dia DESC LIMIT ?`, [local, hasta, max]);

  async function ronda() {
    const { hoy, hora } = reloj(), max = tanda(hora), hechos = {};
    if (!max) return hechos;
    // Cada TPV por su lado: uno lento no retrasa a los demás. Dentro de cada uno, de día en día.
    await Promise.all((await tpvs()).map(async (t) => {
      if ((descanso.get(t.local) || 0) > ahora()) return;
      try {
        for (const p of await pendientes(t.local, ultimaCerrada(hoy, hora), max)) {
          await guardar(t.local, p.dia, await pedir(t, p.dia), p.ventas);
          hechos[t.local] = (hechos[t.local] || 0) + 1;
        }
        descanso.delete(t.local);
      } catch (e) {
        descanso.set(t.local, ahora() + 30 * 60000);
        console.error("[productos]", t.local, e.message);
      }
    }));
    return hechos;
  }
  const pasada = () => (enCurso ||= ronda().finally(() => { enCurso = null; }));

  const agrupadas = (locales, p) => dbAll(`SELECT local, producto, formato, MAX(familia) AS familia, SUM(uds)::float8 AS uds, SUM(centimos)::float8 AS centimos, COUNT(DISTINCT dia)::int AS dias
    FROM ventas_producto WHERE local = ANY(?) AND dia >= ? AND dia <= ? GROUP BY local, producto, formato`, [locales, p.desde, p.hasta]);
  const porHoras = (locales, p) => dbAll(`SELECT hora, SUM(centimos)::float8 AS c, SUM(uds)::float8 AS uds FROM ventas_producto
    WHERE local = ANY(?) AND dia >= ? AND dia <= ? GROUP BY hora`, [locales, p.desde, p.hasta]);
  async function estado(locales, p) {
    const [caja, dias] = await Promise.all([
      dbAll(`SELECT local, dia FROM ventas_diarias WHERE local = ANY(?) AND dia >= ? AND dia <= ? AND ventas > 0`, [locales, p.desde, p.hasta]),
      dbAll(`SELECT local, dia, total_centimos::float8 AS total, detalle_centimos::float8 AS detalle, facturas FROM ventas_producto_dias WHERE estado = 'ok' AND local = ANY(?) AND dia >= ? AND dia <= ?`, [locales, p.desde, p.hasta])]);
    const r = {};
    for (const l of locales) {
      const d = dias.filter((x) => x.local === l), s = (k) => d.reduce((a, x) => a + Number(x[k]), 0);
      r[l] = { ...cobertura(new Set(caja.filter((x) => x.local === l).map((x) => x.dia)), new Set(d.map((x) => x.dia))), total: s("total"), sinDetalle: s("total") - s("detalle"), facturas: s("facturas") };
    }
    return r;
  }

  async function consultar({ locales, desde, hasta, modo }) {
    const { hoy, hora } = reloj(), cerrada = ultimaCerrada(hoy, hora);
    const p = { desde, hasta: hasta > cerrada ? cerrada : hasta };
    if (p.hasta < p.desde) return { vacio: "hoy", desde, hasta };
    const a = periodoAnterior(p.desde, p.hasta, modo);
    const [e, eA, conClave] = await Promise.all([estado(locales, p), estado(locales, a), tpvs().then((l) => new Set(l.map((t) => t.local)))]);
    const comparables = new Set(locales.filter((l) => e[l].completo && eA[l].completo)), comp = [...comparables];
    const [f, fA, h, hC, hA] = await Promise.all([agrupadas(locales, p), agrupadas(comp, a), porHoras(locales, p), porHoras(comp, p), porHoras(comp, a)]);
    const hc = new Map(hC.map((x) => [x.hora, x.c])), ha = new Map(hA.map((x) => [x.hora, x.c]));
    const suma = (o, ls) => ls.reduce((s, l) => s + o[l].total, 0);
    return {
      desde: p.desde, hasta: p.hasta, dias: diasEntre(p.desde, p.hasta) + 1, antes: a, modo: modo === "ano" ? "ano" : "anterior",
      total: suma(e, locales), sinDetalle: locales.reduce((s, l) => s + e[l].sinDetalle, 0),
      totalC: suma(e, comp), totalA: suma(eA, comp), comparables: comp,
      locales: locales.map((l) => ({ local: l, total: e[l].total, dias: e[l].dias, leidos: e[l].leidos, conectado: conClave.has(l), comparable: comparables.has(l) })),
      horas: [...new Set([...h.map((x) => x.hora), ...ha.keys()])].map((n) => ({ hora: n, c: h.find((x) => x.hora === n)?.c || 0, cC: hc.get(n) || 0, cA: ha.get(n) || 0 })),
      ...resumirProductos({ ahora: f, antes: fA, comparables }),
    };
  }
  /** Un producto por dentro: a qué horas sale, sus últimas doce semanas y a cuánto en cada local. */
  async function detalle({ locales, desde, hasta, clave }) {
    const nombres = (await dbAll(`SELECT DISTINCT producto, formato FROM ventas_producto WHERE local = ANY(?)`, [locales])).filter((x) => claveProducto(nombreProducto(x.producto, x.formato)) === clave);
    if (!nombres.length) return null;
    const pares = JSON.stringify(nombres), de = `FROM ventas_producto v JOIN jsonb_to_recordset(?::jsonb) AS x(producto text, formato text) ON x.producto = v.producto AND x.formato = v.formato WHERE v.local = ANY(?)`;
    const inicio = sumaDias(hasta, -83);
    const [horas, dias, porLocal] = await Promise.all([
      dbAll(`SELECT v.hora, SUM(v.uds)::float8 AS uds ${de} AND v.dia >= ? AND v.dia <= ? GROUP BY v.hora ORDER BY v.hora`, [pares, locales, desde, hasta]),
      dbAll(`SELECT v.dia, SUM(v.uds)::float8 AS uds ${de} AND v.dia >= ? AND v.dia <= ? GROUP BY v.dia`, [pares, locales, inicio, hasta]),
      dbAll(`SELECT v.local, SUM(v.uds)::float8 AS uds, SUM(v.centimos)::float8 AS c ${de} AND v.dia >= ? AND v.dia <= ? GROUP BY v.local ORDER BY 3 DESC`, [pares, locales, desde, hasta])]);
    const semanas = Array.from({ length: 12 }, (_, i) => ({ desde: sumaDias(inicio, i * 7), uds: 0 }));
    for (const d of dias) semanas[Math.floor(diasEntre(inicio, d.dia) / 7)].uds += d.uds;
    return { horas, semanas: semanas.map((s) => ({ ...s, uds: n3(s.uds) })), locales: porLocal };
  }
  return { pasada, consultar, detalle, guardar, pedir, tpvs };
}
