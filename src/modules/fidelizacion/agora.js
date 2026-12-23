// Fidelización con Ágora — Fase 1. PURO: sin BD, sin Express, sin red.
//
// QUÉ HACE ÁGORA Y QUÉ HACEMOS NOSOTROS, según la Guía del Integrador 8.7.2:
//
//   1. El camarero escanea el carnet. Ágora hace un GET a nuestra URL con el `member_id` dentro.
//      Contestamos 200 con { MemberId, DisplayText, Rewards } — o 404 si no es nadie.
//   2. Al cerrar la factura, Ágora nos la manda entera por POST. Contestamos 200 con
//      { Status: "accepted", PrinterText }.
//
// LO QUE HAY QUE TENER PRESENTE TODO EL RATO: **un 4xx, un 5xx o no contestar IMPIDEN CERRAR LA
// FACTURA**. Nuestra API está en el camino de la caja. Por eso aquí no hay ni una ruta que pueda
// devolver un error por algo que no sea culpa de la petición: si el socio no existe, si el JSON
// trae algo que no esperábamos o si la factura ya estaba, se acepta y se anota. El camarero
// siempre puede desasociar al participante y cobrar sin fidelización, pero eso es un paso manual
// en hora punta y no debería hacer falta nunca por un fallo nuestro.
//
// CERO PREMIOS TODAVÍA. `Rewards` es SIEMPRE `[]`. Esto sirve para identificar clientes, recibir
// facturas reales y contar visitas. Los premios llegan cuando sepamos cómo es el JSON.
//
// MULTILOCAL. Cada establecimiento tiene su propia integración, su propio token y sus propias
// facturas. La FUENTE DE VERDAD de a qué local pertenece una factura es EL TOKEN: la fila de
// `fid_integraciones` que se encuentra por su hash lleva el local escrito, y de ahí sale todo lo
// que se guarda. Ningún local viaja jamás en el cuerpo ni en la query de una ruta externa.

import { descuentoPromocionCentimos } from './descuento-promocion.js';
import { esLocalCanonico } from "../facturas/local-canonico.js";
import { evaluarFactura, planConsumo, planCaducidad, claveMov, caducaEn, rewardsAplicados,
         rewardVigente, importePagado } from "./puntos.js";
import { elegible as promoElegible, promoEnLocal, idPromoDeReward, rewardsCoincidenConPromo, EXPLICACION as PROMO_EXPLICA } from "./promos.js";

/**
 * La factura NO se puede cerrar y hay que decírselo a Ágora.
 *
 * Se reserva para lo que el camarero puede arreglar en la barra en un segundo: quitar el descuento
 * o desasociar a un socio. Lanzarla deshace la transacción entera, así que ni un punto se consume.
 */
export class FacturaRechazada extends Error {
  constructor(motivo, razon) { super(motivo); this.name = "FacturaRechazada"; this.motivo = motivo; this.razon = razon; }
}

/** Fase 1: nunca hay premios. Congelado para que no se pueda cambiar por accidente. */
export const REWARDS_FASE_1 = Object.freeze([]);

/** El prefijo de las claves de idempotencia. Lleva versión: si algún día cambia la forma de
 *  calcularlas, las viejas no se confunden con las nuevas. */
export const IDEM_V = "fid:v1";

/** Versión del algoritmo que compone una clave cuando NO viene GlobalId. Va dentro de la clave:
 *  si algún día se calcula de otra forma, las viejas no se confunden con las nuevas. */
export const ALGO_DEBIL = "v1";

/** Un local, reducido a algo que cabe en una clave sin ambigüedad. */
export const localSlug = (l) => String(l || "").toLowerCase().normalize("NFD")
  .replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "sin-local";

/**
 * La clave de idempotencia de una factura. LLEVA EL LOCAL DENTRO, y a propósito.
 *
 * La guía no garantiza que el GlobalId sea único entre locales distintos. Si no lo fuera y la
 * clave fuese solo el GlobalId, el día que el piloto se amplíe la factura de un local taparía la
 * de otro: la segunda se vería como un reenvío, no apuntaría ni una visita y no daría ningún
 * error. Meter el local cuesta nada y cierra ese agujero antes de que exista.
 */
export function claveDeFactura(local, tipo, globalId) {
  return `${localSlug(local)}|${tipo}|${globalId}`;
}

export const MAX_CUERPO = 4 * 1024 * 1024;
export const MAX_POR_MINUTO = 120;      // una barra llena cierra muchas facturas seguidas
// La clave de un local NO caduca (Uriel, 23 dic 2026): vale hasta que Dirección la anule. Con 90 días
// se apagaban solas y nadie se enteraba (Lloret, el 9 de diciembre). Avisa `avisos-conexion.js`.
export const VIDA_DIAS = null;

/** Estados en los que puede quedar una factura recibida. */
export const ESTADOS = Object.freeze({
  ACEPTADA: "aceptada",
  REPETIDA: "repetida",           // mismo GlobalId y mismo cuerpo: un reenvío
  CONFLICTO: "conflicto",         // mismo GlobalId, cuerpo distinto
});

/**
 * La factura venía con un socio que no existe.
 *
 * Se lanza para que la transacción se DESHAGA entera y el manejador conteste 404, que es lo que
 * pide la guía: «en caso de que el identificador de participante no sea válido, el servidor deberá
 * devolver un código de respuesta 404 Not Found».
 *
 * Lleva solo hashes, nunca el MemberId.
 */
export class MiembroDesconocido extends Error {
  constructor(miembros) {
    super("participante no válido");
    this.name = "MiembroDesconocido";
    this.code = "MIEMBRO_DESCONOCIDO";
    this.miembros = miembros;   // [{ hash, motivo }]
  }
}

// ── El token de integración ─────────────────────────────────────────────────────────────────

export function nuevoToken(rndBytes) {
  return Buffer.from(rndBytes(48)).toString("base64url");
}

/** Lo único del token que se puede enseñar después: los cuatro últimos. Ni sirve para adivinarlo
 *  ni para usarlo, y basta para saber cuál de dos tokens está puesto en el TPV. */
export function pistaToken(token) {
  const s = String(token || "");
  return s.length > 4 ? "••••" + s.slice(-4) : "••••";
}

/**
 * ¿Se puede usar esta integración ahora mismo?
 *
 * Al que llama se le contesta 404 pase lo que pase: si el token no vale, no tiene por qué saber
 * si ha caducado, si está revocado o si nunca existió. El motivo es para nuestro registro.
 */
export function estadoIntegracion(fila, { ahora = new Date().toISOString() } = {}) {
  if (!fila) return { ok: false, motivo: "token_desconocido" };
  if (fila.revocado_en) return { ok: false, motivo: "revocada" };
  if (!fila.activo) return { ok: false, motivo: "desactivada" };
  if (fila.caduca_en && String(fila.caduca_en) <= String(ahora)) return { ok: false, motivo: "caducada" };
  // El local tiene que ser uno de los establecimientos de la casa, escrito exactamente igual.
  // Antes aquí había un único local permitido; ahora lo que se comprueba es que la fila no se
  // haya quedado con un nombre que no agrupa con nada — una integración así escribiría facturas
  // en un local que no existe para el resto del sistema.
  if (!esLocalCanonico(fila.local)) return { ok: false, motivo: "local_no_canonico" };
  return { ok: true, motivo: null };
}

/**
 * LOS SIETE ESTADOS DE UNA INTEGRACIÓN. Congelados.
 *
 * No hay ninguna columna `estado`: se DERIVAN de hechos con fecha (`activada_en`, `revocado_en`,
 * `workplace_confirmado_en`…). Una columna de estado a mano se queda desincronizada del hecho que
 * dice representar —revocas y se te olvida escribirla— y entonces el panel enseña una cosa y la
 * ruta externa hace otra. Derivándola no puede haber desacuerdo: hay una sola verdad.
 */
export const ESTADOS_VERIFICACION = Object.freeze([
  "sin_configurar", "token_generado", "activa_en_verificacion",
  "activa_confirmada", "desactivada", "revocada", "caducada",
]);

