import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resumenPorPersona } from "../src/modules/fichajes/otra-persona.js";
import { clasificarJornada, candidatasDeLote } from "../src/modules/fichajes/revision.js";
import { construirJornada } from "../src/modules/fichajes/jornadas.js";
const lee = (r) => readFileSync(new URL("../" + r, import.meta.url), "utf8");
const server = lee("server.js"), tablet = lee("public/fichar.js"), camara = lee("public/fichar-foto.js");

test("se cuentan días, no fotos, y también quién fichó por otros", () => {
  const m = (worker_id, nombre, dia, ficho_id = null, ficho = null) => ({ worker_id, nombre, dia, ficho_id, ficho });
  const r = resumenPorPersona([m(1, "Ana", "2026-12-01", 2, "Berta"), m(1, "Ana", "2026-12-01", 2, "Berta"), m(1, "Ana", "2026-12-05")]);
  assert.deepEqual(r.map((x) => [x.nombre, x.dias, x.porOtros]), [["Ana", 2, 0], ["Berta", 0, 1]]);
});
test("un día marcado pide decisión y no entra en el lote", () => {
  const ev = (id, tipo, min) => ({ id, tipo, minuto_local: min, epoch_ms: min * 60000 });
  const eventos = [ev(1, "entrada", 600), ev(2, "salida", 1080)], asignaciones = [{ inicio_min: 600, fin_min: 1080, tipo: "turno" }];
  const jornada = construirJornada({ eventos, asignaciones, diaCerrado: true });
  const c = (j) => clasificarJornada({ jornada: j, eventos, diaCerrado: true });
  assert.equal(candidatasDeLote([c(jornada)]).length, 1);
  assert.equal(candidatasDeLote([c({ ...jornada, incidencias: [...jornada.incidencias, { tipo: "otra_persona", nivel: "revisar" }] })]).length, 0);
  assert.match(server, /tipo: OTRA_PERSONA, nivel: "revisar"/);
});
test("solo Dirección y RR. HH. marcan, quitan y ven el recuento", () => {
  const rutas = [...server.matchAll(/app\.\w+\("\/api\/fichajes\/otra-persona[^"]*", requireAuth\((\w+)\)/g)].map((m) => m[1]);
  assert.deepEqual(rutas, ["VEN_FOTOS", "VEN_FOTOS", "VEN_FOTOS", "VEN_FOTOS"]);
  assert.match(server, /marcas: veFotos && f\.marcas\.length/);
});
test("la foto se hace con la última cifra del PIN, antes de preguntar al servidor", () => {
  const f = tablet.slice(tablet.indexOf("function enviarPin()"), tablet.indexOf("function trasIdentificar("));
  assert.ok(f.indexOf("FicFoto.capturar()") > 0 && f.indexOf("FicFoto.capturar()") < f.indexOf('api("/identificar"'));
});
test("el «ya está» no sale hasta tener la foto, pero sin cámara no se espera", () => {
  assert.match(tablet, /FicFoto\.usar\(trabajo\.id\)\.then\(function \(\) \{ mandar\(tipo, trabajo\); \}\)/);
  assert.match(camara, /if \(f \|\| falla \|\| vez !== abriendo \|\| Date\.now\(\) > hasta\)/);
});
