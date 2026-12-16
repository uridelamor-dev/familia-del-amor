// El cuadrante táctil es una capa sobre la pantalla de Horarios: no inventa endpoints ni
// publica nada por su cuenta. Este test lo lee como texto y blinda esas promesas.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const js = readFileSync(new URL("../public/panel/horarios-cuadrante.js", import.meta.url), "utf8");
const html = readFileSync(new URL("../public/panel/index.html", import.meta.url), "utf8");

test("el panel carga el cuadrante y su hoja de estilos", () => {
  assert.match(html, /\/panel\/horarios-cuadrante\.js/);
  assert.match(html, /\/panel\/horarios-cuadrante\.css/);
  assert.doesNotMatch(html, /horarios-pincel/);
});

test("solo usa los endpoints de horarios que ya existían", () => {
  const usados = new Set([...js.matchAll(/["'`](\/api\/[a-z0-9/_-]+)/gi)].map((m) => m[1]));
  const permitidos = new Set([
    "/api/horarios/asignacion", "/api/horarios/asignacion/", "/api/horarios/semana",
    "/api/horarios/generar", "/api/horarios/generar/aceptar",
    "/api/horarios/capacidades", "/api/horarios/plantilla", "/api/horarios/facturacion",
  ]);
  for (const u of usados) assert.ok(permitidos.has(u), `endpoint inesperado: ${u}`);
});

test("publicar y cambiar horario siguen siendo los botones de siempre", () => {
  assert.match(js, /data-act="hor-publicar"/);
  assert.match(js, /data-act="hor-nueva-version"/);
  assert.doesNotMatch(js, /\/api\/horarios\/semana\/[^"'`]*publicar/);
});

test("la propuesta del generador no reemplaza lo ya puesto", () => {
  assert.match(js, /rellenar: true/);
  assert.match(js, /reemplazar: false/);
  assert.doesNotMatch(js, /reemplazar: true/);
});

test("la vista clásica sigue disponible", () => {
  assert.match(js, /data-hc="clasica"/);
  assert.match(js, /data-hc="tactil"/);
});

test("los cambios se ven al momento y se guardan en cola, en orden", () => {
  assert.match(js, /function enCola\(/);
  assert.match(js, /function ponerLocal\(/);
  assert.match(js, /function quitarLocal\(/);
  // la semana se fija al tocar: un cambio no puede acabar en otra semana
  assert.match(js, /const dest = destino\(\);/);
});