/**
 * En qué punto está una integración.
 *
 * El orden de las comprobaciones importa: revocada y caducada ganan a todo, porque son estados de
 * los que no se sale. Después se separa «nunca se ha llegado a activar» (`token_generado`) de
 * «se activó y se apagó» (`desactivada`), que es la diferencia entre un token que todavía no está
 * puesto en ningún TPV y uno que sí lo está. Confundirlos hace que alguien regenere un token que
 * estaba pegado en una caja.
 */
export function estadoVerificacion(fila, { ahora = new Date().toISOString() } = {}) {
  if (!fila) return "sin_configurar";
  if (fila.revocado_en) return "revocada";
  if (fila.caduca_en && String(fila.caduca_en) <= String(ahora)) return "caducada";
  if (!fila.activo) return fila.activada_en ? "desactivada" : "token_generado";
  return fila.workplace_confirmado_en ? "activa_confirmada" : "activa_en_verificacion";
}

/**
 * QUÉ BOTONES SE PUEDEN OFRECER EN CADA ESTADO. Tabla explícita, no condiciones sueltas.
 *
 * EL FALLO QUE EVITA: con `vivo = fila && !fila.revocado_en` esparcido por la plantilla, una
 * integración APAGADA y una RECIÉN GENERADA se comportan igual, porque las dos tienen
 * `activo = false`. Y no son lo mismo: la apagada tiene su token pegado en un TPV, y ofrecer
 * «Generar token» —que suena inofensivo— lo invalidaría sin que nadie lo esperase.
 *
 * Por eso «Generar token» solo aparece donde NO hay ningún token que romper: `sin_configurar` y
 * `revocada`. En todo lo demás el botón es «Regenerar…», que avisa de lo que rompe antes de nada.
 *
 * `facturas` y `purgar` van siempre: son datos del local, no de la integración. Un local al que
 * le revocaron el token sigue teniendo sus facturas y hay que poder mirarlas.
 */
export const BOTONES_POR_ESTADO = Object.freeze({
  sin_configurar:         Object.freeze(["generar", "facturas", "purgar"]),
  token_generado:         Object.freeze(["regenerar", "activar", "revocar", "facturas", "purgar"]),
  activa_en_verificacion: Object.freeze(["regenerar", "desactivar", "revocar", "workplace", "facturas", "purgar"]),
  activa_confirmada:      Object.freeze(["regenerar", "desactivar", "revocar", "facturas", "purgar"]),
  desactivada:            Object.freeze(["regenerar", "activar", "revocar", "workplace", "facturas", "purgar"]),
  revocada:               Object.freeze(["generar", "facturas", "purgar"]),
  caducada:               Object.freeze(["regenerar", "revocar", "facturas", "purgar"]),
});

/**
 * Los botones de una fila concreta.
 *
 * `workplace` sale de la tabla si además NO hay ya un Workplace confirmado: una vez confirmado no
 * se cambia sin revocar, así que ofrecer el botón sería ofrecer un 409.
 */
export function botonesDe(fila, { ahora = new Date().toISOString() } = {}) {
  const estado = estadoVerificacion(fila, { ahora });
  const base = BOTONES_POR_ESTADO[estado] || BOTONES_POR_ESTADO.sin_configurar;
  return base.filter((b) => b !== "workplace" || !(fila && fila.workplace_id));
}

/** ¿Regenerar aquí rompe algo que ya está puesto en una caja? Decide el aviso, no el botón. */
export const regenerarRompe = (fila, opciones) => BOTONES_POR_ESTADO[estadoVerificacion(fila, opciones)]?.includes("regenerar") === true;

/**
 * ¿Cuadra el Workplace de una factura con el que confirmó Dirección?
 *
 * ⚠️ ESTO NO IDENTIFICA UNA INSTALACIÓN, y es importante no venderlo como si lo hiciera. Dos
 * instalaciones distintas de Ágora pueden repetir el mismo `Workplace.Id`, y el `Name` lo escribe
 * una persona y se puede cambiar cualquier martes. El JSON entrante no trae nada que permita
 * distinguir criptográficamente una caja de otra.
 *
 * Lo que SÍ sirve: avisar de una discrepancia CONOCIDA —el token de un local pegado en un TPV que
 * manda otro Workplace—. Es un detector de errores de instalación, no una garantía.
 *
 * La identidad operativa de verdad es la cadena entera: el local canónico que eligió Dirección, el
 * token único que se generó para él, la instalación manual en el TPV, y esto como comprobación
 * añadida encima.
 */
export function discrepanciaWorkplace(fila, observado) {
  const confirmado = fila && fila.workplace_id != null ? String(fila.workplace_id) : null;
  const visto = observado != null && observado !== "" ? String(observado) : null;
  if (!confirmado) return { hay: false, motivo: "sin_confirmar" };
  if (!visto) return { hay: false, motivo: "la_factura_no_trae_workplace" };
  if (confirmado !== visto) return { hay: true, motivo: "workplace_distinto" };
  return { hay: false, motivo: null };
}

export function caducidadDesde(iso, dias = VIDA_DIAS) {
  if (dias == null) return null;
  const d = new Date(iso);
  d.setDate(d.getDate() + dias);
  return d.toISOString();
}

// ── La validación del socio ─────────────────────────────────────────────────────────────────

/**
 * Lo que lee el camarero en su pantalla. NUNCA lleva teléfono ni correo.
 *
 * Lleva el nombre de pila porque es lo que hace útil el aviso —«Marta, 7 visitas» le dice a quien
 * está detrás de la barra que tiene delante a una clienta habitual— y porque esa persona está ahí
 * mismo. El apellido, el teléfono y el correo no aportan nada en ese momento y sí serían un dato
 * de más en una pantalla que ve todo el turno.
 */
export function textoParaCamarero(qr, { visitas = 0 } = {}) {
  const pila = String(qr?.nombre || "").trim().split(/\s+/)[0] || "";
  const quien = pila ? pila.slice(0, 24) : "Socio";
  if (!visitas) return `${quien} · primera visita`;
  return `${quien} · ${visitas} visita${visitas === 1 ? "" : "s"}`;
}

/** La respuesta exacta de la guía. `Rewards` es `[]` y en esta fase no puede ser otra cosa. */
export function respuestaMiembro(qr, { visitas = 0, rewards = null } = {}) {
  return {
    MemberId: String(qr.token),
    DisplayText: textoParaCamarero(qr, { visitas }),
    // Sin `rewards` explícitos, la lista VACÍA de siempre. Es el valor por defecto a propósito:
    // ofrecer un descuento es una decisión que se toma en un sitio y se pasa aquí, nunca algo que
    // aparezca porque nadie lo desactivó.
    Rewards: rewards && rewards.length ? rewards : [...REWARDS_FASE_1],
  };
}

/**
 * El carnet por su número INTERNO, para el panel (la ficha de un socio). No resuelve nada que
 * escriba nadie en una barra: es un id que el propio panel ya tenía. Vive aquí para que todas
 * las consultas de fidelización a `pro_qr` sigan en este módulo.
 */
export async function carnetPorId(x, id) {
  if (!/^[1-9]\d*$/.test(String(id || ""))) return null;
  return (await x.get("SELECT * FROM pro_qr WHERE id = ? AND clase = 'carnet'", [Number(id)])) || null;
}

/**
 * LA ÚNICA FUNCIÓN QUE RESUELVE UN PARTICIPANTE. La usan la ruta de Ágora y «Buscar socio».
 *
 * EL FALLO QUE ORIGINA ESTO: había dos caminos. La ruta de Ágora consultaba `WHERE token = ?` y
 * nada más, así que el código de ocho dígitos —el que va impreso junto al QR, el que teclea el
 * camarero cuando el papel viene arrugado— no encontraba a nadie y Ágora recibía un 404. El
 * kiosco de la barra sí resolvía los dos desde el principio, con `normalizarEntrada`. Dos caminos
 * para la misma pregunta es como se llega a que uno de los dos se quede atrás.
 *
 * `normalizar` se inyecta —es `normalizarEntrada` de promos— para no duplicar aquí la lógica de
 * qué es un token y qué es un código. Es la misma que usa la tablet.
 *
 * EL IDENTIFICADOR SE TRATA SIEMPRE COMO TEXTO. `Number("00042318")` es `42318`: un carnet con
 * ceros delante dejaría de encontrarse, y el fallo aparecería en uno de cada diez.
 *
 * Devuelve `{ ok, qr }` o `{ ok: false, motivo }`. El motivo es para nuestro registro; a quien
 * pregunta se le contesta 404 sin decir cuál de todos es.
 */
