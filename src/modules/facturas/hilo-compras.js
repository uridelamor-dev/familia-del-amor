// El hilo de Compras (1 ene 2027, Uriel): INVENTARIO → PEDIDO → ALBARÁN → FACTURA → PAGO. Pura: recibe filas y dice, por mes,
// local y proveedor, dónde se ha parado cada compra. Nada se une ni se paga desde aquí: solo se mira y se dice.
import { claveProveedor } from "./categorias.js";
import { NIFS_PROPIOS } from "./emisor.js";

export const DESDE = "2026-10";          // desde cuándo entran las compras en el panel
export const DIA_FACTURA = 10;           // la factura mensual llega a primeros del mes siguiente: hasta ese día no falta
const DIA_TOPE = 15;                      // pasado ese día, una factura ya es la del mes siguiente
const MARGEN_BANCO = 3;                  // días que puede tardar en verse un pago en el extracto
const DIAS_PEDIDO = 2;                   // de cortesía tras la entrega deseada

const sumarDias = (iso, n) => new Date(Date.parse(iso + "T12:00:00Z") + n * 86400000).toISOString().slice(0, 10);
export const mesMas = (p, n = 1) => { const [y, m] = p.split("-").map(Number), d = new Date(Date.UTC(y, m - 1 + n, 1)); return d.toISOString().slice(0, 7); };
// Nuestro propio NIF leído como si fuera el del proveedor no identifica a nadie.
const limpioNif = (v) => { const n = String(v || "").toUpperCase().replace(/[^A-Z0-9]/g, "").replace(/^ES(?=[A-Z0-9]{9}$)/, ""); return NIFS_PROPIOS.includes(n) ? "" : n; };
const cent = (v) => Math.round(Number(v || 0) * 100);

/** Mismo proveedor: el NIF si los dos lo llevan; si no, el nombre sin la forma jurídica. */
function mismoProveedor(a, b) { return a.nifL && b.nifL ? a.nifL === b.nifL : a.prov === b.prov; }

/** Cómo está el pago de una factura. Solo se dice «sin pagar» si el extracto de esa empresa ya pasa de la fecha. */
export function pagoDe(f, { hoy, extracto }) {
  if (Number(f.pagado)) return "pagada";
  if (cent(f.total) <= 0) return "abono";
  if (!/^\d{4}-\d{2}-\d{2}$/.test(f.vencimiento || "")) return "sin_fecha";
  if (f.vencimiento >= hoy) return "toca";
  if (extracto === undefined) return "falta";            // esa empresa no tiene bancos en el panel
  return extracto && extracto >= sumarDias(f.vencimiento, MARGEN_BANCO) ? "falta" : "extracto";
}

/**
 * documentos: facturas, tickets y albaranes. locales: [{local, empresa}]. pedidos: inv_pedidos con proveedor y `prueba`.
 * recuentos: [{local, dia}]. extractos: {empresa: último día que cubren TODAS sus cuentas}.
 * recepciones: documentos en «Pendientes de revisión», que aún no cuentan en Compras.
 * ver: los locales que se enseñan.
 */
