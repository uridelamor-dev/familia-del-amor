import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { MENUS, comprobarMenu, lineaMenu, avisoMenuGrupo, menusDe, diceMenuSinGuardar, propuestaMenus as proponer, MENUS_AUTORIZADOS, frenoMenu } from "../src/modules/reservas/menus.js";
import { cambiosDe } from "../src/modules/reservas/modificacion.js";
import { resumenDelDia } from "../src/modules/reservas/kiosco.js";
import { contextoReserva } from "../src/modules/messaging/robots.js";
import { registrarSala } from "../src/routes/reservas-sala.js";
// Un cliente eligió el Tapeo para 6 y el local no se enteraba: quedaba en una nota.
const leer = (f) => readFileSync(new URL(`../${f}`, import.meta.url), "utf8");
const G = "La Tapeta - Girona";
test("precios y platos son los de las cartas", () => {
  const cartas = ["tapeta-lloret-girona", "cooperativa-blanes"].map((f) => leer(`src/modules/messaging/cartas/${f}.txt`).toLowerCase().replaceAll("sumaya", "sumaia").replaceAll("postres", "postre"));
  for (const c of cartas) for (const m of MENUS) {
    const l = c.split("\n").find((x) => new RegExp(`^(- |combo )${m.id === "compartim" ? "compartim" : m.nombre.toLowerCase()}`).test(x));
    assert.ok(l, m.id); assert.match(l, new RegExp(`\\b${m.precio} €`));
    for (const p of m.platos.split(/, | y /)) assert.ok(l.includes(p), `${m.id}: ${p}`);
  }
});
test("cada menú, en su local y con sus comensales", () => {
  assert.equal(comprobarMenu("tapeo", { local: G, personas: 6 }).ok, true);
  assert.equal(comprobarMenu("tapeo", { local: G, personas: 3 }).motivo, "menu_personas");
  assert.equal(comprobarMenu("romantico", { local: G, personas: 4 }).motivo, "menu_personas");
  assert.match(comprobarMenu("tapeo", { local: "Can Mateu - Tordera", personas: 6 }).mensaje, /no hay menús de grupo/);
  for (const x of [undefined, null, "", "paella"]) assert.equal(comprobarMenu(x, { local: G, personas: 6 }).ok, false);
  assert.equal(menusDe("La Tapa Ibérica - Tordera").length, 0);
});
test("el aviso al grupo: apuntado, cambiado y quitado; sin menú, la reserva sale igual que siempre", () => {
  const r = { nombre_reserva: "Rocha", hora: "13:30", personas: 6, menu: "tapeo" }, f = "sábado 13 de febrero";
  assert.equal(avisoMenuGrupo(r, "", f), "🍽️ *Menú apuntado en una reserva*\nRocha · sábado 13 de febrero, 13:30 · 6 personas\n🍽️ Menú *Tapeo* (23 €/persona, bebida aparte)\nBravas, sumaia, tortilla de patatas, tiras de pollo, provolone, coca de virutas, queso manchego, pan y postre.");
  assert.match(avisoMenuGrupo(r, "compartim", f), /Menú cambiado/); assert.match(avisoMenuGrupo({ ...r, menu: "" }, "tapeo", f), /quitado[\s\S]*Ya no quieren el Tapeo/);
  assert.equal(lineaMenu(""), ""); assert.equal(lineaMenu(undefined), "");
});
test("Sara: elegirlo es un cambio, repetirlo no, y «quitar» lo quita", () => {
  assert.deepEqual(cambiosDe({ menu: "" }, { nuevo_menu: "tapeo" }).cambios, { menu: "tapeo" });
  assert.equal(cambiosDe({ menu: "tapeo" }, { nuevo_menu: "tapeo" }).hayCambios, false);
  assert.deepEqual(cambiosDe({ menu: "tapeo" }, { nuevo_menu: "quitar" }).cambios, { menu: "" });
  assert.equal(cambiosDe({ menu: "tapeo" }, { nuevo_menu: "sin_cambios" }).hayCambios, false);
  assert.match(contextoReserva([{ local: G, dia: "2027-02-13", hora: "13:30", personas: 6, nombre_reserva: "Rocha", menu: "tapeo" }], { hoy: "2026-12-28" }), /menú Tapeo ya apuntado/);
});
test("en la tablet sale el nombre del menú, y nada más", () => {
  assert.equal(resumenDelDia([{ id: 1, hora: "13:30", personas: 6, nombre: "Rocha", menu: "Tapeo", telefono: "6" }], { ahora: "12:00" }).lista[0].menu, "Tapeo");
  assert.match(leer("public/fichar.js"), /men\.textContent = "Menú " \+ r\.menu/);
});
function sala(menu, antes = "") {
  let h; const avisos = [], filas = { id: 1, local: G, version_sala: 0, menu: antes, personas: 6 };
  const db = { release() {}, query: async (sql, p) => sql.startsWith("SELECT *") ? { rows: [filas] } : sql.startsWith("UPDATE reservas") ? { rows: [{ ...filas, menu: p[9] }] } : { rows: [] } };
  registrarSala({ patch: (_r, _a, fn) => { h = fn; } }, { pool: { connect: async () => db }, requireAuth: () => 0, localesPermitidos: () => null, alCambiarMenu: (r, a) => avisos.push([r.menu, a]) });
  return (async () => { let code = 200; await h({ params: { id: "1" }, user: { username: "u" }, body: { estado_sala: "prevista", mesa: "", notas_sala: "", version_sala: 0, menu } }, { status(c) { code = c; return this; }, json() {} }); return { code, avisos }; })();
}
test("el panel avisa al grupo solo si el menú cambia", async () => {
  assert.deepEqual((await sala("tapeo")).avisos, [["tapeo", ""]]); assert.deepEqual((await sala("tapeo", "tapeo")).avisos, []);
  assert.deepEqual((await sala(undefined, "tapeo")).avisos, [], "un panel antiguo que no manda el menú no lo borra"); assert.equal((await sala("paella")).code, 400);
});
test("ninguna herramienta de Sara mezcla `enum` con varios tipos: el modelo lo rechaza y Sara se queda muda", () => {
  const wa = leer("whatsapp.js"), tools = wa.slice(wa.indexOf("const TOOLS"), wa.indexOf("const conversaciones = new Map()"));
  assert.doesNotMatch(tools, /type:\s*\[[^\]]*\],\s*enum/); assert.doesNotMatch(tools, /enum:\s*\[[^\]]*\bnull\b/);
});
test("Sara no puede decir «apuntado» sin haberlo guardado (frases reales de la prueba)", async () => {
  for (const f of ["Perfecto, apunto el Tapeo para tu reserva de 6 en La Tapeta - Girona el 13 de febrero a las 13:30.", "Perfecte! He anotat que vols el menú **Compartim** per a la teva reserva", "¡Listo! Ya tienes el menú Tapeo confirmado (23 €/persona)"]) {
    assert.equal(diceMenuSinGuardar(f), true, f); assert.equal(diceMenuSinGuardar(f, { guardado: true }), false);
  }
  assert.equal(diceMenuSinGuardar("Perfecto, te lo apunto: el 13 de febrero sin menú de grupo", { tiene: ["tapeo"] }), true);
  for (const f of ["¿Cuál os apunto, el Tapeo o el Compartim?", "El Tapeo es un menú de grupo a 23 €/persona.", "Tu reserva está confirmada. Tenemos el Tapeo y el Compartim."]) assert.equal(diceMenuSinGuardar(f), false, f);
  assert.equal(diceMenuSinGuardar("Sí, tenéis apuntado el Tapeo.", { tiene: ["tapeo"] }), false);
  const { respuestaTrasHerramientas } = await import("../src/modules/messaging/respuesta-herramientas.js");
  const dice = (t) => ({ stop_reason: "end_turn", content: [{ type: "text", text: t }] }), estricto = (t) => diceMenuSinGuardar(t) ? { texto: "[CONTROL]", estricta: true } : null;
  let n = 0;
  await assert.rejects(respuestaTrasHerramientas({ mensajes: [], crear: async () => (n++, dice("Apuntado el Tapeo.")), ejecutar: async () => ({}), comprobarTexto: estricto }), /incompleta/);
  assert.equal(n, 2, "se le avisa una vez; si insiste, no sale");
});

