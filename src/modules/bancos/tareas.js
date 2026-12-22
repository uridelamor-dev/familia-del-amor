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

/** Con qué se contesta de una vez: mismo concepto, mismo sentido, misma cuenta, sin contar números. */
export const grupoIgual = (m) => [m.cuenta_id, Number(m.importe) < 0 ? "-" : "+", normal(m.concepto).replace(/\b[A-Z]*\d[A-Z0-9]*\b/g, "").replace(/ +/g, " ").trim() || normal(m.concepto)].join("|");

/** Lo que el panel puede guardar sin preguntar nada más, o null. */
export function accionSegura(m, propuesta) {
  if (Number(m.importe) < 0 && m.propuesta_clara) return { tipo: "factura", facturas: [Number(m.propuesta_clara.id)] };
  if (propuesta?.ids?.length && Number(propuesta.diferencia || 0) === 0) return { tipo: "factura", facturas: propuesta.ids.map(Number) };
  if (m.entre_empresas) return { tipo: "clasificar", categoria: ENTRE_CUENTAS };
  if (m.pareja && !m.traspaso_con) return { tipo: "pareja", opuesto: Number(m.pareja.id) };
  const n = m.nomina_propuesta, s = m.sugerencia || {};
  if (m.revision_nomina || n) {
    const local = s.local || n?.local, periodo = s.periodo || n?.periodo;
    return local && periodo ? { tipo: "clasificar", categoria: gastos[2], local, periodo } : null;
  }
  if (m.fijo || !s.categoria || s.categoria === PAGO || s.categoria === "Traspaso interno") return null;
  if (conLocal.has(s.categoria) && !s.local) return null;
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
  if (pista(m)) return "que";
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

/** Todo lo de un mes repartido en tareas, con lo que la pantalla necesita y nada más. */
export function repartirTareas({ movimientos, propuestas = [], proveedores = [], hoy }) {
  const porId = new Map(propuestas.map((p) => [Number(p.movimiento_id), p]));
  return movimientos.map((m) => {
    const p = porId.get(Number(m.id)), tarea = tareaDe(m, p);
    const x = { ...m, tarea };
    for (const k of ["huella", "importacion_id", "saldo"]) delete x[k];
    if (tarea === "ok") x.accion = accionSegura(m, p);
    if (tarea === "ok" && p) x.propuesta = { proveedor: p.proveedor, ids: p.ids };
    if (tarea === "que" || tarea === "uriel") { x.parece = pista(m); x.igual = grupoIgual(m); }
    if (tarea === "fac") {
      x.proveedor = proveedorDe(m, proveedores);
      x.toca = tocaPedir(m.fecha, hoy);
      x.pedida = m.aviso_factura?.estado === "reclamada";
    }
    return x;
  });
}

const euros = (centimos) => (Math.abs(Number(centimos)) / 100).toLocaleString("es-ES", { minimumFractionDigits: 2, maximumFractionDigits: 2, useGrouping: "always" }) + " €";
const diaMes = (f) => f.slice(8, 10) + "-" + f.slice(5, 7);
export const lineaFactura = (m) => `${m.proveedor}, recibo del ${diaMes(m.fecha)}, ${euros(m.importe)}`;

/** Las que hay que pedir: ha pasado el mes, nadie las ha pedido y no hay ninguna del mismo importe. */
export const facturasParaPedir = (tareas, desde = INICIO_PEDIR_FACTURAS) => tareas.filter((m) =>
  m.tarea === "fac" && m.toca && !m.pedida && !Number(m.coincidencias) && m.fecha >= desde);

/** El WhatsApp para Silvia, o null si no falta ninguna. Las de más dinero primero. */
export function mensajeFacturas(lista, { tope = 40, enlace = "https://familiadelamor.org/panel/#bancos" } = {}) {
  if (!lista.length) return null;
  const orden = [...lista].sort((a, b) => Math.abs(b.importe) - Math.abs(a.importe) || a.fecha.localeCompare(b.fecha));
  const dentro = orden.slice(0, tope), fuera = orden.slice(tope);
  const porTitular = new Map();
  for (const m of dentro) porTitular.set(m.empresa, [...(porTitular.get(m.empresa) || []), m]);
  const bloques = [...porTitular].map(([t, ms]) => `*${t}*\n${ms.map((m) => "• " + lineaFactura(m)).join("\n")}`);
  const resto = fuera.length ? `\n\nY ${fuera.length} más de importes pequeños (${euros(fuera.reduce((s, m) => s + Math.abs(Number(m.importe)), 0))} en total). Las tienes todas en el panel.` : "";
  return `Hola, Silvia 👋\n\nNos faltan estas facturas:\n\n${bloques.join("\n\n")}${resto}\n\nCuando las hayas pedido por correo, márcalo en *Contabilidad → Bancos* y no te las volveré a recordar:\n${enlace}`;
}