export function hiloCompras({ hoy, documentos, locales, pedidos = [], recuentos = [], extractos = {}, recepciones = [], ver = null }) {
  const empresaDe = new Map(locales.map((l) => [l.local, l.empresa])), mesHoy = hoy.slice(0, 7), ultimo = mesMas(mesHoy, -1);
  const docs = documentos.map((d) => ({ ...d, tipo: d.tipo || "factura", prov: claveProveedor(d.proveedor), nifL: limpioNif(d.nif), emp: empresaDe.get(d.local) || d.empresa || d.local, periodo: String(d.fecha || "").slice(0, 7) }))
    .filter((d) => /^\d{4}-\d{2}$/.test(d.periodo));
  // «BON PA» y «Bon Pa 2003, S.L.» con el mismo NIF son el mismo: una sola fila, con el primer nombre.
  const deNif = new Map(), deNombre = new Map();
  for (const d of docs) if (d.nifL && !deNif.has(d.nifL)) deNif.set(d.nifL, { prov: d.prov, proveedor: d.proveedor });
  for (const d of docs) if (d.nifL) deNombre.set(d.prov, deNif.get(d.nifL));
  for (const d of docs) { const c = deNif.get(d.nifL) || deNombre.get(d.prov); if (c) Object.assign(d, c); }
  const facturas = docs.filter((d) => d.tipo === "factura"), porId = new Map(facturas.map((f) => [String(f.id), f]));
  const albaranes = docs.filter((d) => d.tipo === "albaran"), conAlbaran = new Set();
  const facturasDe = new Map(); for (const f of facturas) facturasDe.set(f.local, [...(facturasDe.get(f.local) || []), f]);
  for (const a of albaranes) {
    const id = String(a.conciliado_con || "").trim();
    if (a.factura_mensual_id || (id && (a.vinculado || porId.has(id)))) { a.queda = "unido"; conAlbaran.add(id || String(a.factura_mensual_id)); continue; }
    // Los proveedores facturan local por local y mes por mes. Si ya hay una factura de ese local, posterior a la entrega y de ese mes (o de
    // primeros del siguiente), lo que falta es unirlos. La del mes siguiente lleva otros albaranes: esa no cuenta, y la suya no ha llegado.
    const tope = `${mesMas(a.periodo)}-${DIA_TOPE}`, hay = (facturasDe.get(a.local) || []).some((f) => f.fecha >= a.fecha && f.fecha <= tope && cent(f.total) > 0 && mismoProveedor(f, a));
    a.queda = hay ? "unir" : hoy > `${mesMas(a.periodo)}-${DIA_FACTURA}` ? "pedir" : "espera";
  }
  // Antes de decir que una factura no ha llegado: ¿no estará en «Pendientes de revisión»?
  const enRevision = recepciones.map((d) => ({ ...d, prov: claveProveedor(d.proveedor), nifL: limpioNif(d.nif) })).map((d) => ({ ...d, ...(deNif.get(d.nifL) || deNombre.get(d.prov)) }));
  for (const a of albaranes) if (a.queda === "pedir" && enRevision.some((d) => d.tipo !== "albaran" && d.local === a.local && d.prov && d.prov === a.prov && (!d.fecha || (d.fecha >= a.fecha && d.fecha <= `${mesMas(a.periodo)}-${DIA_TOPE}`)))) a.queda = "revisar";
  // Quién entrega con albarán, y en qué local: solo a esos se les echa en falta.
  const entrega = new Set(albaranes.map((a) => `${a.local}|${a.prov}|${a.periodo}`));
  const grupos = new Map();
  const grupo = (periodo, local, prov, nombre) => {
    const k = `${periodo}|${local}|${prov}`;
    if (!grupos.has(k)) grupos.set(k, { periodo, local, proveedor: nombre, prov, total: 0, pedidos: 0, pedidosTarde: 0, albaranes: 0, unidos: 0, unir: 0, pedir: 0, revisar: 0, espera: 0, facturas: 0, sinAlbaran: 0, pagadas: 0, toca: 0, falta: 0, extracto: 0, sin_fecha: 0, importes: { pedir: 0, falta: 0, unir: 0 }, vence: null });
    return grupos.get(k);
  };
  for (const a of albaranes) { const g = grupo(a.periodo, a.local, a.prov, a.proveedor); g.albaranes++; if (a.queda === "unido") g.unidos++; else { g[a.queda]++; if (g.importes[a.queda] !== undefined) g.importes[a.queda] += cent(a.total); } }
  for (const f of docs.filter((d) => d.tipo !== "albaran")) {
    const g = grupo(f.periodo, f.local, f.prov, f.proveedor), e = pagoDe(f, { hoy, extracto: extractos[f.emp] });
    g.facturas++; g.total += cent(f.total);
    if (e === "pagada" || e === "abono") g.pagadas++; else { g[e]++; if (e === "falta") g.importes.falta += cent(f.total); if (e === "toca" && (!g.vence || f.vencimiento < g.vence)) g.vence = f.vencimiento; }
    if (f.tipo === "factura" && cent(f.total) > 0 && !conAlbaran.has(String(f.id)) && !f.sin_albaran_por
      && !entrega.has(`${f.local}|${f.prov}|${f.periodo}`) && entrega.has(`${f.local}|${f.prov}|${mesMas(f.periodo, -1)}`)) g.sinAlbaran++;
  }
  for (const p of pedidos) {
    if (p.prueba || !["APPROVED", "RECEIVED", "RECEIVED_ISSUES", "RECONCILED"].includes(p.estado)) continue;
    const g = grupo(String(p.creado_en).slice(0, 7), p.local, (deNombre.get(claveProveedor(p.proveedor)) || {}).prov || claveProveedor(p.proveedor), p.proveedor); g.pedidos++;
    if (p.estado === "APPROVED" && hoy > sumarDias(p.entrega_deseada || String(p.creado_en).slice(0, 10), DIAS_PEDIDO)) g.pedidosTarde++;
  }
  const sale = (l) => !ver?.length || ver.includes(l); recuentos = recuentos.filter((x) => sale(x.local)); locales = locales.filter((l) => sale(l.local));
  const filas = [...grupos.values()].filter((g) => sale(g.local)).map((g) => ({ ...g, ...parada(g) }));
  const meses = []; for (let p = mesHoy; p >= DESDE; p = mesMas(p, -1)) meses.push(resumenMes(p, filas.filter((g) => g.periodo === p), recuentos, locales));
  const pend = filas.filter((g) => g.periodo >= DESDE && g.periodo <= mesHoy);
  const tarea = (tipo, campo) => { const l = pend.filter((g) => g[campo] > 0); return l.length ? { tipo, n: new Set(l.map((g) => g.prov)).size, docs: l.reduce((s, g) => s + g[campo], 0), importe: l.reduce((s, g) => s + (g.importes[campo] || 0), 0), meses: [...new Set(l.map((g) => g.periodo))].sort().reverse() } : null; };
  return { hoy, ultimo, meses, filas: pend.sort((a, b) => ORDEN[a.estado] - ORDEN[b.estado] || b.importes.pedir + b.importes.falta - a.importes.pedir - a.importes.falta || a.proveedor.localeCompare(b.proveedor, "es")),
    tareas: [recepciones.filter((x) => sale(x.local)).length && { tipo: "revision", n: recepciones.filter((x) => sale(x.local)).length, meses: [] }, tarea("pedido", "pedidosTarde"), tarea("pedir", "pedir"), tarea("falta", "falta"), tarea("unir", "unir"), tarea("extracto", "extracto"), tarea("fecha", "sin_fecha")].filter(Boolean) };
}
const ORDEN = { mal: 0, aviso: 1, espera: 2, bien: 3 };
const cu = (n, uno, varios) => `${n} ${n === 1 ? uno : varios}`;
const fechaCorta = (iso) => { const [, m, d] = iso.split("-").map(Number); return `${d} de ${["enero", "febrero", "marzo", "abril", "mayo", "junio", "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre"][m - 1]}`; };