const propuestaMenus = (o) => proponer({ ...o, autorizado: true });
test("sin el visto bueno de Uriel no se manda nada; y los platos del mensaje son los de la carta", () => {
  if (!MENUS_AUTORIZADOS) assert.equal(proponer({ local: G, personas: 6, menu: "ninguno", idioma: "es" }), "");
  const lineas = propuestaMenus({ local: G, personas: 6, menu: "ninguno", idioma: "es" }).split("🍽️").slice(1).map((l) => l.split("\n")[1]);
  for (const [i, id] of ["tapeo", "compartim"].entries()) for (const plato of lineas[i].split(/, | y /)) { assert.match(plato, /^\p{Lu}/u); assert.ok(MENUS.find((m) => m.id === id).platos.toLowerCase().includes(plato.toLowerCase()), plato); }
});
test("se proponen una vez, sin obligar, solo a grupos y donde los hay", () => {
  for (const [idioma, libre] of [["es", /solo una idea[\s\S]*de la carta/], ["ca", /només una idea[\s\S]*de la carta/], ["en", /just an idea[\s\S]*regular menu/], ["fr", /solo una idea/]]) {
    const t = propuestaMenus({ local: G, personas: 4, menu: "ninguno", idioma });
    assert.match(t, libre); assert.match(t, /23/); assert.match(t, /28/); assert.doesNotMatch(t, /rom[aà]ntic/i); assert.equal(diceMenuSinGuardar(t), false);
  }
  for (const no of [{ personas: 3 }, { menu: "tapeo" }, { local: "Can Mateu - Tordera" }, { local: "La Tapa Ibérica - Tordera" }]) assert.equal(propuestaMenus({ local: G, personas: 6, menu: "ninguno", idioma: "es", ...no }), "");
  const wa = leer("whatsapp.js"), i = wa.indexOf("function incluirMenusEnRespuesta("), f = new Function("propuestaMenus", wa.slice(i, wa.indexOf("\n}\n", i) + 2) + ";return incluirMenusEnRespuesta")(propuestaMenus);
  const acc = (content = "Reserva registrada correctamente.", s = {}) => [{ herramienta: "registrar_reserva", solicitud: { local: G, personas: 6, menu: "ninguno", ...s }, resultado: { is_error: false, content } }];
  assert.match(f("Hecho", acc(), [{ content: "mesa para 6" }], "es"), /^Hecho\n\nPor si os apetece/);
  assert.match(f("Hecho", acc("Reserva registrada como PENDIENTE. Un encargado…", { personas: 12 }), [], "es"), /Tapeo/);
  assert.equal(f("Hecho", acc(), [{ content: "¿qué lleva el Tapeo?" }], "es"), "Hecho", "ya se habló de ellos");
  assert.equal(f("Hecho", acc("No se ha podido confirmar el registro de la reserva."), [], "es"), "Hecho"); assert.equal(f("Hola", [], [], "es"), "Hola");
});

