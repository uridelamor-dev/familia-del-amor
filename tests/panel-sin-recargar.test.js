import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

// Guardar no vacía la pantalla: lo hace un módulo común, cargado antes que todo lo demás.
const lee = (p) => readFileSync(new URL("../" + p, import.meta.url), "utf8");
const codigo = lee("public/panel/sin-recargar.js");

function montar(responder) {
  const window = { fetch: responder };
  const document = { addEventListener() {}, getElementById: () => null, querySelector: () => null, querySelectorAll: () => [], body: {} };
  class MutationObserver { observe() {} disconnect() {} }
  new Function("window", "document", "MutationObserver", "location", codigo)(window, document, MutationObserver, { hash: "" });
  return window.fetch;
}
const resp = (v) => ({ ok: true, v, headers: { get: () => "application/json" } });

test("va antes que el resto de scripts del panel", () => {
  const html = lee("public/panel/index.html");
  const guiones = [...html.matchAll(/<script src="([^"]+)"/g)].map((m) => m[1]);
  assert.match(guiones[0], /^\/panel\/sin-recargar\.js/);
});

test("una lectura que se cruza con un guardado se repite: no se pinta lo de antes", async () => {
  let dato = "viejo", soltar, lecturas = 0;
  const f = montar(async (url, opt) => {
    if (opt?.method === "POST") { dato = "nuevo"; return resp(); }
    lecturas++; const visto = dato;
    if (lecturas === 1) await new Promise((r) => { soltar = r; });
    return resp(visto);
  });
  const lectura = f("/api/x"); await f("/api/y", { method: "POST" }); soltar();
  assert.equal((await lectura).v, "nuevo");
  assert.equal(lecturas, 2);
});

test("un guardado nunca se repite, y lo que no es de la API no se toca", async () => {
  let n = 0;
  const f = montar(async () => { n++; return resp(); });
  await f("/api/x", { method: "POST" }); assert.equal(n, 1);
  await f("https://otro.sitio/api/x", { method: "POST" }); assert.equal(n, 2);
});