export async function resolverMiembro(x, entrada, { normalizar, ahora = new Date().toISOString() }) {
  const e = normalizar(entrada);
  if (!e) return { ok: false, motivo: "formato_no_reconocido", qr: null };

  // La columna se elige por el TIPO que ha dicho `normalizarEntrada`, no por el contenido: así no
  // hay forma de que un valor acabe comparándose contra la columna que no le toca.
  const columna = e.tipo === "token" ? "token" : "codigo";
  const qr = await x.get(
    `SELECT id, clase, nombre, token, codigo, anulado_en, caduca_en FROM pro_qr WHERE ${columna} = ?`,
    [String(e.valor)]);

  const util = carnetUtilizable(qr, { ahora });
  if (!util.ok) return { ok: false, motivo: util.motivo, qr: null, entradaTipo: e.tipo };
  return { ok: true, motivo: null, qr, entradaTipo: e.tipo };
}

/** ¿Sirve este carnet para identificar a alguien? Un cupón o un vale impreso NO: no son socios. */
export function carnetUtilizable(qr, { ahora = new Date().toISOString() } = {}) {
  if (!qr) return { ok: false, motivo: "no_existe" };
  if (qr.clase !== "carnet") return { ok: false, motivo: "no_es_carnet" };
  if (qr.anulado_en) return { ok: false, motivo: "anulado" };
  if (qr.caduca_en && String(qr.caduca_en) < String(ahora).slice(0, 10)) return { ok: false, motivo: "caducado" };
  return { ok: true, motivo: null };
}

// ── La factura ──────────────────────────────────────────────────────────────────────────────

/** Nombres bajo los que puede venir el importe de una línea. Se prueban en orden y se registra
 *  cuál acertó: con la primera factura real sabremos el bueno y esta lista se podrá recortar. */
const CAMPOS_IMPORTE = ["Amount", "TotalAmount", "Total", "LineTotal", "NetAmount", "Price", "Importe"];

const clave = (obj, nombre) => {
  if (!obj || typeof obj !== "object") return undefined;
  const k = Object.keys(obj).find((x) => x.toLowerCase() === nombre.toLowerCase());
  return k === undefined ? undefined : obj[k];
};

/** Recorre el JSON entero buscando una clave por nombre. La factura puede anidar como quiera. */
export function buscaProfunda(raiz, nombre, { profundidad = 12 } = {}) {
  const pila = [[raiz, 0]];
  while (pila.length) {
    const [v, d] = pila.shift();
    if (!v || typeof v !== "object" || d > profundidad) continue;
    const directo = clave(v, nombre);
    if (directo !== undefined && (typeof directo === "string" || typeof directo === "number")) {
      return String(directo);
    }
    for (const x of Object.values(v)) if (x && typeof x === "object") pila.push([x, d + 1]);
  }
  return null;
}

/**
 * Saca de la factura lo único que nos importa en esta fase: quién es socio y cuánto ha consumido.
 *
 * NO se busca por el nombre del array («InvoiceItems», «Items»…) porque no sabemos cómo se llama:
 * se recorre el árbol entero y se recoge TODO objeto que lleve un `LoyaltyProgram`. Así da igual
 * cómo anide, y una factura de varios albaranes con socios distintos sale bien sin adivinar nada.
 */
export function extraerFactura(json, sha256, { local = "" } = {}) {
  const lineas = [];
  const visto = new Set();
  const recorre = (v, d) => {
    if (!v || typeof v !== "object" || d > 12 || visto.has(v)) return;
    visto.add(v);
    if (Array.isArray(v)) { for (const x of v) recorre(x, d + 1); return; }
    const lp = clave(v, "LoyaltyProgram");
    if (lp && typeof lp === "object") {
      const member = clave(lp, "MemberId");
      let importe = 0, campo = null;
      for (const c of CAMPOS_IMPORTE) {
        const n = clave(v, c);
        if (typeof n === "number") { importe = n; campo = c; break; }
        if (typeof n === "string" && n.trim() !== "" && !isNaN(Number(n))) { importe = Number(n); campo = c; break; }
      }
      const premios = clave(lp, "Rewards");
      lineas.push({
        member: member === undefined || member === null ? null : String(member),
        importe, campoImporte: campo,
        premios: Array.isArray(premios) ? premios.length : 0,
      });
    }
    for (const x of Object.values(v)) if (x && typeof x === "object") recorre(x, d + 1);
  };
  recorre(json, 0);

  // El identificador oficial. Si no aparece, se compone uno y se marca como DÉBIL: no se disfraza
  // de GlobalId, porque una idempotencia que no se sabe fuerte hay que poder mirarla luego.
  const oficial = buscaProfunda(json, "GlobalId");
  const cuerpoHash = sha256(JSON.stringify(json));
  let globalId = oficial, claveDebil = false, tipo = "oficial";
  if (!globalId) {
    const partes = ["SerialNumber", "Number", "InvoiceNumber", "Date", "BusinessDay"]
      .map((n) => buscaProfunda(json, n)).filter(Boolean);
    // Lleva el local y la versión del algoritmo DENTRO, no solo el hash: una clave de respaldo
    // que no diga de dónde sale ni cómo se calculó no se puede auditar el día que haya que hacerlo.
    globalId = `debil:${ALGO_DEBIL}:${localSlug(local)}:${sha256(partes.join("|") + "|" + cuerpoHash).slice(0, 32)}`;
    claveDebil = true; tipo = "debil";
  }

  const porMiembro = new Map();
  for (const l of lineas) {
    if (!l.member) continue;
    const p = porMiembro.get(l.member) || { member: l.member, importe: 0, lineas: 0, premios: 0 };
    p.importe += l.importe; p.lineas += 1; p.premios += l.premios;
    porMiembro.set(l.member, p);
  }
  const miembros = [...porMiembro.values()];
  const importeTotal = miembros.reduce((s, m) => s + m.importe, 0);

  // El Workplace, SOLO para comparar con el que Dirección confirmó. No se guarda en ninguna tabla
  // y no decide nada: el local de esta factura ya lo ha fijado el token. Ver `discrepanciaWorkplace`.
  //
  // Se devuelven CRUDOS: el saneado vive en `discrepancias.js`, que es quien decide qué se puede
  // guardar y escribir en un registro. Sanear en dos sitios acaba con dos criterios distintos.
  const wp = clave(json, "Workplace");
  const dentroWp = (n) => (wp && typeof wp === "object" ? clave(wp, n) : undefined);
  const workplaceId = dentroWp("Id") != null ? String(dentroWp("Id")) : null;
  const workplaceNombre = dentroWp("Name") ?? null;

  // ── LA IDENTIDAD DE DOCUMENTO, para poder casar una devolución con su original ─────────────
  //
  // Una devolución llega con `RelatedInvoice { Serie, Number }`, que NO es el `GlobalId`. Sin
  // guardar la serie y el número de cada factura, esa relación no se puede resolver y todas las
  // devoluciones acabarían en revisión manual.
  //
  // Se guardan como TEXTO y tal como vienen: no se normalizan ni se rellenan con ceros, porque no
  // sabemos qué formato usa cada instalación y una normalización inventada casaría documentos que
  // no son el mismo.
  const esc = (v) => (v === null || v === undefined || typeof v === "object" ? null : String(v));
  const serie = esc(clave(json, "Serie") ?? clave(json, "SerialNumber"));
  const numero = esc(clave(json, "Number") ?? clave(json, "InvoiceNumber"));

  const rel = clave(json, "RelatedInvoice");
  const dentroRel = (n) => (rel && typeof rel === "object" ? clave(rel, n) : undefined);
  const devolucionDe = {
    tipoDocumento: esc(clave(json, "DocumentType")),
    fuente: esc(clave(json, "RefundSource")),
    serie: esc(dentroRel("Serie")),
    numero: esc(dentroRel("Number")),
    globalId: esc(dentroRel("GlobalId")),
  };

  return {
    globalId, claveDebil, tipo, claveFactura: claveDeFactura(local, tipo, globalId), cuerpoHash,
    workplaceId, workplaceNombre, serie, numero, devolucionDe,
    // Lo cobrado, en céntimos. Se guarda en la fila para poder comparar importes al recibir una
    // devolución sin tener que descifrar el cuerpo —que puede haberse purgado—.
    importeCentimos: importePagado(json).amount,
    lineas: lineas.length,
    miembros,
    importeTotal,
    // Una devolución llega como importes negativos. El marcador exacto se confirmará con la
    // primera devolución real; hasta entonces esto es lo que se puede afirmar del JSON.
    devolucion: importeTotal < 0 || lineas.some((l) => l.importe < 0),
    camposImporte: [...new Set(lineas.map((l) => l.campoImporte).filter(Boolean))],
  };
}