/** Dónde se ha parado el hilo de un proveedor en un local, con UN solo motivo. paso: 1 pedido, 2 albarán, 3 factura, 4 pago. */
export function parada(g) {
  if (g.pedidosTarde) return { estado: "mal", paso: 2, dice: g.pedidosTarde === 1 ? "Hay un pedido sin llegar" : `Hay ${g.pedidosTarde} pedidos sin llegar` };
  if (g.pedir) return { estado: "mal", paso: 3, dice: `No ha llegado la factura de ${cu(g.pedir, "albarán", "albaranes")}` };
  if (g.falta) return { estado: "mal", paso: 4, dice: g.falta === 1 ? "Una factura vencida, y no se ve el pago" : `${g.falta} facturas vencidas, y no se ve el pago` };
  if (g.revisar) return { estado: "aviso", paso: 3, dice: "Su factura está en Pendientes de revisión" };
  if (g.unir) return { estado: "aviso", paso: 3, dice: `Ya hay factura: falta unirle ${cu(g.unir, "albarán", "albaranes")}` };
  if (g.sin_fecha) return { estado: "aviso", paso: 4, dice: g.sin_fecha === 1 ? "No se sabe cuándo se paga" : `${g.sin_fecha} sin fecha de pago` };
  if (g.sinAlbaran) return { estado: "aviso", paso: 2, dice: "Suele entregar con albarán y este mes no hay ninguno" };
  if (g.extracto) return { estado: "espera", paso: 4, dice: "Falta el extracto del banco para ver el pago" };
  if (g.espera) return { estado: "espera", paso: 3, dice: "La factura llega a primeros del mes siguiente" };
  if (g.toca) return { estado: "espera", paso: 4, dice: `Se paga el ${fechaCorta(g.vence)}` };
  if (g.pedidos && !g.albaranes && !g.facturas) return { estado: "espera", paso: 2, dice: "Pedido, aún no ha llegado" };
  return { estado: "bien", paso: 5, dice: "Todo pagado" };
}

const suma = (l, k) => l.reduce((s, g) => s + g[k], 0);
function pasosDe(l, recuentos, periodo, local = null) {
  const r = recuentos.filter((x) => String(x.dia).slice(0, 7) === periodo && (!local || x.local === local));
  return { inventario: r.length, pedido: suma(l, "pedidos"), albaran: suma(l, "albaranes"), factura: suma(l, "facturas"), pagada: suma(l, "pagadas"),
    pedidosTarde: suma(l, "pedidosTarde"), pedir: suma(l, "pedir"), unir: suma(l, "unir"), revisar: suma(l, "revisar"), falta: suma(l, "falta"), extracto: suma(l, "extracto"), espera: suma(l, "espera"), toca: suma(l, "toca"), sinFecha: suma(l, "sin_fecha"),
    porMirar: l.filter((g) => ["mal", "aviso"].includes(g.estado)).length };
}
function resumenMes(periodo, filas, recuentos, locales) {
  const nombres = [...new Set([...locales.map((l) => l.local), ...filas.map((g) => g.local)])];
  return { periodo, pasos: pasosDe(filas, recuentos, periodo), proveedoresPedir: new Set(filas.filter((g) => g.pedir).map((g) => g.prov)).size,
    locales: nombres.map((local) => ({ local, pasos: pasosDe(filas.filter((g) => g.local === local), recuentos, periodo, local) })).filter((x) => x.pasos.albaran || x.pasos.factura || x.pasos.pedido || x.pasos.inventario) };
}
