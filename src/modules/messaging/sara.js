// LAS DECISIONES DE SARA QUE NO LAS TOMA EL MODELO.
//
// Aquí vive lo que tiene que ser CIERTO pase lo que pase: si una conversación está en manos de
// una persona, si el cliente ha pedido hablar con alguien, y en qué idioma se le habla cuando su
// mensaje no da para decidirlo.
//
// Ni base de datos, ni red, ni modelo. Son reglas, y las reglas se prueban solas.
//
// ── POR QUÉ ESTO NO ES TRABAJO DEL MODELO ───────────────────────────────────────────────────
//
// Porque de dos de estas cosas depende que Sara CALLE. Dejarle decidir a un modelo si sigue
// hablando cuando una persona ha tomado la conversación es dejar que a veces no calle, y eso se
// nota en el móvil de un cliente que está esperando a alguien de verdad.
//
// El idioma sí lo decide el modelo —conversar con naturalidad no es traducir— pero la PISTA que
// se le da cuando el mensaje es «Hola» sale de aquí.

// ═════════════════════════════════════════════════════════════════════════════════════════════
//  LA PAUSA
// ═════════════════════════════════════════════════════════════════════════════════════════════

import { LOCALES_RESERVA } from "../reservas/disponibilidad.js";

export const ESTADO_IA = Object.freeze({ ACTIVA: "activa", PAUSADA: "pausada" });

/** Por qué se paró Sara. Sirve para que el equipo sepa qué le están pidiendo antes de abrirla. */
export const MOTIVO_PAUSA = Object.freeze({
  PIDIO_PERSONA: "pidio_persona",     // el cliente lo pidió con todas las letras
  CONSULTA: "consulta",               // Sara no sabía algo y lo pasó al equipo
  MANUAL: "manual",                   // alguien la paró desde el panel
});

export const ETIQUETA_MOTIVO = Object.freeze({
  [MOTIVO_PAUSA.PIDIO_PERSONA]: "Pidió hablar con una persona",
  [MOTIVO_PAUSA.CONSULTA]: "Sara no sabía la respuesta",
  [MOTIVO_PAUSA.MANUAL]: "Pausada desde el panel",
});

/**
 * ¿Está esta conversación en manos de una persona?
 *
 * FALLA HACIA LA PAUSA, y es deliberado al revés que casi todo lo demás de esta casa: solo la
 * cadena exacta `"pausada"` pausa, pero si la fila no se puede leer, quien llama decide. Aquí la
 * función es estricta y no adivina; el que consulta la base ya tiene su `try`.
 */
export const estaPausada = (fila) => String(fila?.estado_ia || "") === ESTADO_IA.PAUSADA;

/** Lo que se escribe al pausar. Un solo sitio, para que el panel y la herramienta coincidan. */
export function marcarPausa({ motivo = MOTIVO_PAUSA.MANUAL, por = "sara", ahora } = {}) {
  return {
    estado_ia: ESTADO_IA.PAUSADA,
    pausa_motivo: Object.values(MOTIVO_PAUSA).includes(motivo) ? motivo : MOTIVO_PAUSA.MANUAL,
    pausado_en: ahora || new Date().toISOString(),
    pausado_por: String(por || "sara").slice(0, 60),
  };
}

/** Lo que se escribe al reactivar. El historial NO se toca: es lo que hace que no empiece de cero. */
export const marcarActiva = () => ({
  estado_ia: ESTADO_IA.ACTIVA, pausa_motivo: null, pausado_en: null, pausado_por: null,
});

// ═════════════════════════════════════════════════════════════════════════════════════════════
//  EL IDIOMA
// ═════════════════════════════════════════════════════════════════════════════════════════════

export const IDIOMAS = Object.freeze(["ca", "es", "en"]);
export const IDIOMA_POR_DEFECTO = "es";

/**
 * ¿Da este mensaje para decidir el idioma?
 *
 * «Hola», «Sí», «Ok», «👍» valen igual en tres idiomas. Con eso no se decide nada, y decidir con
 * eso es lo que hace que Sara cambie de idioma a mitad de conversación por un «vale».
 */
