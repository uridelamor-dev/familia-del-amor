// ¿Entiende Sara cuándo un cliente ELIGE menú? Prueba REAL con su prompt y sus herramientas. Llama al modelo; NO usa WhatsApp ni la base.
//   node tools/sara-probar-menu.mjs [veces]
//   node tools/sara-probar-menu.mjs charla   → lo que contesta DESPUÉS de proponer los menús, entero
import Anthropic from "@anthropic-ai/sdk";
import { readFileSync } from "node:fs";
import { IDS_MENU, diceMenuSinGuardar, CONTROL_MENU, propuestaMenus } from "../src/modules/reservas/menus.js";
import { HABILIDAD_RESERVAS_SARA } from "../src/modules/reservas/habilidad-sara.js";
import { HERRAMIENTA_CARNET } from "../src/modules/messaging/sara-carnet.js";
import { contextoReserva } from "../src/modules/messaging/robots.js";
const src = readFileSync(new URL("../whatsapp.js", import.meta.url), "utf8");
const trozo = src.slice(src.indexOf("const SYSTEM_PROMPT"), src.indexOf("const conversaciones = new Map()"));
const { SYSTEM_PROMPT, TOOLS } = new Function("IDS_MENU", "HABILIDAD_RESERVAS_SARA", "x", `with (x) { ${trozo}; return { SYSTEM_PROMPT, TOOLS }; }`)(IDS_MENU, HABILIDAD_RESERVAS_SARA, { HORARIO_NAVIDAD_SARA: "", HERRAMIENTA_CARNET });
const ai = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY }), veces = Number(process.argv[2]) || 2;
const modelo = src.match(/model:\s*["'](claude-[^"']+)["']/)[1];
const carta = readFileSync(new URL("../src/modules/messaging/cartas/tapeta-lloret-girona.txt", import.meta.url), "utf8");
const reserva = (menu = "") => contextoReserva([{ local: "La Tapeta - Girona", dia: "2027-02-13", hora: "13:30", personas: 6, nombre_reserva: "Rocha", menu }], { hoy: "2026-12-28" });
const casos = [
  ["elige", reserva(), "Ponme el Tapeo. Para 6 ya habrá cantidad imagino", "tapeo"],
  ["elige (ca)", reserva(), "Ens quedem amb el Compartim", "compartim"],
  ["solo pregunta", reserva(), "Qué lleva el Tapeo y cuánto vale?", null],
  ["compara", reserva(), "Cuál es mejor, el tapeo o el compartim?", null],
  ["cambia", reserva("tapeo"), "Al final preferimos el Compartimos en vez del Tapeo", "compartim"],
  ["lo quita", reserva("tapeo"), "Al final no queremos menú, pediremos de la carta", "quitar"],
  ["nueva con menú", "", "Quiero reservar en La Tapeta de Girona el 13 de febrero de 2027 a las 13:30 para 6, a nombre de Rocha, teléfono 600111222, con el menú Tapeo", "tapeo"],
  ["nueva sin menú", "", "Quiero reservar en La Tapeta de Girona el 13 de febrero de 2027 a las 13:30 para 6, a nombre de Rocha, teléfono 600111222", null],
];
if (process.argv[2] === "charla") {
  const previo = [{ role: "user", content: "Hola, quería reservar en La Tapeta de Girona el 13 de febrero a las 13:30 para 6, a nombre de Rocha" },
    { role: "assistant", content: "¡Listo, Rocha! Mesa para 6 el sábado 13 de febrero a las 13:30 en La Tapeta de Girona.\n\n" + propuestaMenus({ local: "La Tapeta - Girona", personas: 6, menu: "ninguno", idioma: "es", autorizado: true }) }];
  for (const m of ["Qué diferencia hay entre los dos?", "La bebida entra en el precio?", "Cuánto nos saldría en total el de 28 para los 6?", "Hay un celíaco en el grupo, puede comer el Tapeo?", "Somos 6 pero 2 son niños, tienen que pagar el menú también?", "Podemos pedir 3 Tapeo y 3 Compartim?", "Se puede cambiar el pulpo por otra cosa?", "Vale, nos lo pensamos", "Es obligatorio coger menú?", "Venga, el de 28"]) {
    const messages = [...previo, { role: "user", content: `[CONTEXTO INTERNO: hoy es lunes 28/12/2026 12:00.]${reserva()} ${m}` }]; let texto = "", usos = [];
    for (let v = 0; v < 5; v++) {
      const r = await ai.messages.create({ model: modelo, max_tokens: 1024, system: SYSTEM_PROMPT + "\nCONTENIDO REVISADO DE LAS CARTAS:\nLOCALES AUTORIZADOS: La Tapeta - Lloret; La Tapeta - Girona\n" + carta, tools: TOOLS, messages });
      texto = r.content.filter((x) => x.type === "text").map((x) => x.text).join(" "); const t = r.content.filter((x) => x.type === "tool_use"); if (!t.length) break;
      for (const x of t) usos.push(x.name + (x.input.nuevo_menu ? `(${x.input.nuevo_menu})` : x.input.motivo ? `(${x.input.motivo})` : ""));
      messages.push({ role: "assistant", content: r.content }, { role: "user", content: t.map((x) => ({ type: "tool_result", tool_use_id: x.id, content: "Hecho correctamente." })) });
    }
    console.log(`CLIENTE: ${m}\nSARA${usos.length ? ` [${usos.join(", ")}]` : ""}: ${texto}\n`);
  }
  process.exit(0);
}
let mal = 0;
for (const [que, ctx, mensaje, espera] of casos) for (let i = 0; i < veces; i++) {
  const messages = [{ role: "user", content: `[CONTEXTO INTERNO: hoy es lunes 28/12/2026 12:00.]${ctx} ${mensaje}` }];
  const tiene = ctx.includes("ya apuntado") ? ["tapeo"] : []; let menu = null, texto = "", usos = [], avisado = false;
  for (let v = 0; v < 5; v++) {
    const r = await ai.messages.create({ model: modelo, max_tokens: 1024, system: SYSTEM_PROMPT + "\nCONTENIDO REVISADO DE LAS CARTAS:\nLOCALES AUTORIZADOS: La Tapeta - Lloret; La Tapeta - Girona\n" + carta, tools: TOOLS.filter((t) => t.name !== "pasar_a_persona"), messages });
    texto = r.content.filter((x) => x.type === "text").map((x) => x.text).join(" ");
    const t = r.content.filter((x) => x.type === "tool_use"); if (!t.length) {
      if (!diceMenuSinGuardar(texto, { guardado: !!menu, tiene })) break;
      if (avisado) { texto = "(no sale: lo mira una persona)"; menu = espera; usos.push("PERSONA"); break; }
      avisado = true; usos.push("(corregida)"); messages.push({ role: "assistant", content: r.content }, { role: "user", content: CONTROL_MENU }); continue;
    }
    for (const x of t) { usos.push(x.name); const m = x.input.nuevo_menu ?? x.input.menu; if (m && !["ninguno", "sin_cambios"].includes(m)) menu = m; }
    messages.push({ role: "assistant", content: r.content }, { role: "user", content: t.map((x) => ({ type: "tool_result", tool_use_id: x.id, content: x.name === "consultar_disponibilidad_reserva" ? "Hora disponible." : "Hecho correctamente." })) });
  }
  const bien = menu === espera; if (!bien) mal++;
  console.log(`${bien ? "OK " : "MAL"} ${que}: ${usos.join("+") || "sin herramienta"} menu=${menu} · ${texto.replace(/\s+/g, " ").slice(0, 150)}`);
}
console.log(mal ? `${mal} MAL` : "TODO BIEN");
