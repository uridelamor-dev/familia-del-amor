// Cambio de turno entre compañeros (28 dic 2026): quién puede cambiar con quién, y qué se avisa.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { intercambiar, opciones, avisosNuevos, avisosDe, enCristiano, turnosDe } from "../src/modules/horarios/cambio-turno.js";
import { detectarConflictos } from "../src/modules/horarios/conflictos.js";
const leer = (f) => readFileSync(new URL("../" + f, import.meta.url), "utf8");
const M = [480, 960], T = [960, 1440];
let n = 0;
const t = (worker_id, dia, [inicio_min, fin_min] = M, area_id = 1) => ({ id: ++n, worker_id, dia: `2027-01-${dia}`, inicio_min, fin_min, area_id, tipo: "turno" });
const equipo = [{ id: 1, nombre: "Ana" }, { id: 2, nombre: "Marc" }, { id: 3, nombre: "Nadia", areas_configuradas_en: "x" }];
const detecta = (extra = {}) => (asignaciones) => detectarConflictos({ lunes: "2027-01-04", asignaciones, trabajadores: equipo, ...extra });
const pide = (asigs, dia = "07", extra, manana = "2027-01-05") => opciones({ asigs, yo: 1, dia: `2027-01-${dia}`, manana, equipo, conflictos: detecta(extra) });

test("se cambia el día entero: un partido va con sus dos turnos, y no se pierde ni se inventa ninguno", () => {
  const a = [t(1, "07", [720, 960]), t(1, "07", [1200, 1440]), t(2, "08"), t(2, "09")];
  const l = intercambiar(a, { a: 1, diaA: "2027-01-07", b: 2, diaB: "2027-01-08" });
  assert.equal(l.length, 4); assert.equal(turnosDe(l, 2, "2027-01-07").length, 2); assert.equal(turnosDe(l, 1, "2027-01-08").length, 1);
  assert.equal(turnosDe(l, 2, "2027-01-09").length, 1); assert.equal(a[0].worker_id, 1, "no toca el original");
});
test("no se puede si el otro ya trabaja ese día, ni cambiar un turno por el mismo", () => {
  assert.equal(intercambiar([t(1, "07"), t(2, "07", T), t(2, "08")], { a: 1, diaA: "2027-01-07", b: 2, diaB: "2027-01-08" }), null);
  assert.equal(intercambiar([t(1, "07"), t(2, "07")], { a: 1, diaA: "2027-01-07", b: 2, diaB: "2027-01-07" }), null);
  assert.ok(intercambiar([t(1, "07"), t(2, "07", T)], { a: 1, diaA: "2027-01-07", b: 2, diaB: "2027-01-07" }), "mañana por tarde el mismo día, sí");
});
test("no se ofrece a quien está ausente ni a quien no hace ese puesto, y nunca un día ya empezado", () => {
  const a = [t(1, "07"), t(2, "08"), t(3, "09")];
  assert.deepEqual(pide(a).map((o) => o.nombre), ["Marc", "Nadia"]);
  assert.deepEqual(pide(a, "07", { ausencias: [{ worker_id: 2, tipo: "baja", desde: "2027-01-07", hasta: "2027-01-07" }] }).map((o) => o.nombre), ["Nadia"]);
  assert.deepEqual(pide(a, "07", { capacidades: new Map([["3", new Set(["2"])]]), areas: [{ id: 1, nombre: "SALA" }] }).map((o) => o.nombre), ["Marc"]);
  assert.deepEqual(pide(a, "07", {}, "2027-01-09").length, 0);
  assert.deepEqual(pide(a, "07", {}, "2027-01-07").length, 2);
});
test("el descanso de 12 horas se avisa; a cada uno, solo lo suyo y sin datos del otro", () => {
  const o = pide([t(1, "07"), t(1, "09"), t(2, "08", T)])[0];
  assert.deepEqual(o.avisos, ["Descansarías menos de 12 horas entre un turno y otro."]);
  assert.deepEqual(avisosDe([{ tipo: "exceso_semanal", worker_id: 2, mensaje: "Marc suma 48 h y su contrato son 20 h" }], 1), []);
  assert.deepEqual(avisosDe([{ tipo: "ausencia", worker_id: 1, mensaje: "de baja" }], 1), []);
});
test("lo que ya estaba mal antes del cambio no se le echa al cambio", () => {
  const x = { tipo: "sin_libranza", worker_id: 1 }, y = { tipo: "jornada_larga", worker_id: 1, dia: "2027-01-08" };
  assert.deepEqual(avisosNuevos([x], [x, y, { tipo: "jornada_larga", worker_id: 9 }], [1, 2]), [y]);
  assert.equal(enCristiano("Ana descansa 8 h entre el 2027-01-08 y el 2027-01-09"), "Ana descansa 8 h entre el viernes 8 y el sábado 9");
});
test("el horario solo cambia al aprobar, publicando otra versión; ni fichajes ni bolsa", () => {
  const r = leer("src/routes/cambios-turno.js"), s = leer("server.js");
  assert.doesNotMatch(r, /fic_eventos|fic_bolsa|DELETE FROM/);
  assert.equal([...r.matchAll(/INSERT INTO hor_asignaciones/g)].length, 1);
  assert.ok(r.indexOf("INSERT INTO hor_asignaciones") > r.indexOf("/resolver"));
  assert.match(r, /app\.post\("\/api\/horarios\/cambios-turno\/:id\/resolver", requireAuth\(ROLES\)/);
  assert.match(r, /if \(!f \|\| !puedeLocal\(req, f\.local\)\)/);
  assert.match(r, /f\.estado !== "aceptado"/);
  // Quién pide sale de la sesión, nunca del cuerpo.
  assert.doesNotMatch(r, /body[^;\n]*(pide_id|worker_id)/);
  assert.match(s, /publicar: horPublicarEn/);
});

test("viene apagado: sin encenderlo no hay botón, ni líneas, ni rutas que contesten", async () => {
  const { registrarCambiosTurno } = await import("../src/routes/cambios-turno.js");
  const rutas = {}, reg = (m) => (p, ...f) => { rutas[`${m} ${p}`] = f.at(-1); };
  const nunca = () => { throw Error("no debería mirar nada"); };
  let encendido = false;
  registrarCambiosTurno({ get: reg("GET"), post: reg("POST"), put: reg("PUT") }, { requireAuth: () => () => {}, activo: async () => encendido, encender: async (v) => { encendido = v; }, auditar: async () => {},
    dbAll: nunca, dbGet: nunca, dbRun: nunca, reloj: nunca, localPanel: nunca });
  const llama = async (k, body) => { const r = { http: 200, set() {}, status(h) { this.http = h; return this; }, json(x) { this.x = x; } }; await rutas[k]({ body, query: {}, params: { id: "1" }, user: { id: 1 } }, r); return r; };
  for (const [k] of Object.entries(rutas).filter(([k]) => !k.startsWith("PUT"))) {
    const r = await llama(k, { acepta: true, aprobar: true });
    if (/^GET .*(cambio-turno|cambios-turno)$/.test(k)) assert.deepEqual(r.x, { ok: true, activo: false, data: [] }, k); else assert.equal(r.http, 404, k);
  }
  await llama("PUT /api/horarios/cambios-turno/activo", { activo: true }); assert.equal(encendido, true);
  assert.match(leer("public/cambio-turno.js"), /CT_ACTIVO = false/); assert.match(leer("public/cambio-turno.js"), /if \(!CT_ACTIVO \|\| dia <= hoy\) return "";/);
  assert.match(leer("server.js"), /getConfig\("cambios_turno_activos"\)\) === "1"/);
});
