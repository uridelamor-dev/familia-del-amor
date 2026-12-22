// Las tres tareas de Silvia en Bancos. PURO: recibe movimientos ya leídos y dice en qué montón van.
//
//   ok   → el panel ya sabe qué es y tiene todos los datos: solo hay que confirmarlo.
//   que  → hay que decir qué es ese dinero.
//   fac  → es un pago a proveedor y falta enlazar su factura.
//
// Regla de Uriel (dic 2026): TODO pago a proveedor lleva factura. Solo se cierra sin ella si
// alguien lo confirma a mano, y queda escrito quién. Y se pide cuando ha pasado UN MES desde el
// recibo: antes, lo normal es que todavía esté por llegar.
import { gastos, ingresos, conLocal, conPeriodo, modelos, MODELO_PENDIENTE } from "./clasificacion.js";
import { proveedorEnConcepto } from "./importacion.js";
import { emparejarCuentas, mismoDia, sinNombre } from "./entre-cuentas.js";

export const INICIO_PEDIR_FACTURAS = "2026-11-01";
export const ENTRE_CUENTAS = "Transferencia entre cuentas";
const PAGO = "Pago a proveedor";
const normal = (s) => String(s || "").normalize("NFD").replace(/\p{M}/gu, "").toUpperCase().replace(/[^A-Z0-9]+/g, " ").trim();

/** La misma cuenta que «Movimientos por revisar»: lo hecho, hecho está. */
export const resuelto = (m) => !!(m.factura_id || m.resumen_id || m.traspaso_con || m.automatico_id
  || (m.revisado && m.categoria !== PAGO));

/** Un mes natural después: un recibo del 31 de enero vence el 28 de febrero, no el 3 de marzo. */
export function unMesDespues(fecha) {
  const [a, m, d] = String(fecha).split("-").map(Number);
  const ultimo = new Date(Date.UTC(a, m + 1, 0)).getUTCDate();
  return new Date(Date.UTC(a, m, Math.min(d, ultimo))).toISOString().slice(0, 10);
}
export const tocaPedir = (fecha, hoy) => unMesDespues(fecha) <= hoy;

// Conceptos que no son compras aunque salgan de la cuenta: no van a tener factura de proveedor.
const pistasSalida = [
  [gastos[11], /\b(RET EFECTIVO|RETIRADA|REINTEGRO|CAJERO)\b/],
  [gastos[10], /\b(EMBARGO|MULTA)\b/],
  [gastos[6], /\b(AJUNTAMENT|AYUNTAMIENTO|XALOC|DIPUTACIO)\b/],
  [gastos[5], /\b(IMPUESTOS?|HACIENDA)\b/],
  [gastos[8], /\b(SEGUROS?|FIATC|MYBOX|CASER|MUTUA)\b/],
  [ENTRE_CUENTAS, /\b(TRASPAS[A-Z]*|TRANSFERENCIA A (?:DEL AMOR|URIEL|PILAR AYLLON|MATEU? DEL AMOR|MATEO DEL AMOR))\b/],
];
const pistasEntrada = [
  [ingresos[0], /\b(REMESA DE COMERCIOS|LIQ(?:UIDACION)? TPV|ABONO TPV)\b/],
  [ingresos[2], /\bEFECTIVO\b/],
  [ENTRE_CUENTAS, /\b(TRASPAS[A-Z]*|DEL AMOR URIEL|MATE[OU] DEL AMOR|PILAR AYLLON|URIEL DEL AMOR)\b/],
  [ingresos[3], /\b(AMAZON|DEVOLUCION|ABONO COMPRA)\b/],
];
const sinDestinatario = /^(?:BIZUM|PAGARE|PAGO TRANSFERENCIAS?|TRANSFERENCIAS? (?:REALIZADA|RECIBIDA|A)\b|TRANSF\b|TRANSFER INMEDIATA|PRES \d|U\d+ URIEL|A COMPTE|A CTA|PRESTAMO)/;

/** Qué parece, solo por el concepto. null si no hay pista: nunca se inventa. */
export function pista(m) {
  const s = m.sugerencia?.categoria;
  if (s && s !== PAGO) return s === "Traspaso interno" ? ENTRE_CUENTAS : s;
  const texto = normal(m.concepto);
  return (Number(m.importe) < 0 ? pistasSalida : pistasEntrada).find(([, re]) => re.test(texto))?.[0] || null;
}

