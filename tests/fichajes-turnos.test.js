import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { clasificarJornada } from "../src/modules/fichajes/revision.js";
import { emparejar, minutosRetribuidos } from "../src/modules/fichajes/jornadas.js";

// «Retribuido» se puede decidir siempre: sin planificar, con dos fichajes, con turno partido o sin fichar.
const leer = (f) => readFileSync(new URL(`../public/panel/${f}`, import.meta.url), "utf8");
const codigo = leer("fichajes-turnos.js"), app = leer("app.js"), css = readFileSync(new URL("../public/css/panel.css", import.meta.url), "utf8");
const FIC = { revElec: {} };
const M = new Function("FIC", "ficHora", "ficFin", "esc", "ficHoras", `${codigo};return { ficRevEleccion, ficRevPoner, ficRevNota, ficRevRetribuido, ficRevCuentan, ficRevHoras, ficRevParaTodas };`)(
  FIC, (m) => `${String(Math.floor(m / 60) % 24).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`, (m) => `${String(Math.floor(m / 60) % 24).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`, String, String);
const t = (inicio, fin) => ({ inicio, fin }), K = "1|2026-12-23";
const dia = (plan, fichado, x = {}) => { FIC.revElec = {}; return { worker_id: 1, dia: "2026-12-23", plan, fichado, minPausa: 0, ...x }; };

