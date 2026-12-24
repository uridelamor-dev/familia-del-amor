import { describe, test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { esRespuestaAutomatica, esCortesia, respuestaFelicitacion, crearFrenoRobots, contextoReserva, confirmaFechaPasada, SEGUIDOS } from "../src/modules/messaging/robots.js";

const lee = (f) => readFileSync(new URL("../" + f, import.meta.url), "utf8");
const FLORISTERIA = "Hola i gràcies pel teu missatge! 🌻 En aquest moment no et puc respondre, ho faré dins del horari laboral.\nTe'l deixo aquí perqué em trobis més fàcilment:\nDilluns a divendres de 9h a 13h i 15h a 18h. També em pots enviar un correu a info@exemple.com.\nGràcies 😊";

describe("Sara y las respuestas automáticas", () => {
  test("reconoce contestadores en castellano, catalán e inglés", () => {
    for (const t of [FLORISTERIA, "Gracias por tu mensaje. Ahora no podemos atenderte, te responderemos lo antes posible.", "¡Hola! Gracias por contactar con Talleres Pérez. ¿En qué podemos ayudarte?",
      "Este es un mensaje automático: estamos de vacaciones hasta el 7 de enero", "Thank you for your message. We are currently out of office and will get back to you", "Gracias por comunicarte con Bar Paco, ¿cómo podemos ayudarte?",
      "Gracias por escribirnos. Nuestro horario de atención es de lunes a viernes de 9 a 18h."]) assert.ok(esRespuestaAutomatica(t), t);
  });
  test("a un cliente de verdad se le contesta siempre", () => {
    for (const t of ["Hola, quería reservar mesa para 4 mañana", "Gracias por el mensaje! ¿Tenéis mesa para el 31?", "No puedo ir mañana, ¿me cancelas la reserva?", "¿Cuál es vuestro horario?", "Gracias por contestar, entonces a las 21:00",
      "¿Estáis cerrados el 25?", "Hola, bien pero pasamos un poco de frío", "Vale", "Gràcies pel missatge, puc canviar la reserva?", "Quina és l'hora de tancar?", "Me podéis contestar lo antes posible?"]) assert.ok(!esRespuestaAutomatica(t), t);
  });
  test("a una felicitación se contesta con otra, en su idioma y sin IA", () => {
    assert.match(respuestaFelicitacion("¡Felices fiestas para vosotros también!"), /Felices fiestas/);
    assert.match(respuestaFelicitacion("Moltes gràcies, bones festes a tots!", "ca"), /Bones festes/);
    assert.match(respuestaFelicitacion("Merry Christmas to you too!", "en"), /Happy holidays/);
    for (const t of ["Felices fiestas! Abrís el 25?", "Gracias", "Felices fiestas, quiero reservar para 6", "Feliz año, somos 5 al final"]) assert.equal(respuestaFelicitacion(t), null, t);
  });
  test("«ok», «sí» o «perfecto» no son cortesía: pueden confirmar una reserva", () => {
    for (const t of ["ok", "sí", "perfecto", "vale gracias", "👍", "a las 21", "Mercè"]) assert.ok(!esCortesia(t), t);
    for (const t of ["Gracias", "Gràcies! Igualment 🎄", "😊", "Un abrazo y felices fiestas"]) assert.ok(esCortesia(t), t);
  });
  test("las gracias se contestan una vez, hasta que diga otra cosa", () => {
    let t = 0; const f = crearFrenoRobots({ ahora: () => t });
    assert.equal(f.entra("a", "Gracias!"), null); f.enviada("a", "Gracias!");
    t += 60000; assert.equal(f.entra("a", "¡Gracias! 😊").motivo, "cortesia");
    t += 60000; assert.equal(f.entra("a", "Quiero reservar"), null); f.enviada("a", "Quiero reservar");
    t += 60000; assert.equal(f.entra("a", "Gracias"), null);
  });
  test("dos robots hablando se cortan; una persona que tarda lo normal, nunca", () => {
    let t = 1e6; const f = crearFrenoRobots({ ahora: () => t }); let r, n = 0;
    do { f.enviada("bot", "x"); t += 3000; r = f.entra("bot", "¿Te apunto algo?"); n++; } while (!r && n < 50);
    assert.equal(n, SEGUIDOS); assert.deepEqual(r, { motivo: "robot", nuevo: true });
    assert.deepEqual(f.entra("bot", "¿Te apunto algo?"), { motivo: "robot", nuevo: false });
    t += 3600001; assert.equal(f.entra("bot", "Hola"), null);
    for (let i = 0; i < 40; i++) { f.enviada("ana", "x"); t += i % 4 ? 3000 : 15000; assert.equal(f.entra("ana", "14:30"), null); }
  });
});

describe("la reserva que se le cuenta a Sara", () => {
  const r = (dia, hora = "20:00") => ({ local: "Tribeca - Palafolls", dia, hora, personas: 8, nombre_reserva: "Eva" });
  test("la de ayer se dice que ya pasó, y no se confirma", () => {
    const c = contextoReserva([r("2026-12-23")], { hoy: "2026-12-24" });
    assert.match(c, /YA HA PASADO/); assert.match(c, /AYER/); assert.match(c, /No la confirmes/);
  });
  test("manda la próxima, con su día dicho", () => {
    assert.match(contextoReserva([r("2026-12-31"), r("2026-12-23"), r("2026-12-25")], { hoy: "2026-12-24" }), /2026-12-25 \(MAÑANA\)/);
    assert.match(contextoReserva([r("2026-12-24")], { hoy: "2026-12-24" }), /\(HOY\)/);
    assert.match(contextoReserva([r("2026-12-29")], { hoy: "2026-12-24" }), /dentro de 5 días/);
    assert.equal(contextoReserva([], { hoy: "2026-12-24" }), "");
  });
  test("si aun así la IA confirma un día pasado, no sale", () => {
    const hoy = "2026-12-24";
    assert.ok(confirmaFechaPasada("Perfecte. La teva reserva de demà a Tribeca està confirmada: **23 de desembre a les 20:00, 8 persones**.", hoy));
    assert.ok(confirmaFechaPasada("Your booking is confirmed for December 23 at 20:00", hoy));
    for (const t of ["Tu reserva está confirmada: 24 de diciembre a las 21:00", "Reserva confirmada para el 3 de enero", "Tu reserva está confirmada: 29 de desembre", "Lo del 23 de diciembre ya pasó"]) assert.ok(!confirmaFechaPasada(t, hoy), t);
  });
});

test("el contestador se mira antes que el seguimiento de «¿cómo te fue?» y queda guardado", () => {
  const w = lee("whatsapp.js"), i = w.indexOf("async function procesarBatch");
  const a = w.indexOf("esRespuestaAutomatica(textoCombinado)", i), b = w.indexOf("followupAwaitingReply.has(jid)", i);
  assert.ok(a > i && a < b); assert.match(w.slice(i), /respuesta: null, estadoSara: estado/);
  assert.match(lee("server.js"), /setReservaLoader[\s\S]{0,700}dia >= \? AND \$\{MATCH_TEL9/);
});
