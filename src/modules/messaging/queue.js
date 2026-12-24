// Cola de envío de mensajería (WhatsApp hoy, email mañana): lógica PURA y testeable.
// El envío real (sendMensajeLibre) y los timers viven en server.js; aquí solo decidimos
// A QUIÉN se envía (consentimiento), EN QUÉ ORDEN/RITMO (jitter + tope diario) y CON QUÉ
// TEXTO (sustitución de variables). Sin dependencias de red ni de BD.

// Normaliza un teléfono a formato España (dígitos, prefijo 34). Espejo de formatPhone (whatsapp.js).
export function formatTelefonoES(raw) {
  let s = String(raw || "").replace(/\D/g, "");
  if (!s) return "";
  s = s.replace(/^00/, "");
  if (s.startsWith("34")) return s;
  if (s.length === 9 && /^[679]/.test(s)) return "34" + s;
  return s;
}

// ¿Este teléfono es de alguien de la casa (trabajador, encargado, dirección…)?
// Se compara por los últimos 9 dígitos, como en el resto del sistema: el mismo móvil
// puede llegar como "600112233", "+34 600 11 22 33" o "34600112233".
// `internos` es un Set de claves de 9 dígitos ya normalizadas.
// Devuelve false si no hay teléfono o si el Set está vacío: ante la duda, NO se excluye
// (fallar cerrado dejaría a clientes reales sin respuesta, que es peor).
export function clave9(raw) {
  const d = String(raw || "").replace(/\D/g, "");
  return d.length >= 9 ? d.slice(-9) : "";
}
export function esTelefonoInterno(telefono, internos) {
  const k = clave9(telefono);
  if (!k || !internos) return false;
  return typeof internos.has === "function" ? internos.has(k) : false;
}

/**
 * De dónde sale `{local}`, por orden.
 *
 * EL FALLO QUE ARREGLA: `{local}` salía VACÍO en todas las campañas enviadas hasta hoy. Se
 * buscaba en `contacto.local` o `contacto.ultimo_local`, y la consulta de contactos no devolvía
 * ninguna de las dos — así que la plantilla de cumpleaños llegaba al cliente como «¡Felicidades,
 * Erika! 🎂 Desde queremos celebrarlo contigo». Las diez plantillas del catálogo usan `{local}`.
 *
 * El orden importa y no es arbitrario:
 *  1. `local` — el de la CAMPAÑA. Si se está escribiendo «a los de Can Mateu», el mensaje dice
 *     Can Mateu aunque esa persona fuera una vez a Blanes: se le habla de la casa desde la que
 *     se le escribe.
 *  2. `ultimo_local` — dónde estuvo la última vez. Es lo correcto cuando la campaña va a todos.
 *  3. El nombre de la casa. Sin respaldo, una campaña general a un lead que nunca ha reservado
 *     volvería a dejar la frase rota; y aquí el hueco no se nota al escribirla, solo al leerla
 *     el cliente.
 */
export const CASA = "Familia del Amor";

export function localDeContacto(contacto = {}, { casa = CASA } = {}) {
  return String(contacto.local || contacto.ultimo_local || casa || "").trim();
}

/** ¿Este texto pide un cupón personal? Lo consulta el envío para saber si tiene que emitir uno. */
export const pideCupon = (texto) => /\{cupon\}/i.test(String(texto == null ? "" : texto));

// Sustituye variables de plantilla en el texto. Reutilizable por Campañas.
// Soporta {nombre} {apellidos} {nombre_completo} {local} {cupon}. Sin valor → cadena vacía.
//
// `{cupon}` es distinta de las demás: las otras salen de datos que ya existen, y esta obliga a
// EMITIR algo —un cupón de un solo uso, distinto para cada persona— antes de poder sustituirla.
// Por eso el envío la resuelve aparte y deja aquí la dirección ya hecha, en `contacto.cupon`.
// Si llegara vacía no se manda el mensaje: ver `enviarLoteWA` en server.js. Un «te invitamos a
// un café 👉» sin enlace detrás es peor que no escribir.
export function aplicarVariables(texto, contacto = {}, { casa = CASA } = {}) {
  const nombre = (contacto.nombre || "").trim();
  const apellidos = (contacto.apellidos || "").trim();
  const local = localDeContacto(contacto, { casa });
  const completo = `${nombre} ${apellidos}`.trim();
  const limpio = String(texto == null ? "" : texto)
    // Primero el cupón: es una dirección web y no debe pasar por las limpiezas de puntuación
    // pensadas para nombres. Se sustituye antes para que lo que quede ya sea texto final.
    .replace(/\{cupon\}/gi, String(contacto.cupon || "").trim())
    .replace(/\{nombre_completo\}/gi, completo)
    .replace(/\{nombre\}/gi, nombre)
    .replace(/\{apellidos\}/gi, apellidos)
    .replace(/\{local\}/gi, local)
    .replace(/[ \t]{2,}/g, " ")
    .replace(/[ \t]+([!?.,;:])/g, "$1")
    // Una variable vacía deja su puntuación huérfana: «{nombre}, hace tiempo…» se convierte
    // en «, hace tiempo…» cuando la ficha no tiene nombre, y hay fichas sin nombre (las que
    // vienen de una reserva por teléfono, por ejemplo). Se limpia lo que queda colgando al
    // principio y en medio, y se recupera la mayúscula.
    .replace(/^[\s,;:.]+/, "")
    .replace(/([¡¿])\s*[,;:]+\s*/g, "$1")
    // La coma también puede quedar colgando por delante: «¡Felicidades, {nombre}!» sin
    // nombre daba «¡Felicidades,!». Una coma pegada a un cierre o al final sobra siempre.
    .replace(/[,;:]+(?=\s*[!?.…]|$)/g, "")
    .replace(/\s+,/g, ",")
    .trim();

  // La mayúscula inicial se pone porque quitar un «{nombre}» vacío suele dejar la frase
  // empezando en minúscula. PERO NO si el mensaje arranca con una dirección web: un mensaje
  // que es solo «{cupon}» salía como «Https://…», y ese ya no es el mismo enlace — hay
  // clientes que con el esquema en mayúscula no lo convierten en enlace pulsable.
  return /^(https?:\/\/|www\.)/i.test(limpio) ? limpio : limpio.replace(/^([a-záéíóúüñ])/, (c) => c.toUpperCase());
}

