import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
const lee = (f) => readFileSync(new URL("../" + f, import.meta.url), "utf8");
const js = lee("public/fichar.js"), css = lee("public/fichar.css");

test("fichados ahora: nombre de pila, y con inicial solo si se repite", () => {
  const f = new Function(js.slice(js.indexOf("function nombresCortos"), js.indexOf("function pintarDentro")) + "return nombresCortos;")();
  assert.deepEqual(f([{ nombre: "Marta Ruiz" }, { nombre: "Kevin Soto" }, { nombre: "marta Vidal" }, { nombre: "" }]), ["Marta R.", "Kevin", "marta V.", ""]);
});
test("solo sale quien está dentro o en descanso, como texto, y sin línea no se enseña lo de antes", () => {
  const c = js.slice(js.indexOf("function pintarDentro"), js.indexOf("Cómo viene el día"));
  assert.match(c, /=== "dentro" \|\| p\.estado === "pausa"/);
  assert.doesNotMatch(c, /innerHTML/);
  assert.match(js, /pintarDentro\(\[\]\)/);
});
test("siempre en una línea", () => assert.match(css, /\.fic-dentro \{ flex-wrap: nowrap; justify-content: safe center/));