/**
 * Los movimientos que genera una factura. Uno por socio y concepto, con su clave de idempotencia.
 *
 * UNA FACTURA ACEPTADA = UNA VISITA POR SOCIO. Si la misma factura trae cinco líneas del mismo
 * carnet, la clave `visita:<globalId>:<hash>` es la misma las cinco veces y el índice único de
 * `fid_movimientos` deja pasar solo la primera. No hace falta contarlas aquí: lo garantiza la base,
 * que es donde se cruzan dos reenvíos simultáneos.
 */
export function movimientosDe(extracto, { local, autor = "agora", ahora, facturaId = null, hashMember }) {
  // El local va en la clave por lo mismo que en la de la factura: si el GlobalId se repitiera
  // entre locales, dos visitas distintas compartirían clave y una de las dos no se apuntaría.
  const ll = localSlug(local);
  const out = [];
  for (const m of extracto.miembros) {
    const h = hashMember(m.member);
    const base = { member_hash: h, local, factura_id: facturaId, autor, creado_en: ahora, nota: null };

    if (extracto.devolucion) {
      // Movimiento CONTRARIO, nunca un borrado. Y una sola vez: la clave lo impide dos veces.
      out.push({ ...base, concepto: "devolucion", unidades: 0, importe: m.importe,
                 clave_idem: `${IDEM_V}:${ll}:devolucion:${extracto.globalId}:${h}` });
      continue;
    }
    out.push({ ...base, concepto: "visita", unidades: 1, importe: 0,
               clave_idem: `${IDEM_V}:${ll}:visita:${extracto.globalId}:${h}` });
    out.push({ ...base, concepto: "consumo", unidades: 0, importe: m.importe,
               clave_idem: `${IDEM_V}:${ll}:consumo:${extracto.globalId}:${h}` });
  }
  return out;
}

/**
 * Lee el estado real de unas secuencias, una a una.
 *
 * POR QUÉ NO `pg_sequences`: esa vista da `last_value` pero NO `is_called`, y deducir uno del otro
 * es contar una cosa por otra. Una secuencia recién creada devuelve `last_value = 1` con
 * `is_called = false` — no NULL —, así que el único dato que distingue «sin estrenar» de «ya
 * sirvió el id 1» es `is_called`. Consultando la secuencia directamente salen los dos de verdad.
 *
 * `nombres` viene de una constante congelada e `ident` los valida antes de que toquen el SQL: ni
 * un carácter procede de una petición.
 *
 * CADA UNA EN SU TRY. Una secuencia que no exista —o que no se pueda leer— se informa con
 * `presente: false` y las demás se siguen leyendo. Un diagnóstico que se cae entero porque falta
 * una pieza no diagnostica nada.
 */
export async function leerSecuencias(get, nombres, ident) {
  const out = [];
  for (const q of nombres) {
    try {
      const r = await get(`SELECT last_value, is_called FROM ${ident(q)}`);
      out.push({
        secuencia: q, presente: true,
        // `pg` devuelve los bigint como texto: se normaliza a número aquí y no en la plantilla.
        last_value: r && r.last_value !== null && r.last_value !== undefined ? Number(r.last_value) : null,
        is_called: r ? !!r.is_called : null,
      });
    } catch {
      out.push({ secuencia: q, presente: false, last_value: null, is_called: null });
    }
  }
  return out;
}

/**
 * UNA transacción sobre UN cliente del pool.
 *
 * Es una fábrica y no una función suelta para que se pueda probar: aquí se le inyecta el pool y el
 * traductor de marcadores, y en un test se le inyecta un pool de mentira que falla donde haga falta.
 *
 * LO QUE GARANTIZA, y es todo el motivo de que exista: `BEGIN`, las escrituras y el `COMMIT` van
 * por el MISMO cliente. Con `pool.query()` cada consulta puede salir por una conexión distinta, y
 * entonces el `BEGIN` abre una transacción en una conexión y el `INSERT` escribe en otra, fuera de
 * ella. El `ROLLBACK` no desharía nada y nadie se enteraría.
 *
 * `statement_timeout` importa aquí más que en ningún otro sitio del sistema: si una consulta se
 * queda colgada, el que espera es el TPV con la factura abierta y el cliente delante.
 */
export function crearTransaccion({ pool, toPositional, timeoutMs = 5000 }) {
  return async function enTransaccion(fn) {
    const client = await pool.connect();
    try {
      await client.query("BEGIN");
      await client.query(`SET LOCAL statement_timeout = ${Number(timeoutMs) || 5000}`);
      const x = {
        get: async (q, p = []) => (await client.query(toPositional(q), p)).rows[0] || null,
        all: async (q, p = []) => (await client.query(toPositional(q), p)).rows,
        run: async (q, p = []) => (await client.query(toPositional(q), p)).rows[0] || undefined,
      };
      const r = await fn(x);
      await client.query("COMMIT");
      return r;
    } catch (e) {
      try { await client.query("ROLLBACK"); } catch { /* la transacción ya estaba cerrada */ }
      throw e;
    } finally { client.release(); }
  };
}

/**
 * Guarda una factura y su libro, DENTRO de una transacción que abre el llamante.
 *
 * Vive aquí y no en el manejador de la ruta porque es lo único de todo esto que puede salir mal de
 * verdad —dos reenvíos cruzándose, un socio que desaparece entre la validación y el cierre, el
 * mismo identificador con otro contenido— y esas tres cosas hay que poder probarlas sin levantar
 * un servidor ni una base.
 *
 * `x` es el contrato de siempre: `{ get, all, run }`.
 */
