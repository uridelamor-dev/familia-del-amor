import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { huellaBusqueda, elegirPorPin } from "../src/modules/fichajes/pin-unico.js";

const server = readFileSync(new URL("../server.js", import.meta.url), "utf8");
const tablet = readFileSync(new URL("../public/fichar.js", import.meta.url), "utf8");
const html = readFileSync(new URL("../public/fichar.html", import.meta.url), "utf8");
const comparar = async (pin, hash) => hash === "bc:" + pin;

test("el PIN encuentra a una persona, a varias o a nadie (y comprueba siempre el bcrypt)", async () => {
  const clave = "k";
  const c = [
    { id: 1, pin_hash: "bc:1234", pin_busqueda: huellaBusqueda("1234", clave) },
    { id: 2, pin_hash: "bc:5678", pin_busqueda: null },                         // sin índice todavía
    { id: 3, pin_hash: "bc:9999", pin_busqueda: huellaBusqueda("1234", clave) }, // índice viejo: el bcrypt no cuadra
  ];
  assert.deepEqual((await elegirPorPin("1234", c, { clave, comparar })).encontrados.map((x) => x.id), [1]);
  const r = await elegirPorPin("5678", c, { clave, comparar });
  assert.deepEqual(r.encontrados.map((x) => [x.id, x.rellenar]), [[2, true]]);
  assert.equal((await elegirPorPin("0000", c, { clave, comparar })).encontrados.length, 0);
  assert.notEqual(huellaBusqueda("1234", "a"), huellaBusqueda("1234", "b"));
});

test("las cuatro formas de poner un PIN rellenan el índice y no admiten uno repetido en el centro", () => {
  assert.equal((server.match(/pin_busqueda = \?/g) || []).length >= 5, true);
  assert.match(server, /if \(await ficPinEnUso\(pin, w\.local, w\.id\)\) return res\.status\(409\)/);
  assert.match(server, /if \(await ficPinEnUso\(nuevo, yo\.local, yo\.id\)\) return res\.status\(409\)/);
  assert.match(server, /for \(let i = 0; i < 20 && await ficPinEnUso\(pin, local, w\.id\); i\+\+\) pin = generarPinProvisional\(\);/);
  // Preguntar por un PIN en la app del trabajador tiene cupo: no puede servir de adivino.
  assert.match(server, /if \(!miPinCupo\(yo\.id\)\)/);
});

test("identificar tiene freno por tablet y «No soy yo» anula con corrección, sin borrar", () => {
  const i = server.indexOf('app.post("/api/fichar/:token/identificar"');
  const ident = server.slice(i, i + 2500);
  assert.match(ident, /estadoBloqueo\(freno, ahora\)/);
  assert.match(ident, /pinTrasFallo\(freno, ahora\)/);
  const j = server.indexOf('app.post("/api/fichar/:token/deshacer"');
  const des = server.slice(j, j + 3000);
  assert.match(des, /INSERT INTO fic_correcciones/);
  assert.match(des, /UPDATE fic_eventos SET anulado_por = \$1 WHERE id = \$2 AND anulado_por IS NULL/);
  assert.match(des, /Number\(ev\.dispositivo_id\) !== Number\(disp\.id\)/);
  assert.match(des, /5 \* 60000/);
  assert.doesNotMatch(des, /DELETE FROM fic_eventos/);
});

test("la tablet abre con Llegada y Salida, sin lista de nombres, y el PIN dice quién es", () => {
  assert.match(html, /id="ficLlegada"/);
  assert.match(html, /id="ficSalida"/);
  assert.doesNotMatch(html, /id="ficEquipo"/);
  assert.match(tablet, /api\("\/identificar"/);
  assert.match(tablet, /etiqueta: "Me voy al descanso"/);
  assert.match(tablet, /etiqueta: "He acabado mi turno"/);
  assert.match(tablet, /api\("\/deshacer"/);
});

test("la tablet tiene vista clara: sigue al sistema y recuerda la elección de cada tablet", () => {
  const css = readFileSync(new URL("../public/fichar.css", import.meta.url), "utf8");
  assert.match(html, /id="ficTema"/);
  assert.match(tablet, /prefers-color-scheme: light/);
  assert.match(tablet, /localStorage\.setItem\(TEMA_KEY, nuevo\)/);
  assert.match(css, /\.fic-claro \.fic-boton--llegada/);
  assert.match(css, /\.fic-claro \.fic-tecla /);
});
