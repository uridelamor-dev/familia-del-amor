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

test("un partido enseña siempre sus dos franjas, también donde se cierra pronto (Oficina)", () => {
  const js = readFileSync(new URL("../public/panel/horarios-cuadrante.js", import.meta.url), "utf8");
  const trozo = js.slice(js.indexOf("  // Rango de la línea del tiempo"), js.indexOf("  // El tramo donde cae un trozo de horario"));
  for (const [tramos, espera] of [[[{ inicio_min: 480, fin_min: 960 }], [[480, 780], [900, 1080]]],
    [[{ inicio_min: 480, fin_min: 960 }, { inicio_min: 960, fin_min: 1440 }], [[720, 960], [1200, 1440]]]]) {
    const { partido, lo, hi } = new Function("tramosTurno", `const P = { tipo: "partido" };${trozo}; const [lo, hi] = rangoLinea(); return { partido: partidoDeCasa(), lo, hi };`)(() => tramos);
    assert.deepEqual(partido, espera);
    assert.deepEqual([lo, hi], [480, 1440], "la línea va de 8 a 00");
    assert.ok(partido.flat().every((m) => m >= lo && m <= hi), "hay una franja fuera de la línea");
  }
  const linea = js.slice(js.indexOf("  function linea() {"), js.indexOf("  // (#view.enter"));
  assert.match(linea, /= rangoLinea\(\)/);
});

test("en el móvil se ve un día cada vez, y poner a alguien usa la misma cola que el cuadrante", () => {
  assert.match(js, /class="hc-movil">\$\{semanaMovil\(\)\}\$\{diaMovil\(ed\)\}\$\{pieMovil\(ed\)\}/);
  assert.doesNotMatch(js, /horListaDias/);
  const f = js.slice(js.indexOf("function elegirPersona("), js.indexOf("function rejilla()"));
  assert.match(f, /tocarCelda\(dia, tramoId, areaId\)/); assert.doesNotMatch(f, /apiSend|\/api\//);
});
