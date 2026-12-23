import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { elegirAparato, listasValidas } from "../src/modules/musica/spotify.js";
const lee = (f) => readFileSync(new URL("../" + f, import.meta.url), "utf8");
const server = lee("server.js"), html = lee("public/fichar.html"), sw = lee("public/fichar-sw.js"), tablet = lee("public/fichar-musica.js");

test("los ajustes de música son solo de Dirección", () => {
  const rutas = server.match(/app\.\w+\("\/api\/fichajes\/dispositivos\/:id\/musica.*$/gm);
  assert.equal(rutas.length, 4);
  for (const r of rutas) assert.match(r, /requireAuth\(FICHAJES_SOLO_DIRECCION\)/);
});
test("la música va aparte de fichar: fichar.js no la conoce y se carga la última", () => {
  assert.doesNotMatch(lee("public/fichar.js"), /musica/i);
  assert.ok(html.indexOf('src="fichar-musica.js"') > html.indexOf('src="fichar.js"'));
  assert.match(html, /class="fic-musica hidden"/);
  assert.match(sw, /"\/fichar-musica\.js"/);
});
test("los títulos se pintan como texto, nunca como HTML", () => assert.doesNotMatch(tablet, /innerHTML/));
test("aparato: al poner algo manda el elegido; pausar va al que suena; con varios y sin elegir no se adivina", () => {
  const a = [{ id: "1", name: "iPad" }, { id: "2", name: "Móvil", is_active: true }, { id: "3", name: "Tele", is_restricted: true }];
  assert.equal(elegirAparato(a, "iPad", { poner: true }).id, "1");
  assert.equal(elegirAparato(a, "iPad").id, "2");
  assert.equal(elegirAparato([{ id: "1", name: "a" }, { id: "2", name: "b" }], null), null);
  assert.equal(elegirAparato([a[2]], "Tele"), null);
});
test("listas: máximo cinco, con nombre y con id de verdad", () => {
  assert.equal(listasValidas(Array(9).fill({ nombre: "x", id: "lista0000000001" })).length, 5);
  assert.deepEqual(listasValidas([{ nombre: "", id: "lista0000000001" }, { nombre: "a", id: "../me" }, null]), []);
});
test("qué suena en cada local, en el inicio del panel: solo Dirección, y solo mira", () => {
  assert.match(server, /app\.get\("\/api\/dashboard\/musica", requireAuth\(FICHAJES_SOLO_DIRECCION\)/);
  const inicio = lee("public/panel/musica.js").split("Inicio →")[1];
  assert.doesNotMatch(inicio, /apiSend|POST/);
  assert.match(inicio, /esc\(f\.titulo/);
});