test("a dos se les propone el Romántico, con lo que lleva; a tres, nada", () => {
  const o = { local: G, menu: "ninguno", idioma: "es" }, t = proponer({ ...o, personas: 2 });
  assert.match(t, /Romántico\* · 30 € por persona\nCopa de cava/); assert.doesNotMatch(t, /Tapeo|Compartim/); assert.match(t, /solo una idea/);
  for (const plato of t.split("\n")[3].split(/, | y /)) assert.ok(MENUS.find((m) => m.id === "romantico").platos.toLowerCase().includes(plato.toLowerCase()), plato);
  assert.equal(proponer({ ...o, personas: 3 }), ""); assert.equal(proponer({ ...o, personas: 2, local: "Can Mateu - Tordera" }), "");
});

test("preguntar no es elegir, y mezclar menús lo decide el local", () => {
  for (const m of ["Cuánto nos saldría en total el de 28 para los 6?", "Qué lleva el Tapeo?", "La bebida entra en el precio?", "Quina diferència hi ha?", "Es obligatorio coger menú?"]) assert.match(frenoMenu(m), /solo PREGUNTA/, m);
  for (const m of ["Podemos pedir 3 Tapeo y 3 Compartim?", "mitad tapeo y mitad compartim"]) assert.match(frenoMenu(m), /mezclar/, m);
  for (const m of ["Venga, el de 28", "Ponme el Tapeo. Para 6 ya habrá cantidad imagino", "Ens quedem amb el Compartim", "Al final preferimos el Compartimos en vez del Tapeo", "Perfecto, nos lo apuntas?", "el romántico", "Apúntame el Tapeo, cuánto sería?",
    "Quiero reservar para 6 con el menú Tapeo"]) assert.equal(frenoMenu(m), "", m);
  assert.match(leer("whatsapp.js"), /freno && block\.name === "modificar_reserva"\) return/);
});

