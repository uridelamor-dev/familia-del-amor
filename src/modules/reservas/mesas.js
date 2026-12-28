// UNIR UNA RESERVA CON SU MESA DE ÁGORA (Uriel, dic 2026).
//
// Al marcar «Ya han venido» se elige la CUENTA, no el número de mesa: la mesa 12 puede tener cuatro
// cuentas en un día. Puede estar abierta o ya cobrada. El panel la sigue hasta el cobro, apunta lo
// que se gastó esa reserva y, si el cliente tiene tarjeta, le suma los puntos una sola vez.
//
// SOLO SE LEE de Ágora (API de integración, la misma clave que la ocupación de sala):
//   GET /api/export/tickets/                                → cuentas abiertas
//   GET /api/export/?business-day=AAAA-MM-DD&filter=Invoices → facturas de una jornada
// Lo que une las dos es el GlobalId de la cuenta (`InvoiceItems[].GlobalId` en la factura).
//
// SE ENCIENDE SOLO: un local pregunta la mesa si su Ágora tiene clave y contesta. Sin eso la tablet
// sigue como siempre, sin preguntar nada y sin dejar reservas en ámbar.
import { normHost } from "../../integrations/agora/registry.js";

export const MESAS_SCHEMA = `
CREATE TABLE IF NOT EXISTS reserva_cuentas (
 reserva_id INTEGER PRIMARY KEY,
 local TEXT NOT NULL,
 dia TEXT NOT NULL,
 ticket_gid TEXT NOT NULL,
 mesa TEXT NOT NULL,
 estado TEXT NOT NULL,
 importe_centimos BIGINT,
 estimado BOOLEAN NOT NULL DEFAULT FALSE,
 abierta TEXT,
 cobrada TEXT,
 cobrada_ms BIGINT,
 factura TEXT,
 puntos TEXT,
 autor TEXT NOT NULL,
 creado_en TIMESTAMPTZ NOT NULL DEFAULT NOW(),
 actualizado_en TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_reserva_cuenta_ticket ON reserva_cuentas (local, ticket_gid);
ALTER TABLE reserva_cuentas ADD COLUMN IF NOT EXISTS detalle JSONB;
CREATE TABLE IF NOT EXISTS mesas_vistas (
 local TEXT NOT NULL,
 ticket_gid TEXT NOT NULL,
 dia TEXT NOT NULL,
 desde TEXT,
 PRIMARY KEY (local, ticket_gid)
);
CREATE INDEX IF NOT EXISTS idx_reserva_cuenta_viva ON reserva_cuentas (dia) WHERE estado = 'abierta' OR puntos IS NULL;`;

export const PUNTOS_TRAS_MS = 30 * 60000;   // margen para corregir una mesa equivocada
export const CERCA_MIN = 60;
export const MIN_EN_MESA = 15;              // nadie paga antes: lo cobrado al llegar la reserva es de otros
export const HUECO_MS = 6 * 60000;          // sin mirar más rato que esto, no se sabe cuándo se abrió
const MAX_COBRADAS = 12;
const REINTENTO_MS = 5 * 60000;
export const DIAS_SIGUIENDO = 3;

/** «12» → «Mesa 12»; «Barra 3» se queda como está. */
export const nombreMesa = (m) => (/^[A-Z]{0,2}\s?\d+[A-Z]?$/i.test(m) ? "Mesa " + m : m);

const txt = (v) => (v == null ? "" : String(v).trim());
const cent = (v) => { if (v == null || v === "") return null; const n = Math.round(Number(v) * 100); return Number.isSafeInteger(n) ? n : null; };

