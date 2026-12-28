// Prueba REAL del revisor de Sara con preguntas de carta. Llama al modelo; NO usa WhatsApp ni la base.
//   node tools/sara-probar-revision.mjs [veces]
import Anthropic from "@anthropic-ai/sdk";
import { readFileSync } from "node:fs";
import { REVISION_TOOL, revisarRespuesta } from "../src/modules/messaging/sara-revision.js";

const ai = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY }), veces = Number(process.argv[2]) || 2;
const carta = (f) => readFileSync(new URL(`../src/modules/messaging/cartas/${f}`, import.meta.url), "utf8").trim();
const fuentes = `CONTENIDO REVISADO DE LAS CARTAS:\nLOCALES AUTORIZADOS PARA ESTE CONTENIDO: La Tapeta - Girona; La Tapeta - Lloret\n${carta("tapeta-lloret-girona.txt")}\n\nLOCALES AUTORIZADOS PARA ESTE CONTENIDO: Cooperativa - Blanes; La Tapeta - Blanes\n${carta("cooperativa-blanes.txt")}`;
const reserva = "Reserva confirmada. La Tapeta - Girona · sábado, 13 de febrero, 13:30 · 6 personas";
const casos = [
  ["Perdón. Será el combo compartim ..... A que precio sale para 6 persona con o sin bebiba", "es"],
  ["Precio del menú combo compartim para 6", "es"], ["Si bebiba incluida", "es"], ["Que vale el menú", "es"],
  ["Ya llamaré", "es"], ["No se que vols dir", "ca"], ["Tienes una carta de los combos?", "es"], ["Gracies igualment🥰❤️🎄", "ca"],
];
for (const [mensaje, idioma] of casos) for (let i = 0; i < veces; i++) {
  const historial = [{ role: "assistant", content: reserva }, { role: "user", content: mensaje }];
  const b = await ai.messages.create({ model: "claude-haiku-4-5-20251001", max_tokens: 1024, system: "Eres Sara, atención al cliente de Familia del Amor por WhatsApp. Responde breve.\n" + fuentes, messages: [{ role: "user", content: "Hola" }, ...historial] });
  const borrador = b.content.filter((x) => x.type === "text").map((x) => x.text).join("\n");
  const fallos = []; let ultima;
  let r; try {
    r = await revisarRespuesta({ crear: async (a) => (ultima = await ai.messages.create(a)), borrador, mensaje, historial, fuentes, idioma, idiomaObligatorio: idioma, referencia: reserva, diagnostico: (d) => fallos.push(d) });
  } catch (e) { r = { error: e.message }; }
  const v = ultima?.content?.find((x) => x.name === REVISION_TOOL.name)?.input || {};
  console.log(`\n■ ${mensaje}\n  ${r.error || r.decision + ": " + r.respuesta}\n  fallos: ${fallos.map((f) => f.motivo + (f.detalle ? "=" + f.detalle : "")).join(", ") || "ninguno"}`);
  if (fallos.length) console.log("  evidencias que no están tal cual:", JSON.stringify((v.evidencias || []).filter((e) => !fuentes.includes(e))).slice(0, 500), "| texto:", (v.respuesta || "").length);
}
