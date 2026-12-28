// Sara en bucle con «¿Me concretas qué necesitas?» (27-12-2026: seis veces seguidas a quien pedía un precio).
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { citaRespaldada, revisarRespuesta, crearControlAvisos, yaPidioAclarar, textoSeguro } from "../src/modules/messaging/sara-revision.js";

const carta = (f) => readFileSync(new URL(`../src/modules/messaging/cartas/${f}`, import.meta.url), "utf8");
const G = [carta("tapeta-lloret-girona.txt")];

test("las citas reales que tiraban la respuesta ahora se reconocen", () => {
  for (const c of [
    "MENÚ PARA GRUPOS, mínimo 4 personas: Compartimos 28 €/persona: 4 mini hamburguesas, jamón de bellota, surtido de quesos, croquetas, huevos rotos, pulpo a la gallega, pan y postres. Los menús de grupo Tapeo y Compartimos NO incluyen bebida: la bebida se paga aparte.",
    "MENÚ PARA GRUPOS, mínimo 4 personas: Tapeo 23 €/persona... Compartimos 28 €/persona... Los menús de grupo Tapeo y Compartimos NO incluyen bebida: la bebida se paga aparte.",
    "Compartimos 28 €/persona", "**Vermutillo** 17,50 por pack"]) assert.equal(citaRespaldada(c, G), true, c);
});
test("un precio que no está, o cosido de dos sitios, sigue sin valer", () => {
  for (const c of ["Compartimos 23 €/persona", "Tapeo: 28 €/persona", "MENÚ PARA GRUPOS, mínimo 4 personas: Tapeo 28 €/persona", "Compartimos: 25 €", "bebidas incluidas en el precio", "Vermutillo 17,60 por pack", "…", "28 €"].slice(0, 7))
    assert.equal(citaRespaldada(c, G), false, c);
});
test("en el segundo intento se le dice al revisor qué cita no encuentra", async () => {
  const vistos = [], b = (e) => ({ stop_reason: "tool_use", content: [{ type: "tool_use", name: "revisar_respuesta", input: { decision: "enviar", idioma: "es", respuesta: "Son 28 €.", motivo: "", evidencias: [e] } }] });
  const r = await revisarRespuesta({ fuentes: G[0], borrador: "", mensaje: "", crear: async (a) => { vistos.push(a.system); return b(vistos.length === 1 ? "Compartimos a 99 €" : "Compartimos 28 €/persona"); } });
  assert.equal(r.respuesta, "Son 28 €."); assert.match(vistos[1], /«Compartimos a 99 €»/);
});
test("se pregunta una vez; la segunda, lo mira una persona", () => {
  assert.equal(yaPidioAclarar([{ role: "assistant", content: textoSeguro("aclaracion", "es") }, { role: "user", content: "Menú combo" }]), true);
  assert.equal(yaPidioAclarar([{ role: "assistant", content: textoSeguro("aclaracion", "es") }, { role: "assistant", content: "Son 28 €" }]), false);
  assert.equal(yaPidioAclarar([]), false);
  assert.match(readFileSync("whatsapp.js", "utf8"), /revision_no_valida:'\) && !resultadosAcciones\.length && !yaPidioAclarar\(historial\)/);
});
test("ni «¿me concretas?» ni «lo mira el equipo» salen dos veces seguidas", () => {
  let t = 0; const c = crearControlAvisos({ ahora: () => t }), a = textoSeguro("consulta", "es");
  assert.equal(c.omitir("x", a, "uno"), false); c.enviado("x", a, "uno"); t += 5 * 60000;
  assert.equal(c.omitir("x", a, "otra cosa"), true); assert.equal(c.omitir("y", a), false);
  c.enviado("x", "Son 28 €", "z"); assert.equal(c.omitir("x", a, "w"), false);
});