export async function procesarFactura(x, { extracto, integracion, ahora, cuerpoBytes,
                                           cuerpoEnc = null, esquema = null, version = null,
                                           hashMember, normalizar = null, programa = null }) {
  // `ON CONFLICT DO NOTHING` es la idempotencia de verdad: dos reenvíos simultáneos se cruzan en
  // el índice único de la base, no en una comprobación previa que uno de los dos podría adelantar.
  const nueva = await x.run(
    `INSERT INTO fid_facturas (integracion_id, local, global_id, global_id_tipo, clave_factura, clave_debil,
       cuerpo_hash, cuerpo_bytes, cuerpo_enc, esquema, agora_version, items_n, miembros_n, importe_total,
       devolucion, estado, serie, numero, tipo_documento, importe_centimos, recibido_en)
     VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)
     ON CONFLICT (clave_factura) DO NOTHING RETURNING id`,
    [integracion.id, integracion.local, extracto.globalId, extracto.tipo, extracto.claveFactura,
     extracto.claveDebil, extracto.cuerpoHash,
     cuerpoBytes, cuerpoEnc, esquema, version, extracto.lineas, extracto.miembros.length,
     extracto.importeTotal, extracto.devolucion, ESTADOS.ACEPTADA,
     extracto.serie, extracto.numero, extracto.devolucionDe?.tipoDocumento ?? null,
     extracto.importeCentimos ?? null, ahora]);

  if (!nueva) {
    const previa = await x.get(`SELECT id, cuerpo_hash FROM fid_facturas WHERE clave_factura = ?`, [extracto.claveFactura]);
    // Mismo identificador, otro contenido. NO se procesa en silencio: se anota el conflicto y se
    // acepta igual, porque esa factura ya se aceptó una vez y devolver un error ahora bloquearía
    // una caja por un problema que es nuestro, no suyo.
    const conflicto = !!(previa && previa.cuerpo_hash !== extracto.cuerpoHash);
    if (conflicto) await x.run(`UPDATE fid_facturas SET estado = ? WHERE id = ?`, [ESTADOS.CONFLICTO, previa.id]);
    return { repetida: true, conflicto, facturaId: previa ? previa.id : null,
             movimientos: 0, sinMiembro: [], estado: conflicto ? ESTADOS.CONFLICTO : ESTADOS.REPETIDA };
  }

  const facturaId = nueva.id;
  const sinMiembro = [];
  const conCarnet = [];
  for (const m of extracto.miembros) {
    // La MISMA resolución que la validación. Ágora debería devolvernos el `MemberId` que le dimos
    // —que es siempre el token—, pero si alguna versión devolviera lo que tecleó el camarero (el
    // código de ocho dígitos) esto daría 404 y la caja se quedaría bloqueada. Aceptar los dos
    // cuesta una línea; averiguarlo en barra, una tarde.
    const r = normalizar
      ? await resolverMiembro(x, m.member, { normalizar, ahora })
      : await (async () => {
          const qr = await x.get(`SELECT id, clase, nombre, token, codigo, anulado_en, caduca_en FROM pro_qr WHERE token = ?`, [m.member]);
          const u = carnetUtilizable(qr, { ahora });
          return u.ok ? { ok: true, qr } : { ok: false, motivo: u.motivo };
        })();
    if (!r.ok) { sinMiembro.push({ hash: hashMember(m.member), motivo: r.motivo }); continue; }
    conCarnet.push({ ...m, qrId: r.qr.id, hash: hashMember(m.member) });
  }

  // POLÍTICA CUANDO EL SOCIO NO EXISTE: 404 y se deshace TODO.
  //
  // La primera versión guardaba la factura como aceptada con estado `sin_miembro`. Estaba mal: un
  // `accepted` hace que Ágora deje de reenviarla, y el cliente pierde su visita en silencio. La
  // guía es explícita — «en caso de que el identificador de participante no sea válido, el servidor
  // deberá devolver un código de respuesta 404 Not Found».
  //
  // Basta con que UNO de los socios no exista: aceptar la mitad dejaría a los otros contados y a
  // ése perdido, que es la peor de las dos opciones. El camarero desasocia al participante y vuelve
  // a intentarlo; ahí se cierra sin fidelización y no se pierde nada.
  if (sinMiembro.length) throw new MiembroDesconocido(sinMiembro);

  const movs = movimientosDe({ ...extracto, miembros: conCarnet }, {
    local: integracion.local, autor: "agora", ahora, facturaId, hashMember,
  });
  const porHash = new Map(conCarnet.map((c) => [c.hash, c.qrId]));
  let escritos = 0;
  for (const mv of movs) {
    const qrId = porHash.get(mv.member_hash);
    if (!qrId) continue;
    const r = await x.run(
      `INSERT INTO fid_movimientos (qr_id, member_hash, local, concepto, unidades, importe, clave_idem,
         factura_id, referencia_id, nota, autor, creado_en)
       VALUES (?,?,?,?,?,?,?,?,?,?,?,?) ON CONFLICT (clave_idem) DO NOTHING RETURNING id`,
      [qrId, mv.member_hash, mv.local, mv.concepto, mv.unidades, mv.importe, mv.clave_idem,
       mv.factura_id, mv.referencia_id, mv.nota, mv.autor, mv.creado_en]);
    if (r) escritos += 1;
  }

  // ── EL PROGRAMA DE PUNTOS ───────────────────────────────────────────────────────────────────
  //
  // Va DENTRO de esta misma transacción y DESPUÉS de las visitas, en el orden acordado: validar el
  // reward, consumir lo viejo, y solo entonces conceder lo nuevo. Si algo falla aquí, el `throw`
  // deshace también la factura y las visitas: o entra todo, o no entra nada. Un `accepted` con los
  // puntos a medias sería peor que un rechazo, porque nadie se enteraría.
  let puntos = null;
  if (programa) puntos = await aplicarPrograma(x, { programa, extracto, conCarnet, integracion, ahora, facturaId });

  return { repetida: false, conflicto: false, facturaId, movimientos: escritos, sinMiembro: [],
           estado: ESTADOS.ACEPTADA, puntos };
}

/**
 * Consume y concede puntos para UNA factura ya guardada.
 *
 * SE SERIALIZA LA CUENTA con un bloqueo de transacción antes de mirar el saldo. Sin él, dos cajas
 * cerrando a la vez para el mismo socio leerían los mismos 100 puntos y los dos descuentos se
 * darían con un solo canje. El bloqueo se suelta solo al terminar la transacción.
 */