test("sin planificar y con un fichaje: 9 a 12 son 3 horas y se puede cambiar", () => {
  const f = dia([], [t(540, 720)]);
  assert.equal(M.ficRevEleccion(f).min, 180);
  M.ficRevPoner(K, 0, { finMan: 690 });
  assert.equal(M.ficRevEleccion(f).min, 150);
  assert.match(M.ficRevNota(M.ficRevEleccion(f)), /entrada fichada 09:00, salida escrita a mano 11:30/);
});
test("sin planificar y con dos fichajes: salen los dos turnos y se puede dejar uno fuera", () => {
  const f = dia([], [t(637, 640), t(1008, 1318)]);
  assert.equal(M.ficRevEleccion(f).min, 313);
  assert.equal((M.ficRevRetribuido(f, M.ficRevEleccion(f)).match(/data-revhora=/g) || []).length, 4);
  M.ficRevPoner(K, 0, { fuera: true });
  assert.equal(M.ficRevEleccion(f).min, 310);
  assert.match(M.ficRevNota(M.ficRevEleccion(f)), /turno 1: no se cuenta/);
});
test("ningún día se queda sin sitio para poner las horas", () => {
  for (const f of [dia([], []), dia([t(720, 960), t(1200, 1440)], []), dia([t(540, 1020)], [t(541, null)]), dia([], [t(null, 700)]), dia([t(720, 960)], [t(1200, 1300), t(1320, 1400)])])
    assert.match(M.ficRevRetribuido(f, M.ficRevEleccion(f)), /data-revhora=/);
});
test("a medias o pisándose no se puede validar", () => {
  assert.equal(M.ficRevEleccion(dia([], [t(540, null)])).min, null);
  const f = dia([], [t(540, 720), t(780, 900)]);
  M.ficRevPoner(K, 0, { finMan: 800 });
  assert.equal(M.ficRevEleccion(f).min, null);
  assert.match(M.ficRevEleccion(f).falta, /empieza antes de acabar/);
});
test("turno partido planificado y solo fichó uno: el otro no se paga si no se dice", () => {
  const f = dia([t(720, 960), t(1200, 1440)], [t(1200, 1440)]);
  assert.equal(M.ficRevEleccion(f).min, 240);
  M.ficRevPoner(K, 0, { fuera: false });
  assert.equal(M.ficRevEleccion(f).min, 480);
});
test("sin tocar nada propone lo mismo que el servidor, en cualquier combinación", () => {
  let s = 7; const az = (n) => (s = (s * 48271) % 2147483647) % n;
  const tramos = (n) => { let m = 400 + az(200); return Array.from({ length: n }, () => { const i = m + az(180), f = i + 20 + az(300); m = f + 1 + az(120); return t(i, f); }); };
  let iguales = 0;
  for (let k = 0; k < 5000; k++) {
    const f = dia(tramos(az(3)), tramos(1 + az(3)), { minPausa: az(2) * az(40) });
    const el = M.ficRevEleccion(f), srv = minutosRetribuidos({ ...emparejar(f.plan, f.fichado), minPausa: f.minPausa });
    if (el.min == null) assert.fail(`${JSON.stringify(f)}: ${el.falta}`);
    assert.equal(el.min, srv, JSON.stringify(f)); iguales++;
  }
  assert.equal(iguales, 5000);
});
test("la columna se llama Planificado, las fotos salen al pulsar y el menú se pliega", () => {
  assert.ok(app.includes('<span class="rev-c-plan">Planificado</span>') && !app.includes(">Cuadrante</"));
  assert.ok(!/addEventListener\("mouse(over|out)"[^\n]*revfotos/.test(app));
  assert.ok(app.includes('data-act="barra"') && app.includes('act === "barra"'));
  for (const c of ["plan", "fich", "ret"]) assert.ok(css.includes(`.rev-tabla .rev-cab>span.rev-c-${c}{background:`));
});
test("el selector va de cuarto en cuarto alrededor de la hora, con la fichada y la planificada exactas", () => {
  const h = M.ficRevHoras({ ref: 499, exactas: [499, 480, null] });
  const i = h.indexOf(499);
  assert.deepEqual(h.slice(i - 3, i + 4), [465, 480, 495, 499, 510, 525, 540]);
  assert.ok(h.every((x) => x === 499 || x % 15 === 0) && h[0] >= 0);
  // La salida nunca antes que la entrada, y puede pasar de medianoche.
  const s = M.ficRevHoras({ ref: 1441, exactas: [1441], min: 960, max: 2399 });
  assert.ok(s[0] >= 960 && s.includes(1455) && s.includes(1425));
});
test("tocar una hora no rehace la pantalla, y la pausa que se resta se ve", () => {
  const i = app.indexOf("function ficPintarRevisionDatos("), b = app.slice(i, app.indexOf("cont.onclick = ", i));
  assert.ok(b.includes("ficCambiarSolo(cont,") && !b.includes("cont.innerHTML = "));
  assert.match(app, /rev-c-dur">[^\n]*\n[^\n]*\$\{ficRevDescanso\(f\)\}/);
});
test("«Validar todas» valida lo que se ve, con lo elegido, y deja fuera lo que no se sabe", () => {
  const f = (id, plan, fichado, x = {}) => ({ worker_id: id, nombre: `P${id}`, dia: "2026-12-23", plan, fichado, minPausa: 0, unClic: true, estado: "requiere_revision", minPlanificado: plan.reduce((a, p) => a + p.fin - p.inicio, 0), ...x });
  FIC.revElec = {};
  const filas = [f(1, [], [t(540, 720)]), f(2, [t(540, 900)], [t(881, 885)]), f(3, [t(480, 960)], []), f(4, [t(540, 1020)], [t(541, null)], { unClic: false }), f(5, [], [t(600, 700)], { estado: "validada" }), f(6, [], [t(600, null)], { estado: "abierta" })];
  M.ficRevPoner("1|2026-12-23", 0, { finMan: 690 });
  let r = M.ficRevParaTodas(filas);
  assert.deepEqual(r.van.map((x) => [x.f.worker_id, x.el.min]), [[1, 150]]);
  assert.deepEqual(r.quedan.map((x) => x.f.worker_id), [2, 3, 4, 6]);
  FIC.revElec["3|2026-12-23"] = { novino: true };   // elegido en su línea: ya entra
  M.ficRevPoner("4|2026-12-23", 0, { fin: "plan" });
  r = M.ficRevParaTodas(filas);
  assert.deepEqual(r.van.map((x) => [x.f.worker_id, x.el.min]), [[1, 150], [3, 0], [4, 479]]);
});
test("un turno de 6 horas con 4 minutos fichados no es «correcto»: pide una decisión", () => {
  const c = (minRetribuido) => clasificarJornada({ jornada: { minPlanificado: 360, minRetribuido, incidencias: [{ nivel: "informa" }], plan: [], fichado: [], parejas: [] }, diaCerrado: true });
  assert.deepEqual([c(4).estado, c(4).puedeLote], ["requiere_revision", false]);
  assert.deepEqual([c(310).estado, c(310).puedeLote], ["lista_para_validar", true]);
});
test("«Validar todas» también hoy: entra quien ha acabado, no quien está dentro o tiene turno por hacer", () => {
  const f = (id, plan, fichado) => ({ worker_id: id, nombre: `P${id}`, dia: "2026-12-24", plan, fichado, minPausa: 0, unClic: false, estado: "abierta", minPlanificado: plan.reduce((a, p) => a + p.fin - p.inicio, 0) });
  FIC.revElec = {};
  const filas = [f(1, [t(480, 960)], [t(479, 934)]), f(2, [t(960, 1440)], []), f(3, [t(960, 1440)], [t(725, null)]), f(4, [], [t(482, 922)]), f(5, [], [t(483, null)]), f(6, [t(480, 720), t(1200, 1260)], [t(480, 720)])];
  M.ficRevPoner("5|2026-12-24", 0, { finMan: 930 });   // se fue sin fichar y se le pone la hora
  const r = M.ficRevParaTodas(filas);
  assert.deepEqual(r.van.map((x) => [x.f.worker_id, x.el.min]), [[1, 454], [4, 440], [5, 447]]);
  assert.deepEqual(r.quedan.map((x) => x.por), ["aún no ha fichado", "aún no ha fichado la salida", "le queda un turno"]);
});