/** La hora de Ágora, como «AAAA-MM-DDTHH:MM» de Madrid. Viene sin huso; si trajera uno, se convierte. */
export function horaAgora(v) {
  const s = txt(v), m = /^(\d{4}-\d{2}-\d{2})[T ](\d{2}:\d{2})/.exec(s);
  if (!m) return null;
  if (!/(Z|[+-]\d{2}:?\d{2})$/.test(s)) return `${m[1]}T${m[2]}`;
  const d = new Date(s);
  return Number.isNaN(d.getTime()) ? null : new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Madrid", dateStyle: "short", timeStyle: "short" }).format(d).replace(" ", "T");
}
const enMin = (s) => (s ? Date.parse(s + ":00Z") / 60000 : null);
/** Las 00:30 de una reserva del sábado son ya domingo en el reloj. */
export function momentoReserva(dia, hora) {
  const m = /^(\d{1,2}):(\d{2})/.exec(txt(hora));
  if (!m || !/^\d{4}-\d{2}-\d{2}$/.test(txt(dia))) return null;
  return enMin(`${dia}T${m[1].padStart(2, "0")}:${m[2]}`) + (Number(m[1]) < 6 ? 1440 : 0);
}

const anulado = (t) => t.Canceled === true || t.Cancelled === true || !!t.CancellationDate
  || ["cancelled", "canceled", "voided"].includes(txt(t.Status).toLowerCase());
function sitio(t, centros) {
  const c = centros.get(txt(t.SaleCenter?.Id)) || t.SaleCenter || {};
  if (c.StartTakeOutOrder || /delivery|llevar|takeaway/i.test(txt(c.Name))) return null;
  const lugar = txt(t.SaleCenter?.Location);
  if (/cancelaci|supervis|superv$/i.test(lugar)) return null;   // la «mesa» de anulaciones de Girona
  return lugar ? { mesa: lugar.replace(/^mesa\s+/i, ""), centro: txt(c.Name) } : null;
}
const mapaCentros = (m) => new Map((Array.isArray(m?.SaleCenters) ? m.SaleCenters : []).filter((c) => c?.Id != null).map((c) => [String(c.Id), c]));

/** Qué tomaron: las líneas de la cuenta, juntas por producto. → [{ n: nombre, q: cantidad, t: céntimos }] */
export function platos(lineas) {
  const por = new Map();
  for (const l of Array.isArray(lineas) ? lineas : []) {
    const n = txt(l?.ProductName).slice(0, 80), q = Number(l?.Quantity), t = cent(l?.TotalAmount);
    if (!n || !Number.isFinite(q)) continue;
    const x = por.get(n) || { n, q: 0, t: 0 };
    x.q = Math.round((x.q + q) * 1000) / 1000; x.t += t || 0;
    por.set(n, x);
  }
  return [...por.values()].filter((x) => x.q > 0 || x.t !== 0);   // lo anulado en la cuenta suma cero
}
const juntar = (a, b) => platos([...a, ...b].map((x) => ({ ProductName: x.n, Quantity: x.q, TotalAmount: x.t / 100 })));

/** La hora más temprana que lleve la cuenta por dentro (sus líneas). La jornada y las 00:00 no son horas. */
export function primeraHora(t) {
  let min = null;
  const mira = (v, k, d) => {
    if (d > 6 || v == null) return;
    if (typeof v === "object") { for (const [kk, x] of Object.entries(v)) if (!/payment|invoice|related/i.test(kk)) mira(x, Array.isArray(v) ? k : kk, d + 1); return; }
    if (typeof v !== "string" || !/date|time|hour/i.test(k) || /business|cancel|due|birth|modif|clos/i.test(k)) return;
    const h = horaAgora(v);
    if (h && !h.endsWith("T00:00") && (!min || h < min)) min = h;
  };
  mira(t, "", 0);
  return min;
}

/** Respuesta de /tickets/ → cuentas abiertas con sitio. null si no es lo que esperábamos. */
export function leerAbiertas(json, maestro) {
  const l = Array.isArray(json) ? json : json?.Tickets;
  if (!Array.isArray(l)) return null;
  const centros = mapaCentros(maestro), vistas = new Set(), salida = [];
  for (const t of l) {
    const id = txt(t?.GlobalId), s = id && !anulado(t) && !vistas.has(id) ? sitio(t, centros) : null;
    if (!s) continue;
    vistas.add(id);
    salida.push({ id, ...s, abierta: primeraHora(t), importe: cent(t.Totals?.GrossAmount), detalle: platos(t.Lines) });
  }
  return salida;
}