// Lo que el concepto dice tan claro que basta con confirmarlo, y no necesita local.
const claras = new Set([gastos[5], gastos[6], gastos[8], gastos[10], ENTRE_CUENTAS]);
function pistaClara(m) {
  if (m.clasificacion_nota || m.nomina_propuesta || m.revision_nomina || Number(m.coincidencias) > 0) return null;
  const c = pista(m);
  return claras.has(c) || c === ingresos[3] && /\bAMAZON\b/.test(normal(m.concepto)) ? c : null;
}
// Participaciones de fondos: salen de la cuenta, pero no son una compra a un proveedor.
const esFondo = (m) => /^COMP(?:RA)? (?:LU\d{8,}|ES\d{9,}|FC[A-Z]+)/.test(normal(m.concepto));
// «Fra. 6902» dice que es una factura, pero no de quién.
const facturaSinNombre = (m) => /^(?:FRAS?|FACTURAS?|A C FRAS?)\b/.test(normal(m.concepto));

/** Con qué se contesta de una vez: mismo concepto, mismo sentido, misma cuenta, sin contar números. */
export const grupoIgual = (m) => [m.cuenta_id, Number(m.importe) < 0 ? "-" : "+", normal(m.concepto).replace(/\b[A-Z]*\d[A-Z0-9]*\b/g, "").replace(/ +/g, " ").trim() || normal(m.concepto)].join("|");

/** Una respuesta se recuerda para otro mes solo si el concepto dice algo: «Transferencia realizada», no. */
export const seRecuerda = (m, categoria) => ![PAGO, "Otros", "Por revisar", gastos[2]].includes(categoria)
  && !sinNombre(m.concepto) && grupoIgual(m).split("|")[2].replace(/[^A-Z]/g, "").length >= 5;

/** Lo que el panel puede guardar sin preguntar nada más, o null. */
export function accionSegura(m, propuesta) {
  if (Number(m.importe) < 0 && m.propuesta_clara) return { tipo: "factura", facturas: [Number(m.propuesta_clara.id)] };
  if (propuesta?.ids?.length && Number(propuesta.diferencia || 0) === 0) return { tipo: "factura", facturas: propuesta.ids.map(Number) };
  if (m.entre_empresas) return { tipo: "clasificar", categoria: ENTRE_CUENTAS };
  if (m.pareja && !m.traspaso_con) return { tipo: "pareja", opuesto: Number(m.pareja.id) };
  if (m.par) return { tipo: "clasificar", categoria: ENTRE_CUENTAS, nota: m.par.nota };
  const n = m.nomina_propuesta, s = m.sugerencia || {};
  if (m.revision_nomina || n) {
    const local = s.local || n?.local, periodo = s.periodo || n?.periodo;
    return local && periodo ? { tipo: "clasificar", categoria: gastos[2], local, periodo } : null;
  }
  if (m.fijo) return null;
  const clara = pistaClara(m), seguro = s.categoria && s.categoria !== PAGO && s.categoria !== "Traspaso interno" && !(conLocal.has(s.categoria) && !s.local);
  if (!seguro) {
    const r = m.recordada, categoria = r?.categoria || clara;
    return categoria ? { tipo: "clasificar", categoria, local: r?.local || null, recordada: !!r,
      periodo: conPeriodo.has(categoria) ? s.periodo || String(m.fecha).slice(0, 7) : null,
      modelo: categoria === gastos[5] ? (modelos.includes(s.modelo) ? s.modelo : MODELO_PENDIENTE) : null } : null;
  }
  return { tipo: "clasificar", categoria: s.categoria, local: s.local || null,
    periodo: conPeriodo.has(s.categoria) ? s.periodo || String(m.fecha).slice(0, 7) : null,
    modelo: s.categoria === gastos[5] ? (modelos.includes(s.modelo) ? s.modelo : MODELO_PENDIENTE) : null };
}

export function tareaDe(m, propuesta) {
  if (resuelto(m)) return "hecho";
  if (m.pregunta) return "uriel";
  if (accionSegura(m, propuesta)) return "ok";
  if (Number(m.importe) > 0) return "que";
  // Alguien ya ha dicho que es un proveedor: solo le falta la factura.
  if (m.categoria === PAGO && m.revisado) return "fac";
  if (m.fijo) return "fac";
  if (m.revision_nomina || m.nomina_propuesta || m.sin_factura || m.transferencia_pendiente) return "que";
  if (pista(m) || esFondo(m)) return "que";
  if (Number(m.coincidencias) > 0) return "fac";
  return sinDestinatario.test(normal(m.concepto)) ? "que" : "fac";
}

