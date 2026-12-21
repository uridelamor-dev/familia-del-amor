import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { horasRetribuidas, minutosRetribuidos } from "../src/modules/fichajes/jornadas.js";

const H = (h, m = 0) => h * 60 + m;
const plan = { inicio: H(8), fin: H(16) };

test("entra antes → cuadrante; entra tarde → fichado", () => {
  assert.equal(horasRetribuidas(plan, { inicio: H(7, 57), fin: H(16) }).inicio, H(8));
  assert.equal(horasRetribuidas(plan, { inicio: H(8, 55), fin: H(16) }).inicio, H(8, 55));
});

test("sale antes → fichado; sale tarde → cuadrante", () => {
  assert.equal(horasRetribuidas(plan, { inicio: H(8), fin: H(15, 40) }).fin, H(15, 40));
  assert.equal(horasRetribuidas(plan, { inicio: H(8), fin: H(16, 6) }).fin, H(16));
});

test("turno hasta el cierre: cuenta la salida fichada", () => {
  assert.equal(horasRetribuidas({ inicio: H(16), fin: null, abierto: true }, { inicio: H(16), fin: H(24, 30) }).fin, H(24, 30));
});

test("sin salida no hay cifra; fichado sin turno cuenta entero; se resta la pausa", () => {
  assert.equal(horasRetribuidas(plan, { inicio: H(8), fin: null }), null);
  assert.equal(minutosRetribuidos({ parejas: [{ plan, fichado: { inicio: H(7, 57), fin: H(16, 3) } }], minPausa: 20 }), 460);
  assert.equal(minutosRetribuidos({ fichadoSinPlan: [{ inicio: H(10), fin: H(12) }] }), 120);
});

test("validar una, validar todas y la propuesta salen de lo retribuido", () => {
  const s = fs.readFileSync(new URL("../server.js", import.meta.url), "utf8");
  assert.match(s, /const propuesto = j\.minRetribuido \?\? j\.minEfectivo;/);
  assert.match(s, /minutos: f\.minRetribuido \?\? f\.minEfectivo,/);
  const r = fs.readFileSync(new URL("../src/modules/fichajes/revision.js", import.meta.url), "utf8");
  assert.match(r, /jornada\?\.minRetribuido \?\? jornada\?\.minEfectivo/);
});

import { pausaQueSeResta } from "../src/modules/fichajes/jornadas.js";
test("descanso del convenio: 20 min pagados en jornadas de más de 5 h", () => {
  assert.equal(pausaQueSeResta(480, 20), 0, "8 h con 20 min: no se resta nada");
  assert.equal(pausaQueSeResta(480, 30), 10, "8 h con 30 min: se restan 10");
  assert.equal(pausaQueSeResta(300, 20), 20, "5 h justas: se resta entero");
  assert.equal(pausaQueSeResta(240, 15), 15);
  assert.equal(minutosRetribuidos({ parejas: [{ plan, fichado: { inicio: H(8), fin: H(16) } }], minPausa: pausaQueSeResta(480, 20) }), 480);
});