// ¿Se puede enviar por WhatsApp a este contacto? Regla legal: nunca a bajas.
// soloOptIn (opcional) restringe además a quienes dieron consentimiento explícito.
export function contactoEnviableWA(c = {}, { soloOptIn = false } = {}) {
  const tel = formatTelefonoES(c.telefono);
  if (!tel) return { ok: false, motivo: "sin_telefono" };
  if (c.baja === 1 || c.baja === true || c.baja === "1") return { ok: false, motivo: "baja" };
  if (soloOptIn && !(c.opt_in_wa === 1 || c.opt_in_wa === true || c.opt_in_wa === "1")) return { ok: false, motivo: "sin_optin" };
  return { ok: true };
}

// Filtra una lista de contactos a los enviables por WhatsApp; devuelve aptos + desglose de omitidos.
export function filtrarEnviablesWA(contactos = [], opts = {}) {
  const aptos = [];
  const omitidos = { baja: 0, sin_telefono: 0, sin_optin: 0 };
  // Dos fichas con el mismo móvil son una persona: cuenta y recibe una vez.
  const vistos = new Set();
  for (const c of contactos) {
    const r = contactoEnviableWA(c, opts), k = clave9(c?.telefono);
    if (r.ok && k && vistos.has(k)) continue;
    if (r.ok && k) vistos.add(k);
    if (r.ok) aptos.push(c);
    else if (omitidos[r.motivo] != null) omitidos[r.motivo]++;
  }
  return { aptos, omitidos };
}

// Aplica el tope diario: separa lo que entra hoy de lo que se pospone.
// maxDiario<=0 o null ⇒ sin tope. yaEnviadosHoy descuenta del cupo.
export function dividirPorTope(contactos = [], { maxDiario = 0, yaEnviadosHoy = 0 } = {}) {
  if (!maxDiario || maxDiario <= 0) return { aEnviar: contactos.slice(), pospuestos: [] };
  const cupo = Math.max(0, maxDiario - Math.max(0, yaEnviadosHoy));
  return { aEnviar: contactos.slice(0, cupo), pospuestos: contactos.slice(cupo) };
}

// Retardo entre envíos con jitter (anti-baneo). rnd inyectable para tests deterministas.
export function delayConJitter(minMs = 6000, maxMs = 15000, rnd = Math.random) {
  const lo = Math.min(minMs, maxMs), hi = Math.max(minMs, maxMs);
  return Math.round(lo + rnd() * (hi - lo));
}

/**
 * A quién se escribe al RETOMAR una campaña (dic 2026).
 *
 * Antes se recalculaba la audiencia con el filtro y entraba todo cliente nuevo, y los que
 * habían fallado contaban siempre como pendientes: la campaña no terminaba nunca y seguía
 * escribiendo a cada alta. Ahora:
 *   · con destinatarios fijados → solo esos, menos los ya enviados o intentados;
 *   · sin fijar y sin haber empezado → se fijan los de hoy (es su primera salida);
 *   · sin fijar y ya empezada (campañas de antes de esto) → se cierra: no se sabe a quién iba.
 * `aptosHoy` ya viene filtrado por bajas y permisos: quien se dio de baja después, no la recibe.
 */
export function pendientesCampana({ aptosHoy = [], fijados = null, yaHechos = new Set(), empezada = false }) {
  if (!fijados && empezada) return { accion: "cerrar", pendientes: [] };
  const base = fijados ? aptosHoy.filter((c) => fijados.has(clave9(c.telefono))) : aptosHoy;
  const pendientes = base.filter((c) => !yaHechos.has(clave9(c.telefono)));
  return { accion: fijados ? "seguir" : "fijar", pendientes };
}

/** ¿El lote que está saliendo lleva un texto o una foto que ya no son los de la campaña? */
export function loteCaducado(salida, ahora) {
  return String(salida?.mensaje || "") !== String(ahora?.mensaje || "") || String(salida?.adjunto_url || "") !== String(ahora?.adjunto_url || "");
}

/** ¿Ya ha pasado el último día en que podía salir la campaña? Ese día está incluido. Fechas AAAA-MM-DD de Madrid. */
export const fueraDePlazo = (hasta, hoy) => !!hasta && String(hoy) > String(hasta);