async function aplicarPrograma(x, { programa, extracto, conCarnet, integracion, ahora, facturaId }) {
  const { regla, interruptores, hash, json, idemV } = programa;
  const local = integracion.local;

  // Un solo socio es el caso con puntos. Con varios, `evaluarFactura` ya decide (rechazar si hay
  // descuento, revisar si no lo hay) y aquí no se toca ni un saldo.
  const socio = conCarnet.length === 1 ? conCarnet[0] : null;

  // UNA DEVOLUCIÓN PUEDE NO TRAER SOCIO en sus líneas, y aun así toca el saldo del socio de la
  // factura original. El cerrojo se pone igual, sobre la cuenta que se va a mover.
  let qrBloqueado = socio ? socio.qrId : null;
  if (!qrBloqueado && esDevolucion(extracto)) {
    const prev = await buscarOriginal(x, { extracto, local });
    if (prev.ok) {
      const m = await x.get(`SELECT qr_id FROM fid_movimientos WHERE factura_id = ? LIMIT 1`, [prev.original.id]);
      qrBloqueado = m ? m.qr_id : null;
    }
  }
  if (qrBloqueado) await x.run(`SELECT pg_advisory_xact_lock(?, ?)`, [CERROJO_PUNTOS, qrBloqueado]);

  let saldoDisponible = 0;
  let movimientos = [];
  if (socio) {
    movimientos = await x.all(
      `SELECT id, punto_tipo, unidades, lote_id, caduca_en, creado_en, factura_id, local, regla_id, regla_version
         FROM fid_movimientos WHERE qr_id = ? AND concepto = 'puntos' ORDER BY id`, [socio.qrId]);
    saldoDisponible = saldoDe(movimientos, ahora);
  }

  // LA VERSIÓN DEL REWARD SE BUSCA POR SU `reward_id`, no se deduce de la regla de hoy. Entre
  // ofrecer el descuento y cerrar la factura pueden pasar veinte minutos y una versión nueva.
  //
  // DOS FAMILIAS DE PREMIO, y se distinguen por el prefijo del identificador:
  //   `fid:`   descuento del programa de puntos, con su regla versionada.
  //   `fidp:`  promoción o campaña, con su propia versión y su propio libro de usos.
  let reglaReward = null, promoReward = null;
  const aplicados = rewardsAplicados(json);
  if (aplicados.length >= 1 && aplicados[0] && aplicados[0].Id) {
    const rid = idPromoDeReward(aplicados[0].Id);
    if (rid.startsWith("fidp:")) {
      promoReward = await x.get(`SELECT * FROM fid_promos WHERE reward_id = ?`, [rid]);
    } else {
      reglaReward = await x.get(`SELECT * FROM fid_reglas WHERE reward_id = ?`, [rid]);
      if (reglaReward) {
        const v = rewardVigente(reglaReward, { ahora });
        // Si su versión ya no vale —sustituida sin gracia, o desactivada a mano— se trata como si
        // no se hubiera encontrado: el camarero quita el descuento y vuelve a intentarlo.
        if (!v.ok) reglaReward = null;
      }
    }
  }

  // ── UNA PROMOCIÓN APLICADA ──────────────────────────────────────────────────────────────────
  //
  // Se valida ENTERA aquí dentro, con el cerrojo puesto: entre que se le ofreció al camarero y se
  // cierra la factura, otra caja puede haberse llevado el último premio o el cliente puede haberlo
  // usado ya. Si ya no cuadra se RECHAZA: aceptar sin poder atribuir el consumo regala el premio.
  if (promoReward) {
    if (!rewardsCoincidenConPromo(promoReward, aplicados)) {
      throw new FacturaRechazada("promo_rewards_incompatibles",
        "Los premios no corresponden a la misma campaña. Vuelve a leer el carnet.");
    }
    // SU PROPIO INTERRUPTOR, no el del programa de puntos. `programa.promociones` llega desde el
    // servidor ya pasado por la puerta de promociones; si no llega, se supone apagado.
    if (!programa?.promociones?.promociones_consumir) {
      throw new FacturaRechazada("promo_consumir_apagado",
        "Las promociones de Ágora no están activas. Quita el premio y vuelve a intentarlo.");
    }
    if (!socio) {
      throw new FacturaRechazada("promo_sin_socio",
        "Ese premio necesita un socio identificado en la factura. Quítalo o asocia al cliente.");
    }
    if (!promoEnLocal(promoReward, local)) {
      throw new FacturaRechazada("promo_de_otro_local", "Ese premio es de otro local. Quítalo y vuelve a intentarlo.");
    }
    const usos = await x.get(
      `SELECT COUNT(*)::int AS n FROM fid_promo_usos
        WHERE clave = ? AND qr_id = ? AND estado = 'usado'`, [promoReward.clave, socio.qrId]);
    const totales = await x.get(
      `SELECT COUNT(*)::int AS n FROM fid_promo_usos WHERE clave = ? AND estado = 'usado'`, [promoReward.clave]);
    // OTRA VEZ el derecho, aquí dentro y con el cerrojo puesto. Se comprobó al ofrecerlo, pero
    // entre ofrecer y cobrar pasan minutos, y lo que decide es lo que hay en la base al cerrar.
    let derechos = 0;
    if (promoReward.requiere_derecho) {
      const d = await x.get(`SELECT COUNT(*)::int AS n FROM fid_promo_derechos WHERE clave = ? AND qr_id = ?`,
        [promoReward.clave, socio.qrId]);
      derechos = d?.n || 0;
    }
    const el = promoElegible(promoReward, { ahora, local, usos: usos?.n || 0,
      usosTotales: totales?.n || 0, saldo: saldoDisponible,
      importeCentimos: importePagado(json).amount, derechos });
    if (!el.ok) {
      throw new FacturaRechazada("promo_" + el.motivo,
        `Ese premio no se puede aplicar: ${PROMO_EXPLICA[el.motivo] || el.motivo}. Quítalo y vuelve a intentarlo.`);
    }
    // El uso se escribe AQUÍ, dentro de la transacción. Si el COMMIT falla no queda consumido, y
    // `clave_idem` impide que un reenvío de la misma factura lo cuente dos veces.
    await x.run(
      `INSERT INTO fid_promo_usos (promo_id, clave, qr_id, local, factura_id, clave_idem, reward_id, autor, creado_en, descuento_centimos)
       VALUES (?,?,?,?,?,?,?,?,?,?) ON CONFLICT (clave_idem) DO NOTHING`,
      [promoReward.id, promoReward.clave, socio.qrId, local, facturaId,
       claveMov(idemV, local, "promo", extracto.globalId, promoReward.clave), String(promoReward.reward_id),
       "agora", ahora, descuentoPromocionCentimos(json, promoReward)]);
  }

  // `promoReward` viaja para que el camino de los puntos SEPA que ese premio no es suyo: ya se ha
  // validado y apuntado arriba, con su propio libro. Sin esto lo trataba como un descuento de
  // puntos desconocido y rechazaba la factura entera.
  const d = evaluarFactura({ json, extracto, regla, reglaReward, promoReward, local,
                             interruptores, saldoDisponible, ahora });
  if (d.accion === "rechazar") throw new FacturaRechazada(d.motivo, d.razon);

  // ── DEVOLUCIONES ────────────────────────────────────────────────────────────────────────────
  //
  // Solo se revierte sola la TOTAL con el original identificado sin ambigüedad. Todo lo demás se
  // acepta —para no bloquear la caja— y queda en revisión: sin una devolución parcial real
  // delante, cualquier reparto que inventemos aquí sería adivinar con el saldo de alguien.
  if (esDevolucion(extracto)) {
    const b = await buscarOriginal(x, { extracto, local });
    if (!b.ok) return { ...d, devolucion: { clase: "sin_original", motivo: b.motivo } };

    const devCent = Math.abs(d.importe_pagado);
    const oriCent = Math.abs(Number(b.original.importe_centimos) || 0);
    if (!oriCent || devCent !== oriCent) {
      return { ...d, devolucion: { clase: "parcial", original_id: b.original.id,
                                   centimos: devCent, original_centimos: oriCent } };
    }
    // Total. El cerrojo de la cuenta ya está puesto más arriba si hay socio; si no lo hay, no se
    // toca ningún saldo y lo único que se escribe son los movimientos compensatorios.
    const r = await revertirDevolucionTotal(x, { original: b.original, extracto, local, ahora, idemV, socio, facturaId });
    return { ...d, devolucion: { clase: "total", por: b.por, ...r } };
  }

  if (!socio) return d;

  const mete = async (tipo, unidades, extra = {}) => {
    const r = await x.run(
      `INSERT INTO fid_movimientos (qr_id, member_hash, local, concepto, punto_tipo, unidades, importe,
         clave_idem, factura_id, lote_id, caduca_en, regla_id, regla_version, importe_centimos, nota, autor, creado_en)
       VALUES (?,?,?,'puntos',?,?,0,?,?,?,?,?,?,?,?,?,?) ON CONFLICT (clave_idem) DO NOTHING RETURNING id`,
      [socio.qrId, socio.hash, local, tipo, unidades, extra.clave, facturaId, extra.lote ?? null,
       extra.caduca ?? null, extra.reglaId ?? regla?.id ?? null, extra.reglaVersion ?? regla?.version ?? null,
       extra.centimos ?? null, extra.nota ?? null, "agora", ahora]);
    return r ? r.id : null;
  };

  // 1. LO CADUCADO SE ANOTA ANTES DE NADA. Así el libro explica el saldo sin que haya que
  //    recalcular nada por fuera, y el consumo de después no puede tocar un lote muerto.
  for (const c of planCaducidad(movimientos, { ahora })) {
    await mete("caducados", c.unidades, { lote: c.lote_id, caduca: c.caduca_en,
      clave: claveMov(idemV, local, "caduca", String(c.lote_id), "l") });
  }

  // 2. CONSUMIR LO VIEJO, EN FIFO. Antes de conceder: los puntos nuevos de esta misma factura no
  //    pueden pagar su propio descuento.
  if (d.consumo) {
    const plan = planConsumo(movimientos, d.consumo.puntos, { ahora });
    // El saldo ya se comprobó con el cerrojo puesto, así que esto no debería fallar. Si falla, se
    // rechaza: es preferible a consumir a medias.
    if (!plan.ok) throw new FacturaRechazada("saldo_insuficiente", "El socio ya no tiene puntos suficientes. Quita el descuento.");
    for (const [i, paso] of plan.pasos.entries()) {
      await mete("consumidos", paso.unidades, { lote: paso.lote_id, caduca: paso.caduca_en,
        centimos: d.consumo.valor_centimos,
        nota: d.consumo.reward_id,
        // La versión con la que se consumió es la DEL REWARD, que puede no ser la vigente hoy.
        reglaId: d.consumo.regla_id, reglaVersion: d.consumo.regla_version,
        clave: claveMov(idemV, local, "consume", extracto.globalId, `${i}:${paso.lote_id}`) });
    }
  }

  // 3. CONCEDER LO NUEVO. Un lote con su propia caducidad.
  if (d.puntos > 0) {
    await mete("ganados", d.puntos, { caduca: d.caduca_en, centimos: d.importe_pagado,
      clave: claveMov(idemV, local, "gana", extracto.globalId, "1") });
  }

  return d;
}

