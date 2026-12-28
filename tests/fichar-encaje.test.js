import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
// En la tablet se ve siempre todo sin deslizar, sea la que sea (Uriel, 28 dic 2026).
const leer = (f) => readFileSync(new URL(`../public/${f}`, import.meta.url), "utf8");
/** Una pantalla de mentira: el contenido mide `alto` × el tamaño que se le ponga. */
function pantalla(alto, visible, escribiendo = false) {
  const main = { style: { zoom: "" } }, z = () => Number(main.style.zoom || 1);
  const document = { querySelector: (s) => (s === ".fic-main" ? main : null), activeElement: escribiendo ? { tagName: "INPUT" } : null, body: {}, addEventListener() {},
    documentElement: { style: { zoom: "" }, get scrollHeight() { return Math.max(visible, alto * z()); } } };
  new Function("document", "window", "MutationObserver", "requestAnimationFrame", "setTimeout", leer("fichar-encaje.js"))(
    document, { innerHeight: visible, addEventListener() {} }, class { observe() {} }, (f) => { f(); return 1; }, () => 0);
  return main.style.zoom;
}
test("si cabe no se toca; si no, se reduce lo justo", () => {
  assert.equal(pantalla(700, 800), "");
  const z = pantalla(1000, 800); assert.ok(z <= 0.801 && z > 0.78, String(z));
  assert.equal(pantalla(5000, 800), 0.45, "nunca tan pequeño que no se lea");
  assert.equal(pantalla(1000, 400, true), "", "con el teclado de escribir abierto no encoge");
});
test("la tablet lo carga, también sin internet", () => {
  assert.match(leer("fichar.html"), /src="fichar-encaje\.js"/); assert.match(leer("fichar-sw.js"), /"\/fichar-encaje\.js"/);
});
test("la hora va encima de Llegada y Salida: el inicio no se parte en columnas", () => assert.doesNotMatch(leer("fichar.css"), /\.fic-inicio[^{]*\{[^}]*grid-template-columns/));