test("la bebida del Romántico y los niños están en las cartas y en las normas de Sara (Uriel, 28 dic 2026)", () => {
  for (const f of ["tapeta-lloret-girona", "cooperativa-blanes"]) { const c = leer(`src/modules/messaging/cartas/${f}.txt`); assert.match(c, /Romántico incluye la copa de cava; el resto de la bebida se paga aparte/); assert.match(c, /niños pagan el menú entero: cuentan como una persona más/); }
  assert.match(leer("whatsapp.js"), /Los niños pagan el menú entero/); assert.doesNotMatch(leer("whatsapp.js"), /menú para niños, mezclar/);
  assert.match(lineaMenu("romantico"), /copa de cava incluida, el resto de la bebida aparte/);
});

test("las reservas de la web y del panel también llevan la idea de los menús (31 dic 2026: solo salía hablando con Sara)", async () => {
  const wa = leer("whatsapp.js"), a = wa.indexOf("const menusReserva ="), b = wa.indexOf("export async function sendNotificacionGrupo(");
  const salen = [], env = { propuestaMenus: propuestaMenus, clientReady: true, sock: {}, formatPhone: (t) => t, perfilLoader: null, fechaConfirmacion: () => "viernes, 2 de enero", notaClubReserva: async () => "", carnetResolver: null, DIRECCIONES_RESERVA: {}, zonaConfirmacion: () => "",
    enviarDesdeAplicacion: async (_j, m) => salen.push(m.text), addSaraToHistorial: () => {}, onMensajeSaliente: null, console };
  const [una, pend] = new Function(...Object.keys(env), wa.slice(a, b).replaceAll("export ", "") + ";return [sendConfirmacionCliente, sendConfirmacionPendienteCliente]")(...Object.values(env));
  const r = { local: "Cooperativa - Blanes", dia: "2027-01-02", hora: "21:00", personas: 2, nombre_reserva: "Ana", menu: null };
  const di = async (f, x) => { salen.length = 0; await f("600", { ...r, ...x }); assert.equal(salen.length, 1, "un solo mensaje"); return salen[0]; };
  assert.match(await di(una, {}), /^✅ \*Reserva confirmada\*[\s\S]+Ana\n\nPor si os apetece, para dos/);
  assert.match(await di(una, { personas: "6" }), /Tapeo[\s\S]+Compartim/); assert.match(await di(una, { personas: 5, idioma: "ca" }), /Per si us ve de gust/);
  assert.match(await di(pend, { personas: 12 }), /^⏳[\s\S]+\n\nPor si os apetece, para grupos/);
  for (const no of [{ personas: 3 }, { personas: 6, menu: "tapeo" }, { local: "Can Mateu - Tordera", personas: 6 }, { personas: 6, menusOmitir: true }]) assert.doesNotMatch(await di(una, no), /apetece|menú/i);
});