/** El saldo de una cuenta, a partir de sus movimientos de puntos. Sin saldo guardado en ningún sitio. */
function saldoDe(movimientos, ahora) {
  const lotes = new Map();
  for (const m of movimientos) if (m.punto_tipo === "ganados") lotes.set(m.id, { u: Number(m.unidades) || 0, c: m.caduca_en });
  for (const m of movimientos) {
    if (m.punto_tipo === "ganados" || m.lote_id == null) continue;
    const l = lotes.get(m.lote_id);
    if (l) l.u += Number(m.unidades) || 0;
  }
  let total = 0;
  for (const l of lotes.values()) {
    if (l.u <= 0) continue;
    if (l.c && String(l.c) <= String(ahora)) continue;
    total += l.u;
  }
  return total;
}

/**
 * BUSCA LA FACTURA ORIGINAL DE UNA DEVOLUCIÓN. Solo devuelve algo si la relación es INEQUÍVOCA.
 *
 * NUNCA se deduce por importes negativos: una línea negativa puede ser un abono, una corrección o
 * una invitación, y tratarla como devolución revertiría puntos que el cliente ganó de verdad.
 *
 * SIEMPRE DENTRO DEL MISMO LOCAL. Serie y número los asigna cada instalación por su cuenta, así
 * que «A/1042» existe en Lloret y en Tordera y son documentos distintos. Sin el filtro por local,
 * una devolución en un sitio revertiría los puntos de una compra hecha en otro.
 *
 * Dos caminos, en este orden:
 *   1. `RelatedInvoice.GlobalId` o `RefundSource`, si traen el identificador oficial del original.
 *   2. `RelatedInvoice { Serie, Number }` contra la serie y el número que guardamos de cada factura.
 *
 * Si hay más de una candidata, NO se elige: eso es ambiguo y va a revisión.
 */
export async function buscarOriginal(x, { extracto, local }) {
  const d = extracto?.devolucionDe;
  if (!d) return { ok: false, motivo: "sin_relacion" };

  // 1. Por identificador oficial.
  for (const candidato of [d.globalId, d.fuente]) {
    if (!candidato) continue;
    const filas = await x.all(
      `SELECT id, local, global_id, importe_centimos, revertida_en FROM fid_facturas
        WHERE local = ? AND global_id = ? AND id <> COALESCE(?, -1)`,
      [local, candidato, null]);
    if (filas && filas.length === 1) return { ok: true, original: filas[0], por: "global_id" };
    if (filas && filas.length > 1) return { ok: false, motivo: "relacion_ambigua" };
  }

  // 2. Por serie y número. Hacen falta LOS DOS: solo con el número se casaría cualquier serie.
  if (d.serie != null && d.numero != null) {
    const filas = await x.all(
      `SELECT id, local, global_id, importe_centimos, revertida_en FROM fid_facturas
        WHERE local = ? AND serie = ? AND numero = ?`, [local, d.serie, d.numero]);
    if (filas && filas.length === 1) return { ok: true, original: filas[0], por: "serie_numero" };
    if (filas && filas.length > 1) return { ok: false, motivo: "relacion_ambigua" };
  }
  return { ok: false, motivo: "sin_original" };
}

/**
 * REVIERTE UNA DEVOLUCIÓN TOTAL. Devuelve lo que se ha hecho, o por qué no se ha hecho nada.
 *
 * Va DENTRO de la transacción de la factura y DESPUÉS del cerrojo de la cuenta: si no, dos
 * devoluciones simultáneas del mismo cliente leerían los mismos movimientos y revertirían dos veces.
 *
 * ── LO QUE SE ESCRIBE, Y POR QUÉ ASÍ ────────────────────────────────────────────────────────
 *
 * NADA SE BORRA NI SE EDITA. El libro es append-only: revertir es escribir lo contrario, con su
 * propia clave de idempotencia y apuntando a la factura de devolución. Así se puede contestar
 * «¿qué pasó con esta compra?» leyendo las dos mitades.
 *
 *   · Los puntos que aquella factura CONCEDIÓ se restan enteros, aunque ya se hayan gastado. Eso
 *     puede dejar el saldo en negativo, y está aceptado: el cliente gastó unos puntos que venían
 *     de una compra que después devolvió.
 *   · Los que CONSUMIÓ vuelven A SUS LOTES, con la caducidad original. Si esa fecha ya pasó, el
 *     movimiento queda en el histórico pero `saldo()` no lo cuenta: se le devuelve lo que era
 *     suyo, no una prórroga.
 *   · La visita y el consumo se compensan con movimientos contrarios.
 */
export async function revertirDevolucionTotal(x, { original, extracto, local, ahora, idemV, socio, facturaId }) {
  // Idempotente por la fila, además de por cada `clave_idem`: si ya se revirtió, no se toca nada.
  if (original.revertida_en) return { hecho: false, motivo: "ya_revertida" };

  const movs = await x.all(
    `SELECT id, qr_id, member_hash, concepto, punto_tipo, unidades, importe, lote_id, caduca_en,
            regla_id, regla_version
       FROM fid_movimientos WHERE factura_id = ? ORDER BY id`, [original.id]) || [];

  const mete = async (m) => {
    const r = await x.run(
      `INSERT INTO fid_movimientos (qr_id, member_hash, local, concepto, punto_tipo, unidades, importe,
         clave_idem, factura_id, referencia_id, lote_id, caduca_en, regla_id, regla_version, nota, autor, creado_en)
       VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?) ON CONFLICT (clave_idem) DO NOTHING RETURNING id`,
      [m.qr_id, m.member_hash, local, m.concepto, m.punto_tipo ?? null, m.unidades, m.importe ?? 0,
       m.clave, facturaId, original.id, m.lote_id ?? null, m.caduca_en ?? null,
       m.regla_id ?? null, m.regla_version ?? null, m.nota ?? null, "agora", ahora]);
    return !!r;
  };

  let puntosRevertidos = 0, puntosRestaurados = 0, visitas = 0, escritos = 0;
  const g = extracto.globalId;

  for (const m of movs) {
    if (m.concepto === "puntos" && m.punto_tipo === "ganados") {
      // Se resta lo CONCEDIDO, entero. El lote puede quedar en negativo.
      if (await mete({ ...m, concepto: "puntos", punto_tipo: "revertidos", unidades: -Number(m.unidades || 0),
        lote_id: m.id, caduca_en: m.caduca_en, nota: "devolucion_total",
        clave: claveMov(idemV, local, "revgana", g, String(m.id)) })) {
        puntosRevertidos += Number(m.unidades || 0); escritos += 1;
      }
    } else if (m.concepto === "puntos" && m.punto_tipo === "consumidos") {
      // Vuelven A SU LOTE, con SU caducidad. Si ya pasó, quedan históricos y no disponibles.
      if (await mete({ ...m, concepto: "puntos", punto_tipo: "revertidos", unidades: -Number(m.unidades || 0),
        lote_id: m.lote_id, caduca_en: m.caduca_en, nota: "devolucion_total",
        clave: claveMov(idemV, local, "revconsume", g, String(m.id)) })) {
        puntosRestaurados += -Number(m.unidades || 0); escritos += 1;
      }
    } else if (m.concepto === "visita") {
      if (await mete({ ...m, concepto: "visita", punto_tipo: null, unidades: -Number(m.unidades || 0),
        importe: 0, nota: "devolucion_total", clave: claveMov(idemV, local, "revvisita", g, String(m.id)) })) {
        visitas += 1; escritos += 1;
      }
    } else if (m.concepto === "consumo") {
      if (await mete({ ...m, concepto: "consumo", punto_tipo: null, unidades: 0,
        importe: -Number(m.importe || 0), nota: "devolucion_total",
        clave: claveMov(idemV, local, "revconsumo", g, String(m.id)) })) escritos += 1;
    }
  }

  // ── EL PREMIO TAMBIÉN VUELVE ────────────────────────────────────────────────────────────────
  //
  // Si en la factura original se gastó una promoción y la compra se devuelve ENTERA, el cliente
  // no se ha llevado nada: su derecho tiene que quedar otra vez disponible. Sin esto, devolver el
  // desayuno le costaba el desayuno.
  //
  // No se BORRA la fila —el libro de premios es append-only, igual que el de puntos—: se marca
  // `revertido`, que es lo que ya contemplaba el CHECK de la tabla y lo que deja el rastro. Y los
  // contadores de elegibilidad cuentan solo los `usado`, así que con esto vuelve a estar libre.
  //
  // El `WHERE estado = 'usado'` lo hace idempotente: una segunda pasada no encuentra nada.
  const promosVueltas = await x.all(
    `UPDATE fid_promo_usos SET estado = 'revertido',
            nota = COALESCE(nota, 'devolucion_total')
      WHERE factura_id = ? AND estado = 'usado' RETURNING id, clave`, [original.id]) || [];

  // Se sella la original para que una segunda devolución no vuelva a entrar aquí, y para que el
  // panel pueda enseñar qué facturas están revertidas sin recorrer el libro.
  // La relación queda por los DOS lados: la original sabe quién la revirtió y cuándo, y la
  // devolución sabe a qué factura corresponde. Cada movimiento compensatorio lleva además
  // `referencia_id` apuntando al movimiento que revierte.
  await x.run(`UPDATE fid_facturas SET revertida_en = ?, revertida_por = ? WHERE id = ? AND revertida_en IS NULL`,
    [ahora, facturaId, original.id]);
  await x.run(`UPDATE fid_facturas SET devolucion_de = ? WHERE id = ?`, [original.id, facturaId]);

  return { hecho: escritos > 0 || promosVueltas.length > 0, original_id: original.id,
           movimientos: escritos, puntos_revertidos: puntosRevertidos,
           puntos_restaurados: puntosRestaurados, visitas,
           promos_revertidas: promosVueltas.map((p) => p.clave) };
}