const limpio = (concepto) => String(concepto || "")
  .replace(/^COMPRA TARJ\.?\s*\S*X{3,}\S*\s*/i, "").replace(/^(ADEUDO RECIBO|ADEUDO|RECIBO|COMPRA|PAGO A|TELEFONOS)\s+/i, "")
  .replace(/[-*]\s*[A-Z0-9]{8,}.*$/i, "").replace(/\s{2,}/g, " ").trim().slice(0, 60) || String(concepto || "");

/** El proveedor del catálogo que nombra el concepto; si no hay UNO claro, el texto del banco. */
export function proveedorDe(m, proveedores = []) {
  if (m.fijo) return m.fijo;
  if (m.aviso_factura?.proveedor) return m.aviso_factura.proveedor;
  const nombres = proveedores.filter((f) => proveedorEnConcepto(m, f));
  const claves = new Set(nombres.map((f) => f.nif || normal(f.proveedor)));
  return claves.size === 1 ? nombres[0].proveedor : limpio(m.concepto);
}

// Dónde está la factura: en la web de quien cobra, en un ticket de caja o en el correo del proveedor.
const porInternet = /\b(REPLIT|ANTHROPIC|APPLE COM|ELEVENLABS|FACEBK|GOOGLE|NETFLIX|SPOTIFY|PRIME VIDEO|OPENAI|HIGGSFIELD|VIDDO|GTRANSLATE|AMAZON)\b/;
export const PEQUENO = 3000;
/** «web», «ticket» o «factura», por proveedor: cuarenta compras de 25 € en la frutería son tickets. */
export function claseFactura(m, suyos) {
  const texto = normal(m.concepto), media = suyos.reduce((s, x) => s + Math.abs(Number(x.importe)), 0) / suyos.length;
  if (porInternet.test(texto)) return "web";
  if (m.fijo || /^ADEUDO\b/.test(texto)) return "factura";
  return suyos.every((x) => Math.abs(Number(x.importe)) < PEQUENO) || suyos.length >= 5 && media < 5000 ? "ticket" : "factura";
}

/** Cargos calcados (misma cuenta, día, concepto e importe): pueden ser dos facturas o un cobro repetido. */
function calcados(movimientos) {
  const por = new Map();
  for (const m of movimientos) if (Number(m.importe) <= -PEQUENO) {
    const k = [m.cuenta_id, m.fecha, normal(m.concepto), m.importe].join("|");
    por.set(k, [...(por.get(k) || []), m]);
  }
  return new Map([...por.values()].filter((g) => g.length > 1).flatMap((g) => g.map((m) => [String(m.id), g.length])));
}

const diaMes = (f) => f.slice(8, 10) + "-" + f.slice(5, 7);
const abierto = (m) => !resuelto(m) && !m.pregunta;
/**
 * Todo lo de un mes repartido en tareas, con lo que la pantalla necesita y nada más.
 * `recordadas`: Map grupoIgual → {categoria, local}. `recibos`: Map id → {sueltas, falta} del panel.
 */
export function repartirTareas({ movimientos, propuestas = [], proveedores = [], recordadas = new Map(), recibos = new Map(), cuentas = [], hoy }) {
  const porId = new Map(propuestas.map((p) => [Number(p.movimiento_id), p])), cuenta = new Map(cuentas.map((c) => [String(c.id), c]));
  const pares = emparejarCuentas(movimientos.filter((m) => abierto(m) && !m.pareja && !m.fijo && !m.nomina_propuesta && !porId.has(Number(m.id)))), iguales = calcados(movimientos);
  const nombreCuenta = (id) => { const c = cuenta.get(String(id)); return c ? c.banco + " " + c.ultimos4 : "otra cuenta"; };
  const filas = movimientos.map((m) => {
    const p = porId.get(Number(m.id)), x = { ...m }, o = pares.get(String(m.id));
    for (const k of ["huella", "importacion_id", "saldo"]) delete x[k];
    if (o) x.par = { id: Number(o.id), cuenta_id: o.cuenta_id, nota: `Traspaso con ${nombreCuenta(o.cuenta_id)} del ${diaMes(o.fecha)}` };
    x.recordada = abierto(m) ? recordadas.get(grupoIgual(m)) || null : null;
    x.tarea = tareaDe(x, p);
    if (x.tarea === "fac") {
      x.proveedor = proveedorDe(m, proveedores);
      if (facturaSinNombre(m) && !m.revisado && !m.aviso_factura && !Number(m.coincidencias) && x.proveedor === limpio(m.concepto)) { x.tarea = "que"; x.parece = PAGO; delete x.proveedor; }
    }
    if (x.tarea === "ok") {
      x.accion = accionSegura(x, p);
      if (p) x.propuesta = { proveedor: p.proveedor, ids: p.ids, conAbonos: !!p.conAbonos };
    }
    if (x.tarea === "que" || x.tarea === "uriel") {
      x.parece ??= pista(m); x.igual = grupoIgual(m);
      x.pistas = esFondo(m) ? ["Parece la compra de un fondo de inversión."] : mismoDia(m, movimientos).map((y) =>
        `El mismo día ${Number(y.importe) > 0 ? "entró" : "salió"} ese importe en ${nombreCuenta(y.cuenta_id)}: ${y.concepto}`);
    }
    return x;
  });
  const deProveedor = new Map();
  for (const x of filas) if (x.tarea === "fac") deProveedor.set(x.proveedor, [...(deProveedor.get(x.proveedor) || []), x]);
  for (const x of filas) if (x.tarea === "fac") {
    x.toca = tocaPedir(x.fecha, hoy);
    x.pedida = x.aviso_factura?.estado === "reclamada";
    x.clase = claseFactura(x, deProveedor.get(x.proveedor));
    x.repetido = x.clase === "factura" ? iguales.get(String(x.id)) || 0 : 0;
    const r = recibos.get(String(x.id));
    x.sueltas = r?.sueltas || 0; x.falta = r?.falta || null;
  }
  return filas;
}

