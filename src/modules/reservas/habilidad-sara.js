import { ANTELACION_MINUTOS } from './disponibilidad.js';

export const HABILIDAD_RESERVAS_SARA = `
Comprueba siempre local, fecha exacta y hora de Madrid. Si hay una duda entre hoy y mañana o entre comida y cena, pregunta el dato dudoso. Las reservas por WhatsApp requieren un mínimo de ${ANTELACION_MINUTOS} minutos. El servidor calcula el margen desde la hora real en Madrid; exactamente ${ANTELACION_MINUTOS} minutos son válidos. No calcules el margen ni deduzcas que es tarde por tu cuenta.
Si el cliente pregunta si puede reservar una hora concreta, usa consultar_disponibilidad_reserva antes de responder, aunque todavía falten el nombre o los comensales. La consulta solo verifica horario, cierres y antelación; no confirma una mesa ni registra una reserva.
Cuando el cliente haya pedido reservar y tengas todos los datos, usa registrar_reserva. Si quiere mover una reserva existente a otro día u hora, usa modificar_reserva. En ambos casos manda el resultado de la herramienta. Si el servidor dice que falta antelación, ofrece solo una hora devuelta por la consulta o sugiere que llame al local. Si un cambio se rechaza, la reserva original sigue en pie.
`.trim();

export const AVISO_ANTELACION_RESERVA = `Para reservar por este canal hacen falta al menos ${ANTELACION_MINUTOS} minutos de antelación.`;

export function respuestaSinAntelacion(idioma, { modificacion = false, alternativa } = {}) {
  const frase = {
    ca: [`Per reservar per aquí necessitem un mínim de ${ANTELACION_MINUTOS} minuts d’antelació.`, 'La teva reserva queda tal com estava.', h => `Et va bé a les ${h}?`, 'Si ho necessites per ara, pots trucar al local.'],
    es: [AVISO_ANTELACION_RESERVA, 'Tu reserva sigue como estaba.', h => `¿Te va bien a las ${h}?`, 'Si lo necesitas para ahora, puedes llamar al local.'],
    en: [`We need at least ${ANTELACION_MINUTOS} minutes’ notice to book here.`, 'Your original booking is unchanged.', h => `Would ${h} work for you?`, 'For a last-minute table, you can call the restaurant.'],
  }[idioma] || null;
  if (!frase) return respuestaSinAntelacion('es', {modificacion,alternativa});
  return [frase[0], modificacion && frase[1], alternativa ? frase[2](alternativa) : frase[3]].filter(Boolean).join(' ');
}

export function rechazoDeAntelacion(texto) {
  const normal=String(texto||'').normalize('NFD').replace(/\p{M}/gu,'');
  return /demasiado tarde|massa tard|too late|(?:(?:falta|menos de|menys de|less than|not enough)[^.!?\n]{0,80}(?:30\s*min|media hora|mitja hora|half an hour)|(?:no (?:pued|pod|admit|acept)|can(?:not|'t) book)[^.!?\n]{0,100}(?:30\s*min|media hora|mitja hora|half an hour))/i.test(normal);
}