/** Los tipos de documento que la guía define como devolución. NUNCA se deduce por el signo. */
export const TIPOS_DEVOLUCION = Object.freeze(["BasicRefund", "StandardRefund"]);
export const esDevolucion = (extracto) =>
  TIPOS_DEVOLUCION.includes(String(extracto?.devolucionDe?.tipoDocumento || ""));

/** El espacio de nombres del cerrojo de una CUENTA. El segundo argumento es el carnet. */
export const CERROJO_PUNTOS = 815301;

/** El cerrojo de PUBLICAR UNA REGLA. Uno solo para todas: se publican muy de vez en cuando, y
 *  serializarlas entre sí cuesta menos que razonar sobre versiones que se cruzan. */
export const CERROJO_REGLAS = 815302;

/** La respuesta de la guía cuando la factura entra bien. `PrinterText` vacío: en esta fase no hay
 *  nada que imprimir en el ticket, y escribir algo sería prometer un premio que no existe. */
export function respuestaFactura({ estado = ESTADOS.ACEPTADA } = {}) {
  return { Status: "accepted", PrinterText: "" };
}

/** El mapa del JSON: qué campos hay y de qué tipo, sin un solo valor dentro. Es lo que se mira
 *  para diseñar la Fase 2, y lo único que se puede enseñar sin ninguna precaución. */
export function esquemaDe(valor, { profundidad = 8 } = {}) {
  const paso = (v, resto) => {
    if (v === null) return "null";
    if (Array.isArray(v)) {
      if (!v.length) return ["vacío"];
      if (resto <= 0) return ["…"];
      return [paso(v[0], resto - 1), `×${v.length}`];
    }
    const t = typeof v;
    if (t !== "object") return t;
    if (resto <= 0) return "objeto…";
    const out = {};
    for (const k of Object.keys(v).slice(0, 80)) out[k] = paso(v[k], resto - 1);
    return out;
  };
  return paso(valor, profundidad);
}

/** Cabeceras que no se guardan jamás. `Agora-Version` sí: es justo lo que queremos saber. */
export const CABECERAS_PROHIBIDAS = new Set([
  "authorization", "proxy-authorization", "cookie", "set-cookie", "x-api-key", "x-auth-token",
]);

export function cabecerasSeguras(headers = {}) {
  const out = {};
  for (const [k, v] of Object.entries(headers || {})) {
    const n = String(k).toLowerCase();
    if (CABECERAS_PROHIBIDAS.has(n)) continue;   // ni con «[omitida]»: no se guardan y punto
    out[n] = String(Array.isArray(v) ? v.join(", ") : v).slice(0, 200);
  }
  return out;
}

/** El dominio público del negocio. Es la última palabra en producción cuando no hay `PUBLIC_URL`,
 *  y NUNCA sale de una cabecera: una cabecera `Host` la escribe quien llama. */
export const DOMINIO_CANONICO = "https://familiadelamor.org";

/** Fuerza `https` sobre una URL. Devuelve `null` si eso no es una URL. */
export function aHttps(url) {
  const s = String(url || "").trim();
  if (!s) return null;
  try {
    const u = new URL(/^[a-z][a-z0-9+.-]*:\/\//i.test(s) ? s : "https://" + s);
    u.protocol = "https:";
    return u.origin + u.pathname.replace(/\/+$/, "");
  } catch { return null; }
}

/**
 * LA BASE DE LAS URL DE INTEGRACIÓN. En producción, SIEMPRE https y SIEMPRE un dominio nuestro.
 *
 * EL FALLO QUE ORIGINA ESTO: la primera versión componía la URL con
 * `${req.protocol}://${req.get("host")}` y salía `http://familiadelamor.org/…`. Dos motivos, y
 * los dos importan:
 *
 *  1. `app.set("trust proxy")` NO está configurado, así que detrás del proxy TLS de Replit
 *     `req.protocol` devuelve siempre «http» — aunque llegue `X-Forwarded-Proto: https`, Express
 *     lo ignora si no se le ha dicho que confíe en el proxy. Es decir: el protocolo de la petición
 *     NO es una fuente fiable de verdad aquí.
 *  2. `req.get("host")` lo escribe quien llama. Una petición con otra cabecera `Host` habría
 *     generado una URL apuntando a otro dominio, y esa URL se pega en un TPV.
 *
 * Por eso en producción no se mira ni el protocolo ni el host de la petición: se usa `PUBLIC_URL`
 * —normalizada a https si viniera con http— o, si no está, el dominio canónico. En desarrollo sí
 * vale lo que traiga la petición, http incluido, que es lo que hace falta para probar en local.
 */
export function basePublica({ publicUrl = "", host = "", protocolo = "http", prod = false } = {}) {
  if (prod) {
    const cruda = String(publicUrl || "").trim();
    if (cruda) {
      const https = aHttps(cruda);
      // Mal escrita se dice, no se adivina: usar el canónico en su lugar apuntaría el TPV a un
      // sitio que nadie ha pedido, y sin que se note.
      if (!https) return { ok: false, motivo: "PUBLIC_URL no es una URL válida" };
      return { ok: true, base: https, fuente: "PUBLIC_URL", forzada: !/^https:/i.test(cruda) };
    }
    return { ok: true, base: DOMINIO_CANONICO, fuente: "canonico", forzada: false };
  }
  const base = String(publicUrl || `${protocolo}://${host}`).replace(/\/+$/, "");
  return { ok: true, base, fuente: publicUrl ? "PUBLIC_URL" : "peticion", forzada: false };
}

/** Las dos URL que hay que pegar en Ágora. `{member_id}` es el hueco que sustituye el TPV. */
export function urlsDeIntegracion(base, token) {
  const raiz = String(base || "").replace(/\/+$/, "");
  return {
    validacion: `${raiz}/api/fidelizacion/agora/${token}/member/{member_id}`,
    facturas: `${raiz}/api/fidelizacion/agora/${token}/factura`,
  };
}