const euros = (centimos) => (Math.abs(Number(centimos)) / 100).toLocaleString("es-ES", { minimumFractionDigits: 2, maximumFractionDigits: 2, useGrouping: "always" }) + " €";
const extra = (m) => m.repetido ? ` (cobrado ${m.repetido} veces ese día: pregunta si está repetido)` : m.falta ? ` (nos faltan facturas por ${euros(m.falta.falta)}; el resto está)` : "";
export const lineaFactura = (m) => `${m.proveedor}, recibo del ${diaMes(m.fecha)}, ${euros(m.importe)}` + extra(m);

/** Las que hay que pedir: ha pasado el mes, nadie las ha pedido y no hay ninguna del mismo importe. */
export const facturasParaPedir = (tareas, desde = INICIO_PEDIR_FACTURAS) => tareas.filter((m) =>
  m.tarea === "fac" && (m.clase || "factura") === "factura" && m.toca && !m.pedida && !Number(m.coincidencias) && m.fecha >= desde);

const lineaProveedor = (ms) => ms.length === 1 ? lineaFactura(ms[0])
  : `${ms[0].proveedor}, ${ms.length} recibos: ` + [...ms].sort((a, b) => a.fecha.localeCompare(b.fecha)).map((m) => `${diaMes(m.fecha)} ${euros(m.importe)}` + extra(m)).join("; ");

/** El WhatsApp para Silvia, o null si no falta ninguna. Una línea por proveedor, los de más dinero primero. */
export function mensajeFacturas(lista, { tope = 40, enlace = "https://familiadelamor.org/panel/#bancos" } = {}) {
  if (!lista.length) return null;
  const suma = (ms) => ms.reduce((s, m) => s + Math.abs(Number(m.importe)), 0), por = new Map();
  for (const m of lista) { const k = m.empresa + "|" + m.proveedor; por.set(k, [...(por.get(k) || []), m]); }
  const orden = [...por.values()].sort((a, b) => suma(b) - suma(a)), dentro = orden.slice(0, tope), fuera = orden.slice(tope).flat();
  const porTitular = new Map();
  for (const ms of dentro) porTitular.set(ms[0].empresa, [...(porTitular.get(ms[0].empresa) || []), ms]);
  const mirar = [...new Set(lista.filter((m) => m.sueltas && !m.falta).map((m) => m.proveedor))];
  const antes = mirar.length ? `\n\nAntes de pedir, mira en el panel: de estos tenemos facturas sin enlazar: ${mirar.join(", ")}.` : "";
  const bloques = [...porTitular].map(([t, gs]) => `*${t}*\n${gs.map((ms) => "• " + lineaProveedor(ms)).join("\n")}`);
  const resto = fuera.length ? `\n\nY ${fuera.length} más de importes pequeños (${euros(suma(fuera))} en total). Las tienes todas en el panel.` : "";
  return `Hola, Silvia 👋\n\nNos faltan estas facturas:\n\n${bloques.join("\n\n")}${resto}${antes}\n\nCuando las hayas pedido por correo, márcalo en *Contabilidad → Bancos* y no te las volveré a recordar:\n${enlace}`;
}
