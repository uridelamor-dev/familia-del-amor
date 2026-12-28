import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { MENUS, comprobarMenu, lineaMenu, avisoMenuGrupo, menusDe } from "../src/modules/reservas/menus.js";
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
