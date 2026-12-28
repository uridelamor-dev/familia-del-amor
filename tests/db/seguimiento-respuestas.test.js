// «¿Qué tal la visita?»: la respuesta se reconoce por teléfono aunque venga con el identificador privado.
import { test, describe, before, after, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { conEsquema, disponible, motivoSalto } from "../helpers/pgtmp.js";
import { crearSeguimientoRespuestas, soloSaluda, esPreguntaVisita, unirVisitas } from "../../src/modules/reservas/seguimiento-respuestas.js";

const HAY = await disponible(), LID = "99887766@lid", TEL = "34600111222";
describe("respuestas a la visita", { skip: HAY ? false : motivoSalto() }, () => {
  let db, s;
  const madrid = (h) => new Date(Date.now() - h * 3600000).toLocaleString("sv-SE", { timeZone: "Europe/Madrid" }).replace(" ", "T");
  const utc = (h) => new Date(Date.now() - h * 3600000).toISOString().replace("T", " ").replace("Z", "+00");
  const pregunta = (h = 5) => db.run(`INSERT INTO followup_scheduled (jid,nombre,local,dia,sent,enviado_en) VALUES (?,?,?,?,1,?)`, [TEL + "@s.whatsapp.net", "Ana", "La Tapeta - Girona", madrid(h + 24).slice(0, 10), madrid(h)]);
  const dice = (m, h, jid = LID) => db.run(`INSERT INTO whatsapp_messages (jid,mensaje,tipo,creado_en) VALUES (?,?,'intercambio',?)`, [jid, m, utc(h)]);
  before(async () => {
    db = await conEsquema();
    await db.run(`CREATE TABLE followup_scheduled (id SERIAL PRIMARY KEY, jid TEXT, nombre TEXT, local TEXT, dia TEXT, sent INT, enviado_en TEXT, respuesta TEXT, respondido_en TEXT, veredicto TEXT, resena_pedida INT DEFAULT 0, resultado TEXT)`);
    await db.run(`CREATE TABLE whatsapp_messages (id SERIAL PRIMARY KEY, jid TEXT, mensaje TEXT, tipo TEXT, creado_en TEXT)`);
    await db.run(`CREATE TABLE campana_envios (telefono TEXT, estado TEXT, enviado_en TEXT)`);
    s = crearSeguimientoRespuestas({ dbAll: db.all, dbGet: db.get, dbRun: db.run, esAutomatica: (t) => /horario laboral/.test(t) });
  });
  after(async () => { if (db) await db.fin(); });
  beforeEach(async () => { for (const t of ["followup_scheduled", "whatsapp_messages", "campana_envios"]) await db.run(`DELETE FROM ${t}`); });
  const pend = (x = {}) => s.pendiente({ jid: LID, telefono: TEL, ...x });

  test("la reconoce por teléfono, sin nada en memoria", async () => { await pregunta(); assert.equal((await pend()).nombre, "Ana"); });
  test("sin teléfono, pasado el plazo o de otra persona: contesta Sara normal", async () => {
    await pregunta(); assert.equal(await pend({ telefono: null }), null); assert.equal(await pend({ telefono: "34611111111" }), null);
    await db.run(`DELETE FROM followup_scheduled`); await pregunta(80); assert.equal(await pend(), null);
  });
  test("si después le llegó una campaña, «gracias, igualmente» es para la campaña, salvo que cite la pregunta", async () => {
    await pregunta(); await db.run(`INSERT INTO campana_envios VALUES (?, 'enviado', ?)`, ["600 111 222", utc(2)]);
    assert.equal(await pend(), null); assert.ok(await pend({ citado: "queríamos saber cómo te fue. ¿Todo bien?" }));
    assert.equal(await pend({ citado: "¡Felices fiestas!" }), null);
  });
  test("si ya se ha hablado de más cosas, no se toma por opinión", async () => {
    await pregunta(); for (const h of [4, 3, 2]) await dice("Quiero reservar", h); assert.equal(await pend(), null);
  });
  test("recupera las perdidas sin pisar nada: salta el saludo, el contestador y las preguntas", async () => {
    await pregunta(30); await dice("Hola", 29); await dice("Te contestaré en horario laboral", 28.5); await dice("Todo muy bueno pero tardaron mucho", 28);
    const telefonoDe = async (j) => (j === LID ? TEL : null);
    assert.deepEqual(await s.recuperar({ telefonoDe }), { miradas: 1, recuperadas: 1 });
    const f = await db.get(`SELECT * FROM followup_scheduled`); assert.deepEqual([f.veredicto, f.resultado, f.resena_pedida], ["descontento", "recuperado", 0]);
    assert.deepEqual(await s.recuperar({ telefonoDe }), { miradas: 0, recuperadas: 0 });
    await db.run(`DELETE FROM followup_scheduled`); await db.run(`DELETE FROM whatsapp_messages`);
    await pregunta(30); await dice("¿Abrís el lunes?", 29); assert.equal((await s.recuperar({ telefonoDe })).recuperadas, 0);
  });
});
test("un saludo no es una opinión, y se reconoce la pregunta en los tres idiomas", () => {
  for (const x of ["Hola", "Bon dia Sara", "Hola buenas"]) assert.equal(soloSaluda(x), true, x);
  for (const x of ["Hola, todo genial", "Muy bien"]) assert.equal(soloSaluda(x), false, x);
  for (const x of ["saber cómo te fue", "Com et va anar?", "How was your visit?"]) assert.equal(esPreguntaVisita(x), true, x);
});
test("cada respuesta va a su reserva: mismo teléfono, local y día", () => {
  const r = (telefono, local, dia) => ({ telefono, local, dia }), v = { jid: "34600111222@s.whatsapp.net", local: "A", dia: "2026-12-20", respuesta: "Tardaron", veredicto: "descontento" };
  const l = unirVisitas([r("600 111 222", "A", "2026-12-20"), r("600111222", "B", "2026-12-20"), r("600111222", "A", "2026-12-21"), r("", "A", "2026-12-20")], [v]);
  assert.deepEqual(l.map((x) => x.visita?.veredicto || null), ["descontento", null, null, null]);
});