/** Facturas de la jornada → una fila por cuenta cobrada, con sus devoluciones ya restadas. */
export function leerCobradas(json, maestro) {
  const l = Array.isArray(json) ? json : json?.Invoices;
  if (!Array.isArray(l)) return null;
  const centros = mapaCentros(maestro), por = new Map(), numero = new Map(), devoluciones = [];
  for (const f of l) {
    if (!f || typeof f !== "object") continue;
    const num = `${txt(f.Serie)}-${txt(f.Number)}`;
    if (f.RelatedInvoice) { devoluciones.push(f); continue; }
    if (anulado(f)) continue;
    const items = Array.isArray(f.InvoiceItems) ? f.InvoiceItems : [];
    for (const it of items) {
      const id = txt(it?.GlobalId), s = id ? sitio(it, centros) : null, importe = cent(it?.Totals?.GrossAmount);
      if (!s || importe == null) continue;
      const cobrada = horaAgora(f.Date), dela = primeraHora(it);
      const x = por.get(id);
      if (x) { x.importe += importe; x.partes += 1; x.detalle = juntar(x.detalle, platos(it.Lines)); if (cobrada > x.cobrada) x.cobrada = cobrada; }
      else por.set(id, { id, ...s, abierta: dela && cobrada && dela < cobrada ? dela : null, cobrada, importe, detalle: platos(it.Lines), factura: num, partes: 1,
        varias: items.length > 1, enCaja: !!txt(it.LoyaltyProgram?.MemberId), devuelto: false, doc: f });
      if (items.length === 1) numero.set(num, id);
    }
  }
  for (const d of devoluciones) {
    const x = por.get(numero.get(`${txt(d.RelatedInvoice?.Serie)}-${txt(d.RelatedInvoice?.Number)}`));
    const importe = cent(d.Totals?.GrossAmount);
    if (x && importe != null) { x.importe -= Math.abs(importe); x.devuelto = true; }
  }
  return [...por.values()];
}

/** Lo que ve la tablet: las abiertas más cercanas a la hora primero, y las cobradas que cuadran. */
export function listaParaReserva({ abiertas = [], cobradas = [], reserva, ocupadas = new Set(), max = MAX_COBRADAS }) {
  const r = momentoReserva(reserva.dia, reserva.hora);
  const lejos = (s) => (r == null || !s ? 1e6 : Math.abs(enMin(s) - r));
  // En Blanes la mesa 5 está en la Tapeta y en la Cooperativa: con más de una sala, se dice cuál.
  const salas = new Set([...abiertas, ...cobradas].map((a) => a.centro));
  const base = (a) => ({ id: a.id, mesa: a.mesa, zona: salas.size > 1 ? a.centro : "", desde: a.abierta?.slice(11) || null });
  const libres = (l) => l.filter((a) => !ocupadas.has(a.id));
  const ab = libres(abiertas).sort((a, b) => lejos(a.abierta) - lejos(b.abierta));
  const idsAb = new Set(abiertas.map((a) => a.id));
  const co = libres(cobradas).filter((c) => !idsAb.has(c.id) && c.importe > 0 && (r == null || !c.cobrada || enMin(c.cobrada) >= r + MIN_EN_MESA))
    .sort((a, b) => !a.abierta - !b.abierta || (a.abierta ? lejos(a.abierta) - lejos(b.abierta) : lejos(a.cobrada) - lejos(b.cobrada)));
  return {
    abiertas: ab.map((a, i) => ({ ...base(a), cerca: i === 0 && lejos(a.abierta) <= CERCA_MIN })),
    masCobradas: Math.max(0, co.length - max),
    cobradas: co.slice(0, max).map((c) => ({ ...base(c), hasta: c.cobrada?.slice(11) || null, importe: c.importe })),
  };
}

