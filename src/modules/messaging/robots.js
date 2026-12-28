// CUÁNDO SARA NO TIENE QUE CONTESTAR, Y QUÉ RESERVA SE LE CUENTA (24 dic 2026).
//
// Tres casos reales de la felicitación de Navidad:
//   · Una floristería tiene respuesta automática («no et puc respondre, ho faré dins de l'horari»).
//     Sara la leyó como un mensaje y le confirmó «per demà» una reserva que había sido AYER.
//   · Sara y otro robot se estuvieron dando las gracias diez veces.
//   · La reserva de ayer se le pasaba como si siguiera viva.
//
// Son reglas y no decisiones del modelo: de ellas depende que calle. Ante la duda, contesta.

import { nombreMenu } from "../reservas/menus.js";
const plano = (t) => String(t || "").normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().replace(/[’`´]/g, "'").replace(/\s+/g, " ").trim();

const LO_DICE = /\b(?:respuesta|mensaje|contestacion|servicio) automatic[oa]\b|\b(?:resposta|missatge|servei) automatic[a]?\b|\bauto-?(?:reply|respuesta|resposta)\b|\bautomat(?:ic|ed) (?:reply|response|message)\b|\bout of (?:the )?office\b|\b(?:soy|som|soc|es) un (?:bot|robot|asistente virtual|assistent virtual)\b/;
const AGRADECE = /\b(?:gracias|gracies|thank you|thanks|merci)\b.{0,25}\b(?:mensaje|missatge|message|contactar|contactarnos|contacte|contacto|escribir|escribirnos|escriure|escriure'ns|comunicarte|comunicarse|contacting|reaching out|writing)\b/;
const NO_ESTA = /\bno (?:et|us|te|os|le|les) (?:puc|podem|puedo|podemos)\b|\bno (?:puc|podem|puedo|podemos) (?:respondre|atendre|contestar|responder|atender)|\b(?:horari|horario) (?:laboral|comercial|d'atencio|de atencion|d'oficina|de oficina)\b|\bfora d'horari\b|\bfuera de(?:l)? horario\b|\b(?:te|le|os|et|us) (?:responderemos|contestaremos|atenderemos|respondrem|contestarem|atendrem|respondere|contestare)\b|\b(?:lo antes posible|en breve|tan pronto como|com mes aviat|ben aviat|al mes aviat possible|as soon as possible|get back to you)\b|\b(?:estamos|estem|estoy|estic) (?:cerrados?|tancats?|de vacaciones|de vacances|ausente|absent)\b/;
const SALUDO_EMPRESA = /\b(?:gracias por|gracies per) (?:contactar|comunicarte|comunicarse|posar-te en contacte|ponerte en contacto)\b.{0,20}\b(?:con|amb)\b.*\b(?:en que|como|com) (?:puedo|podemos|et podem|et puc|te podemos|te puedo|us podem) ?(?:ayudar|ajudar)/;

/** ¿Lo ha contestado el teléfono solo? Quien pregunta por una reserva o la carta, no. */
export function esRespuestaAutomatica(texto) {
  const t = plano(texto);
  if (t.length < 20) return false;
  if (LO_DICE.test(t) || SALUDO_EMPRESA.test(t)) return true;
  return AGRADECE.test(t) && NO_ESTA.test(t) && !/\b(?:reserv|mesa|taula|table|booking)/.test(t);
}

const CORTES = new Set(("gracias gracies muchas moltes thank thanks you merci igualmente igualment igual felices feliz bones bon bona bons festes fiestas navidad navidades nadal any ano nuevo nou any year "
  + "prospero happy merry christmas new holidays a ti tu vosotros vosaltres tambien tambe para per y i and the to too same all todos tots tothom el la los les un una de del que lo us os et te vaya "
  + "abrazo abrazos abracada beso besos petons peto petonets familia equipo equip desde des adios adeu hasta fins pronto aviat luego 2027 2026 salut salud mucha molta hola buenas sara amor passeu paseis pasadlo pasalo bien be bien genial").split(" "));
const FIESTAS = /\b(?:fiestas|festes|navidad(?:es)?|nadal|christmas|holidays|ano nuevo|any nou|new year)\b/;

/** Solo da las gracias o felicita: no pide nada. Un «ok» o un «sí» NO: pueden confirmar una reserva. */
export function esCortesia(texto) {
  const crudo = String(texto || "").trim();
  if (!crudo || /[?¿]/.test(crudo)) return false;
  const palabras = plano(crudo).replace(/[^\p{L}\p{N}\s]/gu, " ").split(/\s+/).filter(Boolean);
  if (!palabras.length) return /\p{Extended_Pictographic}/u.test(crudo) && !/[👍👌✅]/u.test(crudo);
  return palabras.length <= 25 && palabras.every((p) => CORTES.has(p)) && /\b(?:graci|thank|merci|igual|feli|bon|happy|merry|abra|adeu|adios|beso|peto)/.test(plano(crudo));
}

/** A una felicitación se contesta con otra, sin pasar por la IA (que aprovechaba para hablar de reservas). */
export function respuestaFelicitacion(texto, idioma = "es") {
  if (!esCortesia(texto) || !FIESTAS.test(plano(texto))) return null;
  return { ca: "Moltes gràcies, igualment! Bones festes 🎄", en: "Thank you, same to you! Happy holidays 🎄" }[idioma] || "¡Muchas gracias, igualmente! Felices fiestas 🎄";
}

/**
 * Para no quedarse hablando con otra máquina. En memoria: si se reinicia, empieza de cero.
 *   · Las gracias se contestan una vez; hasta que el cliente diga otra cosa, no se repiten.
 *   · Seis mensajes seguidos que llegan a los pocos segundos del nuestro: no es una persona. Una hora callada.
 */
export const RAPIDO_MS = 8000, SEGUIDOS = 6, CALLADA_MS = 3600000;
export function crearFrenoRobots({ ahora = Date.now } = {}) {
  const m = new Map();
  const de = (jid) => { if (!m.has(jid)) { if (m.size > 2000) m.delete(m.keys().next().value); m.set(jid, { rapidos: 0 }); } return m.get(jid); };
  return {
    /** Antes de contestar. → null, "cortesia" o "robot" (y `nuevo` la primera vez que se detecta). */
    entra(jid, texto, llegada = ahora()) {
      const e = de(jid);
      if (e.hasta > ahora()) return { motivo: "robot", nuevo: false };
      e.rapidos = e.enviado && llegada - e.enviado <= RAPIDO_MS ? e.rapidos + 1 : 0;
      if (e.rapidos >= SEGUIDOS) { e.hasta = ahora() + CALLADA_MS; e.rapidos = 0; return { motivo: "robot", nuevo: true }; }
      if (!esCortesia(texto)) { e.cortesia = false; return null; }
      return e.cortesia ? { motivo: "cortesia", nuevo: false } : null;
    },
    enviada(jid, texto) { const e = de(jid); e.enviado = ahora(); if (esCortesia(texto)) e.cortesia = true; },
  };
}

const dias = (a, b) => Math.round((Date.parse(a) - Date.parse(b)) / 86400000);
/**
 * Lo que se le cuenta a Sara de las reservas de quien escribe. `filas`: las suyas desde ayer.
 * Manda la próxima. Si solo hay una pasada, se dice que ya pasó.
 */
export function contextoReserva(filas = [], { hoy }) {
  const buenas = filas.filter((r) => /^\d{4}-\d{2}-\d{2}/.test(r?.dia || "")).sort((a, b) => `${a.dia} ${a.hora}`.localeCompare(`${b.dia} ${b.hora}`));
  const r = buenas.find((x) => x.dia >= hoy) || buenas.at(-1);
  if (!r) return "";
  const n = dias(r.dia, hoy);
  const cuando = n === 0 ? "HOY" : n === 1 ? "MAÑANA" : n === -1 ? "AYER" : n > 1 ? `dentro de ${n} días` : `hace ${-n} días`;
  const datos = `${r.local}, ${r.dia} (${cuando}) a las ${r.hora}, ${r.personas} persona${r.personas > 1 ? "s" : ""}, a nombre de ${r.nombre_reserva}${r.menu ? `, con el menú ${nombreMenu(r.menu)} ya apuntado` : ""}`;
  if (n < 0) return ` [CONTEXTO INTERNO: este cliente tuvo una reserva que YA HA PASADO: ${datos}. No la confirmes ni la recuerdes como pendiente. Menciónala solo si él habla de esa visita.]`;
  return ` [CONTEXTO INTERNO: Este cliente tiene una reserva registrada: ${datos}. Háblale de ella solo si su mensaje trata de la reserva; si solo saluda, felicita o da las gracias, no la menciones. NO empieces una reserva nueva salvo que la pida explícitamente. Si en este mensaje ELIGE, cambia o quita un menú de grupo, primero llama a modificar_reserva (dia ${r.dia}, nuevo_menu): decir «apuntado» no lo apunta.]`;
}

const MESES = { enero: 1, gener: 1, january: 1, febrero: 2, febrer: 2, february: 2, marzo: 3, marc: 3, march: 3, abril: 4, april: 4, mayo: 5, maig: 5, may: 5, junio: 6, juny: 6, june: 6, julio: 7, juliol: 7, july: 7,
  agosto: 8, agost: 8, august: 8, septiembre: 9, setiembre: 9, setembre: 9, september: 9, octubre: 10, october: 10, noviembre: 11, novembre: 11, november: 11, diciembre: 12, desembre: 12, december: 12 };
const MES = Object.keys(MESES).join("|");
/** Última red: ¿la respuesta da por confirmada una reserva de un día que ya pasó? */
export function confirmaFechaPasada(texto, hoy) {
  const t = plano(texto);
  if (!/\b(?:confirmad[ao]|confirmed|te esperamos|os esperamos|t'esperem|us esperem)\b/.test(t)) return false;
  const [a] = hoy.split("-").map(Number);
  const citas = [...t.matchAll(new RegExp(`\\b(\\d{1,2}) (?:de |d')?(${MES})\\b`, "g"))].map((x) => [x[1], x[2]])
    .concat([...t.matchAll(new RegExp(`\\b(${MES}) (\\d{1,2})\\b`, "g"))].map((x) => [x[2], x[1]]));
  return citas.some(([d, mes]) => { const n = dias(`${a}-${String(MESES[mes]).padStart(2, "0")}-${String(d).padStart(2, "0")}`, hoy); return n < 0 && n > -180; });
}
