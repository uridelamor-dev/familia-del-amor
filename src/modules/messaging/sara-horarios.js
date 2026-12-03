const normal = texto => String(texto || '').normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
const nombraTribeca = texto => /\btribeca\b/.test(texto);
const apertura = /\b(?:horarios?|horari|apertura|obertura|abren?|abris|abierto[as]?|abriran?|obriu|obren?|obert[as]?|cerrad[oa]s?|cierran?|cerrais|tancat[as]?|tanqueu|tanquen?|open(?:ing)?|closed?|hours|reopen)\b/;
const cierre = /\b(?:cerrad[oa]s?|cierran?|tancat[as]?|tanquen?|closed?|reapertur\w*|reobr\w*|reopen\w*|volver\w* a abrir|no (?:abre|abren|abrira|obre|obren|obrira)|(?:not|won.t) open)\b/;
const obras = /\b(?:reformas?|obras?|obres|renovaci[oó]n|renovations?|refurbishment|construction)\b/;
const plazo = /\b(?:hasta|fins|until|through|till|reabre|reobrira|reopens?)\b/;
const dias = /\b(?:lunes|miercoles|jueves|viernes|sabado|domingo|dilluns|dimecres|dijous|divendres|dissabte|diumenge|monday|wednesday|thursday|friday|saturday|sunday)\b/;
const martes = /\b(?:martes|dimarts|tuesdays?)\b/;
const otroAsunto = /\b(?:reservar|reserva|booking|book|mesa|taula|promo\w*|descuento|cupon|carta|menu|alergia)\b/;

const semanal = {
  es: 'Tribeca cierra los martes. El resto de días abre con su horario habitual.',
  ca: 'Tribeca tanca els dimarts. La resta de dies obre amb el seu horari habitual.',
  en: 'Tribeca is closed on Tuesdays. It opens on the other days as usual.',
};
const telefono = {
  es: 'Para confirmar la hora de apertura, llama al 931 091 988.',
  ca: 'Per confirmar l’hora d’obertura, truca al 931 091 988.',
  en: 'To check opening times, call 931 091 988.',
};

export function respuestaHorarioTribeca(mensaje, idioma) {
  const texto = normal(mensaje);
  if (!nombraTribeca(texto) || !apertura.test(texto) || otroAsunto.test(texto)) return null;
  const idiomaConsulta = /\b(?:dimarts|diumenge|obriu|obert|horari)\b/.test(texto) ? 'ca'
    : /\b(?:tuesday|sunday|opening|hours|open|closed)\b/.test(texto) ? 'en'
    : /\b(?:martes|domingo|abris|abierto|horario)\b/.test(texto) ? 'es' : idioma;
  const respuesta = semanal[idiomaConsulta] || semanal.es;
  return /\b(?:ahora|ara|right now|hora|horas|time|horarios?|horari|hours)\b/.test(texto)
    ? respuesta + ' ' + (telefono[idiomaConsulta] || telefono.es) : respuesta;
}

// Antes del envío, separa un cierre del local de una indisponibilidad de reservas.
// La explicación de un bloqueo de mesas no acredita ni obras ni un cierre del establecimiento.
export function corregirCierreTribeca({ mensaje, referencia = '', respuesta, idioma }) {
  const salida = normal(respuesta);
  if (!nombraTribeca(salida) && !nombraTribeca(normal(mensaje)) && !nombraTribeca(normal(referencia))) return null;
  if (obras.test(salida) && (cierre.test(salida) || plazo.test(salida))) return semanal[idioma] || semanal.es;
  if (!cierre.test(salida)) return null;
  const frases = salida.split(/[.!?;\n]/).filter(frase => cierre.test(frase));
  const afirmaCierre = frases.some(frase => !/(?:cerrad[oa]s?|tancad[ea]s?|closed?) (?:las reservas|les reserves|for bookings)|(?:reservas|reserves|bookings) (?:estan |are |stand )?(?:cerrad[oa]s?|tancad[ea]s?|closed?)/.test(frase)
    && !/\b(?:no (?:esta|estamos|estem|es) cerrad[oa]s?|no (?:esta|estem|es) tancat[as]?|(?:is not|isn't|are not|aren't) closed)\b/.test(frase)
    && (plazo.test(frase) || dias.test(frase) || !martes.test(frase)));
  return afirmaCierre ? semanal[idioma] || semanal.es : null;
}