export class ErrorMesa extends Error { constructor(m, http = 409) { super(m); this.http = http; } }

export function crearMesas({ dbGet, dbAll, dbRun, configs, barras, darPuntos = async () => "sin_tarjeta", fetchFn = fetch, ahora = Date.now }) {
  const salud = new Map();      // local del TPV → { ok, ms }
  const memoria = new Map();    // clave → { ms, valor }
  let pasando = false;

  /** El Ágora de esa reserva, o null si ese local no está conectado. */
  async function tpvDe(local) {
    const todos = await configs(), hosts = new Map(), delCentro = barras(local);
    for (const c of todos) { const h = normHost(c.host); hosts.set(h, (hosts.get(h) || 0) + 1); }
    const c = [...todos].sort((a, b) => (b.local === local) - (a.local === local)).find((x) => delCentro.includes(x.local) && x.token && !x.localId && hosts.get(normHost(x.host)) === 1);
    return c ? { local: c.local, base: normHost(c.host), token: c.token } : null;
  }
  async function pedir(tpv, ruta, ms = 8000) {
    const r = await fetchFn(tpv.base + ruta, { headers: { "Api-Token": tpv.token, Accept: "application/json" }, redirect: "error", signal: AbortSignal.timeout(ms) });
    if (!r.ok) throw Object.assign(new Error("agora_" + r.status), { status: r.status });
    return r.json();
  }
  async function conMemoria(clave, ms, fn) {
    const m = memoria.get(clave);
    if (m && ahora() - m.ms < ms) return m.valor;
    const valor = fn();
    memoria.set(clave, { ms: ahora(), valor });
    if (memoria.size > 60) for (const [k, x] of memoria) if (ahora() - x.ms > 3600000) memoria.delete(k);
    try { return await valor; } catch (e) { memoria.delete(clave); throw e; }
  }
  const maestro = (t) => conMemoria(`m|${t.local}|${t.base}`, 3600000, () => pedir(t, "/api/export-master/?filter=SaleCenters")).catch(() => null);
  async function abiertas(t) {
    try {
      const l = await conMemoria(`a|${t.local}|${t.base}`, 10000, async () => leerAbiertas(await pedir(t, "/api/export/tickets/"), await maestro(t)));
      if (!l) throw new Error("respuesta_invalida");
      salud.set(t.local, { ok: true, ms: ahora() });
      return l;
    } catch (e) { salud.set(t.local, { ok: false, ms: ahora() }); throw e; }
  }
  const cobradas = (t, dia) => conMemoria(`c|${t.local}|${t.base}|${dia}`, 30000, async () => {
    const l = leerCobradas(await pedir(t, `/api/export/?business-day=${dia}&filter=Invoices`, 20000), await maestro(t));
    if (!l) throw new Error("respuesta_invalida");
    return l;
  });

  /** ¿Se pregunta la mesa en este local? No espera a Ágora (salvo `esperar`): si no lo sabe, lo mira por detrás. */
  async function disponible(local, { esperar = false } = {}) {
    const t = await tpvDe(local).catch(() => null);
    if (!t) return false;
    const s = salud.get(t.local);
    if (!s || ahora() - s.ms > REINTENTO_MS) { const v = abiertas(t).catch(() => {}); if (esperar) await v; }
    return !!salud.get(t.local)?.ok;
  }

  async function mirar(reserva, hoy) {
    const t = await tpvDe(reserva.local);
    if (!t) throw new ErrorMesa("Este local no tiene la sala conectada con Ágora.");
    const [a, c] = await Promise.all([reserva.dia === hoy ? abiertas(t).catch(() => null) : [], cobradas(t, reserva.dia).catch(() => null)]);
    if (!a && !c) throw new ErrorMesa("El TPV no contesta. Prueba otra vez en un momento.", 503);
    return { t, a: a || [], c: c || [], sinCobradas: !c };
  }
  // Ágora no siempre dice cuándo se abrió una mesa: se mira cada dos minutos y se apunta cuándo apareció.
  const vista = new Map();      // local del TPV → última vez que se miró
  async function vigilar(hoy) {
    const con = await dbAll(`SELECT DISTINCT local FROM reservas WHERE dia = ? AND estado_sala <> 'no_presentada'`, [hoy]), hechos = new Set();
    for (const { local } of con) {
      const t = await tpvDe(local).catch(() => null);
      if (!t || hechos.has(t.local)) continue;
      hechos.add(t.local);
      try {
        const l = await abiertas(t), antes = vista.get(t.local), ms = ahora();
        // Tras un reinicio, las que ya estaban se apuntan sin hora: inventarla sería peor que no decirla.
        const desde = antes && ms - antes <= HUECO_MS ? horaAgora(new Date(ms).toISOString()) : null;
        if (l.length) await dbRun(`INSERT INTO mesas_vistas (local, ticket_gid, dia, desde) SELECT ?, g, ?, ? FROM unnest(?::text[]) g ON CONFLICT DO NOTHING`, [t.local, hoy, desde, l.map((x) => x.id)]);
        vista.set(t.local, ms);
      } catch { /* TPV apagado: ya se volverá a mirar */ }
    }
  }
  async function conHora(t, cuentas) {
    const faltan = cuentas.filter((x) => !x.abierta).map((x) => x.id);
    if (!faltan.length) return cuentas;
    const v = new Map((await dbAll(`SELECT ticket_gid, desde FROM mesas_vistas WHERE local = ? AND ticket_gid = ANY(?) AND desde IS NOT NULL`, [t.local, faltan])).map((f) => [f.ticket_gid, f.desde]));
    return cuentas.map((x) => (x.abierta || !v.has(x.id) ? x : { ...x, abierta: v.get(x.id) }));
  }
  async function lista(reserva, hoy, { todas = false } = {}) {
    const { t, a, c, sinCobradas } = await mirar(reserva, hoy);
    const otras = await dbAll(`SELECT c.ticket_gid FROM reserva_cuentas c JOIN reservas r ON r.id = c.reserva_id WHERE c.local = ? AND c.reserva_id <> ?`, [t.local, reserva.id]);
    return { ...listaParaReserva({ abiertas: await conHora(t, a), cobradas: await conHora(t, c), reserva, max: todas ? 500 : MAX_COBRADAS, ocupadas: new Set(otras.map((o) => o.ticket_gid)) }), sinCobradas };
  }

  const cobro = (x) => ({ estado: "cobrada", importe: x.importe, cobrada: x.cobrada, factura: x.factura });
  async function unir(reserva, id, { hoy, autor }) {
    const { t, a, c } = await mirar(reserva, hoy);
    const pagada = c.find((x) => x.id === id), viva = a.find((x) => x.id === id), x = pagada || viva;
    if (!x) throw new ErrorMesa("Esa mesa ya no está en Ágora. Vuelve a abrir la lista.");
    const k = pagada ? cobro(pagada) : { estado: "abierta", importe: viva.importe, cobrada: null, factura: null };
    let f;
    try {
      // Una reserva cancelada no se queda con la mesa. Si dio puntos no se repiten: la factura es la misma.
      await dbRun(`DELETE FROM reserva_cuentas c WHERE c.local = ? AND c.ticket_gid = ? AND NOT EXISTS (SELECT 1 FROM reservas r WHERE r.id = c.reserva_id)`, [t.local, x.id]);
      // La cuenta, la mesa de la reserva y su historial, en una sola sentencia.
      f = await dbGet(`WITH c AS (INSERT INTO reserva_cuentas (reserva_id, local, dia, ticket_gid, mesa, estado, importe_centimos, estimado, abierta, cobrada, cobrada_ms, factura, detalle, autor)
          SELECT r.id, ?, r.dia, ?, ?, ?, ?::bigint, ?::boolean, ?, ?, ?::bigint, ?, ?::jsonb, ? FROM reservas r WHERE r.id = ?
          ON CONFLICT (reserva_id) DO UPDATE SET local = excluded.local, dia = excluded.dia, ticket_gid = excluded.ticket_gid, mesa = excluded.mesa, estado = excluded.estado,
            importe_centimos = excluded.importe_centimos, estimado = excluded.estimado, abierta = excluded.abierta, cobrada = excluded.cobrada,
            cobrada_ms = excluded.cobrada_ms, factura = excluded.factura, detalle = excluded.detalle, puntos = NULL, autor = excluded.autor, actualizado_en = NOW()
            WHERE reserva_cuentas.puntos IS DISTINCT FROM 'dados'
          RETURNING reserva_id, mesa),
        a AS (SELECT r.* FROM reservas r JOIN c ON c.reserva_id = r.id),
        d AS (UPDATE reservas r SET mesa = LEFT(c.mesa, 80), version_sala = r.version_sala + 1,
                estado_sala = CASE WHEN r.estado_sala IN ('prevista','no_presentada') THEN 'llegada' ELSE r.estado_sala END,
                sala_en = ?::bigint FROM c WHERE r.id = c.reserva_id RETURNING r.*),
        h AS (INSERT INTO reservas_sala_historial (reserva_id, autor, antes, despues) SELECT a.id, ?, to_jsonb(a), to_jsonb(d) FROM a, d RETURNING id)
        SELECT c.mesa FROM c, h`,
      [t.local, x.id, nombreMesa(x.mesa), k.estado, k.importe, k.estado === "abierta", x.abierta, k.cobrada, pagada ? ahora() : null, k.factura, JSON.stringify(x.detalle), autor, reserva.id, ahora(), autor]);
    } catch (e) {
      if (e.code === "23505") throw new ErrorMesa("Esa mesa ya está unida a otra reserva.");
      throw e;
    }
    if (!f) throw new ErrorMesa("A esta reserva ya se le han sumado los puntos de su mesa y no se puede cambiar.");
    return { mesa: f.mesa };
  }
  /** Al quitar la marca o decir «No han venido». Con puntos dados no se suelta sola. */
  async function soltar(reservaId) {
    const f = await dbGet(`DELETE FROM reserva_cuentas WHERE reserva_id = ? AND puntos IS DISTINCT FROM 'dados' RETURNING mesa`, [reservaId]);
    if (f) await dbRun(`UPDATE reservas SET mesa = '' WHERE id = ? AND mesa = ?`, [reservaId, f.mesa]);
    return !!f;
  }

  /** Cada dos minutos: qué cuentas unidas ya se han cobrado, y los puntos de quien toque. */
  async function pasada(hoy) {
    if (pasando) return;
    pasando = true;
    try {
      const limite = new Date(Date.parse(hoy + "T12:00:00Z") - DIAS_SIGUIENDO * 86400000).toISOString().slice(0, 10);
      const filas = await dbAll(`SELECT c.*, r.telefono FROM reserva_cuentas c JOIN reservas r ON r.id = c.reserva_id
        WHERE (c.estado = 'abierta' OR c.puntos IS NULL OR (c.estado = 'cobrada' AND c.detalle IS NULL AND c.dia >= ?)) AND r.estado_sala NOT IN ('prevista','no_presentada') ORDER BY c.dia, c.local, c.reserva_id LIMIT 300`, [limite]);
      for (const f of filas) {
        try {
          const t = await tpvDe(f.local);
          const c = t ? await cobradas(t, f.dia).catch(() => null) : null, x = c?.find((y) => y.id === f.ticket_gid);
          if (x) {
            await dbRun(`UPDATE reserva_cuentas SET estado = 'cobrada', importe_centimos = ?::bigint, estimado = FALSE, abierta = COALESCE(abierta, ?), cobrada = ?, factura = ?, detalle = ?::jsonb,
              cobrada_ms = COALESCE(cobrada_ms, ?::bigint), actualizado_en = NOW() WHERE reserva_id = ? AND ticket_gid = ?`, [x.importe, x.abierta, x.cobrada, x.factura, JSON.stringify(x.detalle), ahora(), f.reserva_id, f.ticket_gid]);
            if (f.puntos != null) continue;      // solo faltaba saber qué tomaron
            if (f.cobrada_ms == null || ahora() - Number(f.cobrada_ms) < PUNTOS_TRAS_MS) continue;
            // Partida, juntada con otra o devuelta: no se adivina a quién le tocan los puntos.
            const puntos = x.enCaja ? "en_caja" : x.partes > 1 || x.varias || x.devuelto || x.importe <= 0 ? "revisar"
              : await darPuntos({ local: f.local, telefono: f.telefono, factura: x.doc, cobrada: x.cobrada })
                .catch((e) => { console.error("[mesas] puntos", f.reserva_id, e.message); return f.dia < limite ? "revisar" : null; });
            if (puntos) await dbRun(`UPDATE reserva_cuentas SET puntos = ?, actualizado_en = NOW() WHERE reserva_id = ? AND ticket_gid = ?`, [puntos, f.reserva_id, f.ticket_gid]);
            continue;
          }
          if (f.estado === "abierta" && f.dia === hoy && t) {
            const v = (await abiertas(t).catch(() => []))?.find((y) => y.id === f.ticket_gid);
            if (v && v.importe != null && v.importe !== Number(f.importe_centimos)) await dbRun(`UPDATE reserva_cuentas SET importe_centimos = ?::bigint, detalle = ?::jsonb, actualizado_en = NOW() WHERE reserva_id = ? AND ticket_gid = ?`, [v.importe, JSON.stringify(v.detalle), f.reserva_id, f.ticket_gid]);
          }
          // Tres días sin encontrar la factura: se queda con lo último visto, marcado como aproximado.
          if (f.dia < limite) await dbRun(`UPDATE reserva_cuentas SET estado = 'sin_factura', puntos = COALESCE(puntos, 'revisar'), actualizado_en = NOW() WHERE reserva_id = ? AND ticket_gid = ?`, [f.reserva_id, f.ticket_gid]);
        } catch (e) { console.error("[mesas] reserva", f.reserva_id, e.message); }
      }
    } finally { pasando = false; }
  }
  /** Qué campos manda Ágora, sin un solo valor: para comprobar el formato con el TPV de verdad. */
  async function campos(local, dia) {
    const t = await tpvDe(local);
    if (!t) return null;
    const de = (x) => { const s = new Set(); const v = (o, p, d) => { if (d > 7 || o == null) return; if (Array.isArray(o)) return o.slice(0, 3).forEach((y) => v(y, p + "[]", d + 1)); if (typeof o === "object") return Object.entries(o).forEach(([k, y]) => v(y, p + "." + k, d + 1)); s.add(p); }; v(x, "", 0); return [...s]; };
    const [a, f] = await Promise.all(["/api/export/tickets/", `/api/export/?business-day=${dia}&filter=Invoices`].map((r) => pedir(t, r, 20000).then(de, (e) => e.message)));
    return { abiertas: a, cobradas: f };
  }
  return { disponible, vigilar, campos, lista, unir, soltar, pasada };
}

/** Lo que ha gastado un cliente en sus reservas con mesa: la mesa entera y solo lo ya cobrado. */
export function resumenConsumo(filas) {
  const con = (filas || []).filter((f) => f.estado === "cobrada" && Number(f.importe_centimos) > 0);
  const total = con.reduce((s, f) => s + Number(f.importe_centimos), 0), pax = con.reduce((s, f) => s + (Number(f.personas) || 0), 0);
  return { visitas: con.length, total, media: con.length ? Math.round(total / con.length) : null, porPersona: pax ? Math.round(total / pax) : null };
}