export function esAmbiguo(texto) {
  const t = String(texto || "").trim();
  if (!t) return true;
  if (/^(?:bon dia|bona tarda|bona nit|moltes gràcies|gràcies|d[’']acord)[!.?\s]*$/i.test(t)) return false;
  const palabras = t.replace(/[^\p{L}\p{N}\s'’·]/gu, " ").split(/\s+/).filter(Boolean);
  return palabras.length < 3;
}

/**
 * UNA PISTA DEL IDIOMA DE UN TEXTO. No es un detector, y no pretende serlo.
 *
 * Solo mira marcas que NO se comparten: «·l» geminada o «amb» solo existen en catalán; «the» o
 * «I'm» solo en inglés. Lo que no cae claramente en ninguna devuelve `null`, y `null` significa
 * «no lo sé», que es una respuesta válida y mejor que una equivocada.
 *
 * ── POR QUÉ NO SE TRADUCE AQUÍ ──────────────────────────────────────────────────────────────
 *
 * Porque esto NO decide en qué idioma responde Sara: eso lo decide el modelo leyendo el mensaje,
 * que es lo que hace bien. Esta pista solo se le pasa cuando el mensaje de ahora es «Hola» y hay
 * que desempatar con lo anterior.
 */
export function pistaIdioma(texto) {
  const t = ` ${String(texto || "").toLowerCase()} `;
  if (!t.trim()) return null;

  const marcas = {
    // Catalán: geminada, apóstrofos característicos y palabras que el castellano no tiene.
    ca: [/bon dia|bona tarda|bona nit|d[’']acord/, /l·l/, /\bamb\b/, /\baixò\b/, /\baixí\b/, /\bperò\b/, /\bmolt\b/, /\bvull\b/, /\bpuc\b/,
         /\btreballo\b/, /\bdia\b.*\bmatí\b/, /\bsi us plau\b/, /\bgràcies\b/, /\bendavant\b/,
         /\b(?:teniu|tenim|obert[sa]?|tancat[sa]?|sopar|llavors)\b/, /\bja us ho\b/, /\bnosaltres\b/, /\bserem\b/, /\bqualsevol\b/, /\bd'un\b|\bd'una\b|\bl'altre\b|\bm'agrada\b/, /\bquè\b/,
         /\bpersona\b.*\bparlar\b|\bparlar\b/],
    en: [/\bthe\b/, /\bi'm\b/, /\bcan i\b/, /\bcould\b/, /\bwould\b/, /\banother\b/, /\bplease\b/,
         /\bthanks\b|\bthank you\b|^ hello[!.? ]*$/, /\bspeak\b/, /\bsomeone\b/, /\bwhat\b/, /\bwhen\b/, /\bdoes\b/, /\byour\b/],
    es: [/[¿¡]/, /\b(?:estaba|estábamos|dijo|dijimos|nosotros|vosotros|también)\b/, /\bpero\b/, /\bmuy\b/, /\bpuedo\b/, /\btrabajo\b/, /\bgracias\b/, /\bpersona\b.*\bhablar\b|\bhablar\b/,
         /\botro día\b/, /\bmañana\b/, /\bquiero\b/, /\busted\b/, /\bqué\b/, /\bcómo\b/],
  };

  const puntos = {};
  for (const [idioma, res] of Object.entries(marcas)) {
    puntos[idioma] = res.reduce((n, re) => n + (re.test(t) ? 1 : 0), 0);
  }
  const orden = Object.entries(puntos).sort((a, b) => b[1] - a[1]);
  // Sin marcas, o con empate en cabeza, no se dice nada: un empate es no saberlo.
  if (!orden[0][1] || orden[0][1] === orden[1][1]) return null;
  return orden[0][0];
}

/**
 * EL IDIOMA QUE SE LE SUGIERE A SARA, con la prioridad que pidió el usuario:
 *
 *   1. el último mensaje del cliente que dé para decidirlo;
 *   2. si el de ahora es ambiguo, el predominante de los suyos anteriores;
 *   3. el que sepamos del contacto o de la campaña;
 *   4. castellano.
 *
 * Y lo importante: el idioma del CLIENTE gana al de la campaña. Un mensaje automático en catalán
 * seguido de «Can I use it another day?» se contesta en inglés, no en catalán.
 *
 * Devuelve `{ idioma, fuente }`: la fuente hace falta para poder decirle al modelo si esto es una
 * certeza o una suposición, que no es lo mismo.
 */
export function idiomaSugerido({ mensajesCliente = [], idiomaContacto = null, idiomaCampana = null } = {}) {
  const suyos = mensajesCliente.filter((m) => String(m || "").trim()).reverse(); // del más nuevo

  // 1 · El último que dé para decidir. Los ambiguos —«Ok», «Sí»— se saltan: no dicen nada, y
  //     pararse en ellos es justo lo que hace que Sara cambie de idioma por un «vale».
  for (let i = 0; i < suyos.length; i += 1) {
    const p = pistaIdioma(suyos[i]);
    if (esAmbiguo(suyos[i]) && !p) continue;
    // La FUENTE distingue si lo decidió el mensaje de ahora o uno anterior, y no es cosmética:
    // solo lo que dice el mensaje de ahora se guarda en la ficha como dato del cliente.
    if (p) return { idioma: p, fuente: i === 0 ? "mensaje" : "historial" };
    break;   // el último significativo manda; si no se reconoce, no se sigue hacia atrás
  }

  // 2 · El predominante de los suyos, cuando el de ahora no dice nada.
  const votos = {};
  for (const m of suyos) {
    const p = pistaIdioma(m);
    if (p) votos[p] = (votos[p] || 0) + 1;
  }
  const masVotado = Object.entries(votos).sort((a, b) => b[1] - a[1])[0];
  if (masVotado) return { idioma: masVotado[0], fuente: "historial" };

  // 3 · Lo que sepamos de él, y si no, de la campaña por la que llegó.
  if (IDIOMAS.includes(idiomaContacto)) return { idioma: idiomaContacto, fuente: "contacto" };
  if (IDIOMAS.includes(idiomaCampana)) return { idioma: idiomaCampana, fuente: "campana" };

  // 4 · Y si no hay nada, el de la casa.
  return { idioma: IDIOMA_POR_DEFECTO, fuente: "defecto" };
}

const NOMBRE_IDIOMA = Object.freeze({ ca: "catalán", es: "castellano", en: "inglés" });

/**
 * La línea de contexto sobre el idioma.
 *
 * Se le dice como PISTA, no como orden, y se deja claro que manda el mensaje que tiene delante:
 * si el cliente acaba de cambiar a otro idioma —incluso a uno que esta función no reconoce— el
 * modelo lo ve y debe seguirle. Una orden rígida aquí haría lo contrario de lo que se quiere.
 */
export function lineaIdioma({ idioma, fuente } = {}) {
  const nombre = NOMBRE_IDIOMA[idioma] || idioma || NOMBRE_IDIOMA.es;
  const porque = fuente === "mensaje" ? "por lo que acaba de escribir"
    : fuente === "historial" ? "por sus mensajes anteriores"
    : fuente === "contacto" ? "por lo que sabemos de este contacto"
    : fuente === "campana" ? "por la campaña por la que llegó"
    : "por defecto, al no tener nada mejor";
  return `[CONTEXTO INTERNO: este cliente parece hablar ${nombre} (${porque}). `
    + `Respóndele en SU idioma, conversando con naturalidad — no traduzcas literalmente. `
    + `Si el mensaje que tienes delante está en otro idioma, incluso uno distinto de estos, `
    + `manda ese: el idioma del cliente siempre gana al de cualquier campaña anterior.]`;
}

// ═════════════════════════════════════════════════════════════════════════════════════════════
//  PEDIR HABLAR CON UNA PERSONA
// ═════════════════════════════════════════════════════════════════════════════════════════════

/**
 * ¿Está pidiendo hablar con alguien de verdad?
 *
 * ── POR QUÉ ADEMÁS DE LA HERRAMIENTA ────────────────────────────────────────────────────────
 *
 * Sara tiene una herramienta para derivar y el prompt le dice que la intención manda. Pero un
 * modelo puede no llamarla, y entonces seguiría intentando resolver a alguien que ya ha dicho
 * tres veces que quiere una persona. Esto es la red: se mira ANTES de llamar al modelo y, si es
 * inequívoco, se deriva sin preguntarle.
 *
 * Se busca lo INEQUÍVOCO en los tres idiomas y nada más. «Hay alguien ahí» no entra: puede ser
 * simplemente comprobar si el chat está vivo, y derivar a quien no lo pidió también molesta.
 */
const PIDE_PERSONA = [
  // castellano
  /\b(hablar|habl(o|ar)e?|pasame|pásame|p[áa]same con|contactar)\b[^.?!]{0,30}\b(persona|alguien|humano|human[oa]|encargad[oa]|trabajador|responsable|jefe)\b/i,
  /\b(quiero|puedo|podr[íi]a|necesito|me gustar[íi]a)\b[^.?!]{0,30}\b(persona|alguien|humano|encargad[oa]|trabajador|responsable)\b/i,
  /\bno (quiero|me sirve)\b[^.?!]{0,20}\b(bot|m[áa]quina|robot|ia)\b/i,
  // catalán
  /\b(parlar|parla|passa'?m|contactar)\b[^.?!]{0,30}\b(persona|alg[úu]|hum[àa]|encarregat|treballador|responsable)\b/i,
  /\b(vull|puc|podria|necessito|m'agradaria)\b[^.?!]{0,30}\b(persona|alg[úu]|hum[àa]|encarregat|treballador|responsable)\b/i,
  // inglés
  /\b(talk|speak|chat)\b[^.?!]{0,30}\b(person|someone|somebody|human|agent|manager|staff)\b/i,
  /\b(can|could|may) i\b[^.?!]{0,30}\b(person|someone|somebody|human|agent|manager)\b/i,
  /\breal (person|human)\b/i,
];

export function pidePersona(texto) {
  const t = String(texto || "");
  if (!t.trim()) return false;
  const sinNegaciones = t.replace(/(?:no (?:hace falta|necesito)|no quiero hablar|no cal|no vull parlar|no necessito|(?:do not|don['’]t) (?:need|want) to (?:talk|speak))[^.!?;\n]*/gi, '');
  return PIDE_PERSONA.some((re) => re.test(sinNegaciones));
}

/** Un agradecimiento no abre otra venta ni necesita consultar al modelo. */
export function respuestaCortesia(texto, idioma, conInvitacion) {
  if (!conInvitacion) return null;
  const t = String(texto || '').toLowerCase().normalize('NFD').replace(/\p{M}/gu, '')
    .replace(/[^\p{L}\p{N}\s]/gu, ' ').replace(/\s+/g, ' ').trim();
  if (!/^(moltes gracies|gracies|muchas gracias|gracias|thanks|thank you|merci)( (a tu|a ti))?$/.test(t)) return null;
  return idioma === 'ca' ? 'De res! T’hi esperem 😊'
    : idioma === 'en' ? 'You’re welcome! We look forward to seeing you 😊'
    : '¡De nada! Te esperamos 😊';
}

/** Correcciones inequívocas de interferencias detectadas; nunca modifica datos ni condiciones. */
export function pulirCatalan(texto, idioma) {
  if (idioma !== 'ca') return texto;
  return String(texto).split(/(https?:\/\/\S+)/gi).map((parte, i) => i % 2 ? parte : parte.replace(/[¿¡]/g, '')
    .replace(/\bPerfecto\b/g, 'Perfecte').replace(/\bperfecto\b/g, 'perfecte')
    .replace(/\bDime\b/g, 'Digues-me').replace(/\bdime\b/g, 'digues-me')
    .replace(/\balgo\b/g, 'alguna cosa').replace(/\bsi necesites\b/g, 'si necessites')
    .replace(/\bnecesites\b/g, 'necessitis')
    .replace(/\bpuga\b/g, 'pugui')).join('');
}

/** La cita expresa manda. Un envío comercial intercalado no borra la última pregunta del equipo. */
export function referenciaRespuesta(historial = [], citado) {
  if (citado?.texto && citado.deNosotros) return citado.texto;
  for (let i = historial.length - 1; i >= 0; i--) {
    const t = historial[i];
    if (t.role !== 'assistant' || !t.content || t.content.startsWith('[CONTEXTO INTERNO:')) continue;
    const origen = historial[i - 1]?.content || '';
    if (/^\[CONTEXTO INTERNO: El cliente recibió.*(?:una campaña automática| · comercial · )/.test(origen)) continue;
    return t.content;
  }
  return '';
}

const breve = {
  es: { llegada: '¡Hasta ahora!', agradece: '¡De nada!', ok: '¡Perfecto!', saludo: 'Hola, ¿en qué te ayudo?', persona: 'He pasado tu mensaje al equipo.', mismaMesa: 'Gracias por aclararlo.' },
  ca: { llegada: 'Fins ara!', agradece: 'De res!', ok: 'Perfecte!', saludo: 'Hola, en què et puc ajudar?', persona: 'He passat el teu missatge a l’equip.', mismaMesa: 'Gràcies per aclarir-ho.' },
  en: { llegada: 'See you shortly!', agradece: 'You’re welcome!', ok: 'All right!', saludo: 'Hi, how can I help?', persona: 'I’ve passed your message to the team.', mismaMesa: 'Thanks for clarifying.' },
};

export function textoBreve(tipo, idioma) {
  return (breve[idioma] || breve.es)[tipo];
}

export function respuestaBreve(mensaje, anterior, idioma) {
  const t = String(mensaje || '').normalize('NFD').replace(/\p{M}/gu, '').toLowerCase()
    .replace(/[^\p{L}\p{N}\s]/gu, ' ').replace(/\s+/g, ' ').trim();
  if (/^(?:arrivo|ya llego|ya llegamos|estoy llegando|estamos llegando|ja arribo|ja arribem|on my way|on our way)(?: (?:gracias|gracies|thanks))?$/.test(t)) return textoBreve('llegada', idioma);
  const composicion = /^(?:(?:gracias|gracies|thanks) )?(?:seremos|serem|we will be) (\d+|[a-z]+) (?:adultos|adults) (?:y|i|and) (\d+|[a-z]+) (?:ninos?|nen[sa]?|nens|child|children)$/.exec(t);
  const totalConfirmado = /(?:reserva confirmada|booking confirmed)[\s\S]*?\b(\d+) (?:personas|persones|guests?)\b/i.exec(anterior);
  if (composicion && totalConfirmado) {
    const numeros = {un:1, uno:1, una:1, one:1, dos:2, dues:2, two:2, tres:3, three:3,
      cuatro:4, quatre:4, four:4, cinco:5, cinc:5, five:5, seis:6, sis:6, six:6, siete:7, set:7, seven:7};
    const total = (numeros[composicion[1]] || Number(composicion[1])) + (numeros[composicion[2]] || Number(composicion[2]));
    if (total === Number(totalConfirmado[1])) return textoBreve('mismaMesa', idioma);
  }
  if (!anterior && /^(?:hola|bon dia|bona tarda|bona nit|buenos dias|buenas tardes|buenas noches|hello|hi|hey)$/.test(t)) {
    return textoBreve('saludo', idioma);
  }
  if (/[?？]|\b(?:conf[ií]rmame|confirma si|av[ií]same si|d[ií]me si|fes-me saber si|let me know|reply to confirm)\b/i.test(anterior)) return null;
  if (anterior && /^👍[🏻🏼🏽🏾🏿]?$/u.test(String(mensaje).trim())) return textoBreve('ok', idioma);
  if (/^(?:muchas gracias|gracias|moltes gracies|gracies|thank you|thanks|merci|ok perfecto gracias)$/.test(t)) return textoBreve('agradece', idioma);
  if (/^(?:ok(?:ay)?|vale|perfect[oe]|d acord|de acuerdo|entendido|entes)$/.test(t)
      && /reserva confirmada|reserva (?:ha quedat|ha quedado) confirmada|reservation (?:is )?confirmed|booking (?:is )?confirmed/i.test(anterior)) return textoBreve('ok', idioma);
  return null;
}

/** Los datos de la última reserva pueden orientar una pregunta, pero no elegir qué mesa borrar. */
export function datosCancelacionConfirmados(input, mensajes, referencia) {
  const normal = texto => String(texto || '').normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
  const ultimo = normal(mensajes.at(-1));
  const acepta = /^(?:si|yes|ok|vale|d[’']?acord|confirmo|adelante)[.!\s]*$/.test(ultimo)
    && /cancel|anul/.test(normal(referencia));
  const horas = texto => [...normal(texto).matchAll(/(?:\b(?:a|de) las |\b(?:a|de) les |\bat |^)([01]?\d|2[0-3])(?::([0-5]\d)|\s*h)?(?=\s|[.,!?]|$)|\b([01]?\d|2[0-3])(?::([0-5]\d)|\s*h)(?!\d)/g)]
    .map(m => (m[1] || m[3]).padStart(2, '0') + ':' + (m[2] || m[4] || '00'));
  const anteriores = acepta ? mensajes.slice(-3, -1).map(normal) : [];
  const propuesta = acepta && new Set(horas(referencia)).size <= 1 ? normal(referencia) : '';
  const textos = [ultimo, ...anteriores, propuesta];
  const {dia, hora, local, nombre} = input || {};
  const [nombreLocal, ciudad] = normal(local).split(' - ');
  const locales = LOCALES_RESERVA.map(l => normal(l).split(' - '));
  const municipioUnico = ciudad && locales.filter(([, sitio]) => sitio === ciudad).length === 1;
  const nombreUnico = locales.filter(([nombre]) => nombre === nombreLocal).length === 1;
  const sitio = local && textos.some(t => t.includes(normal(local)) ||
    (nombreUnico && t.includes(nombreLocal)) ||
    (municipioUnico && t.includes(ciudad)) ||
    (ciudad && t.includes(nombreLocal) && t.includes(ciudad)));
  const palabras = texto => ' ' + normal(texto).replace(/[^\p{L}\p{N}]+/gu, ' ').trim() + ' ';
  const horasCliente = [...new Set(textos.flatMap(horas))];
  return {
    dia,
    ...(hora && horasCliente.length === 1 && horasCliente[0] === hora ? {hora} : {}),
    ...(sitio ? {local} : {}),
    ...(nombre && textos.some(t => palabras(t).includes(palabras(nombre))) ? {nombre} : {}),
  };
}
