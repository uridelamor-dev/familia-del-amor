import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import * as P from "../src/modules/rrhh/pendientes-rrhh.js";

const hoy = "2027-01-04", L = "La Tapa Ibérica - Tordera";
const p = (id, x = {}) => ({ id, nombre: `Ana López ${id}`, local: L, telefono: "600000000", fecha_alta: "2026-10-01", creado_en: "2026-12-16T20:27:28+01:00", tiene_horas: true, ha_fichado: true, ausente: false, alta_sabida: false, ...x });
const claves = (l) => l.map((q) => `${q.worker_id}:${q.tipo}`).join();

describe("qué falta", () => {
  test("una ficha completa no pregunta nada", () => assert.deepEqual(P.faltaDe(p(1), hoy), []));
  test("no fichar solo se pregunta de quien ya lleva una semana y no está de vacaciones", () => {
    assert.deepEqual(P.faltaDe(p(1, { ha_fichado: false }), hoy), ["sigue"]);
    assert.deepEqual(P.faltaDe(p(1, { ha_fichado: false, ausente: true }), hoy), []);
    assert.deepEqual(P.faltaDe(p(1, { ha_fichado: false, creado_en: "2026-12-29T10:00:00+01:00" }), hoy), []);
    assert.deepEqual(P.faltaDe(p(1, { ha_fichado: false, fecha_alta: "2027-01-02" }), hoy), []);
  });
  test("horas, móvil y nombre", () => {
    assert.deepEqual(P.faltaDe(p(1, { tiene_horas: false, telefono: " ", nombre: "Fanny" }), hoy), ["horas", "telefono", "nombre"]);
    assert.deepEqual(P.faltaDe(p(1, { tiene_horas: false, tipo_jornada: "por_horas" }), hoy), []);
  });
  test("el primer día, si es el de la ficha o él ha dicho otro; nunca si ya se miró", () => {
    assert.deepEqual(P.faltaDe(p(1, { fecha_alta: "2026-12-16" }), hoy), ["inicio"]);
    assert.deepEqual(P.faltaDe(p(1, { inicio_dicho: "2025-03-01" }), hoy), ["inicio"]);
    assert.deepEqual(P.faltaDe(p(1, { fecha_alta: "2026-12-16", alta_sabida: true }), hoy), []);
  });
});

describe("qué se pregunta", () => {
  const gente = [p(2, { tiene_horas: false, nombre: "Zoe Gil" }), p(1, { ha_fichado: false, tiene_horas: false })];
  test("primero lo que corre, junto por persona; lo demás espera", () => assert.equal(claves(P.preguntas(gente, {}, { hoy })), "1:sigue,1:horas,2:horas"));
  test("lo demás va detrás de todo lo que corre", () => assert.equal(claves(P.preguntas([p(3, { nombre: "Alba" }), p(2, { nombre: "Zoe Gil", tiene_horas: false })], {}, { hoy })), "2:horas,3:nombre"));
  test("la tanda de la semana: sigue donde estaba y dice cuántas quedan fuera", () => {
    const todas = P.preguntas(Array.from({ length: 20 }, (_, i) => p(i + 1, { tiene_horas: false })), {}, { hoy }), claves = todas.slice(0, P.POR_TANDA).map(P.clave);
    assert.equal(P.POR_TANDA, 15); let t = P.enTanda(todas, claves); assert.deepEqual([t.preguntas.length, t.hechas, t.mas], [15, 0, 5]);
    t = P.enTanda(todas.filter((q) => !claves.slice(0, 8).includes(P.clave(q))), claves); assert.deepEqual([t.preguntas.length, t.hechas, t.mas], [7, 8, 5]);
  });
  test("lo contestado calla un mes y vuelve si sigue igual", () => {
    const d = { "1:sigue": { dicho: "si", hasta: P.hastaCuando("si", { hoy, esDireccion: false }) } };
    assert.equal(claves(P.preguntas(gente, d, { hoy })), "1:horas,2:horas");
    assert.equal(claves(P.preguntas(gente, d, { hoy: "2027-02-03" })), "1:sigue,1:horas,2:horas");
  });
  test("«no lo sé» pasa a Dirección; si Dirección tampoco, vuelve en un mes", () => {
    const d = { "1:horas": { dicho: "no_se", hasta: P.hastaCuando("no_se", { hoy, esDireccion: false }) } };
    assert.equal(claves(P.preguntas(gente, d, { hoy })), "1:sigue,2:horas");
    assert.equal(claves(P.preguntas(gente, d, { hoy, para: "direccion" })), "1:horas");
    d["1:horas"] = { dicho: "no_se", hasta: P.hastaCuando("no_se", { hoy, esDireccion: true }) };
    assert.equal(P.preguntas(gente, d, { hoy, para: "direccion" }).length, 0);
    assert.equal(claves(P.preguntas(gente, d, { hoy: "2027-02-04" })), "1:sigue,1:horas,2:horas");
  });
  test("una respuesta inventada no vale", () => assert.equal(P.hastaCuando("quizá", { hoy }), undefined));
});

describe("el WhatsApp", () => {
  test("el texto es el de Uriel: dos líneas", () => assert.equal(P.mensajePendientes("Nerea"), "Nerea, cosas pendientes de ti en el panel:\nhttps://familiadelamor.org/pendientes/"));
  test("todos los lunes, desde enero", () => assert.deepEqual(["2026-12-28", "2027-01-01", "2027-01-04", "2027-01-05", "2027-02-01", "2027-02-08"].map((f) => P.claveAviso(f)), [null, null, "2027-01-04", null, "2027-02-01", "2027-02-08"]));
  const montar = ({ activo = true, n = 3, hora = "10:05:00", falla = false } = {}) => {
    const ya = new Map(), sale = [];
    const pool = { query: async (s, v) => {
      if (/^SELECT 1/.test(s)) return { rows: ya.has(v[0]) ? [1] : [] };
      if (/^INSERT/.test(s)) { if (ya.has(v[0])) return { rows: [] }; ya.set(v[0], v[1]); return { rows: [{ clave: v[0] }] }; }
      ya.set(v[0], v[1]); return { rows: [] };
    } };
    return { ya, sale, ir: P.crearAvisoPendientes({ pool, listo: () => true, activo: async () => activo, reloj: () => ({ fecha: hoy, hora }), cuantas: async () => n, quien: async () => ({ nombre: "Nerea del Amor", telefono: "600" }),
      enviar: async (t, x) => { sale.push(x); if (falla) throw new Error("x"); } }) };
  };
  test("sale una sola vez", async () => { const m = montar(); await m.ir(); await m.ir(); assert.equal(m.sale.length, 1); assert.equal(m.ya.get(hoy), "enviado"); });
  test("apagado, de noche o sin nada pendiente no sale", async () => { for (const x of [{ activo: false }, { hora: "09:59:00" }, { hora: "21:00:00" }, { n: 0 }]) { const m = montar(x); await m.ir(); assert.equal(m.sale.length, 0); } });
  test("si falla no se repite solo", async () => { const m = montar({ falla: true }); await assert.rejects(m.ir()); await m.ir(); assert.equal(m.sale.length, 1); assert.equal(m.ya.get(hoy), "revisar"); });
});

test("viene apagado, pide usuario y solo entran RR. HH. y Dirección", () => {
  const s = readFileSync("server.js", "utf8"), js = readFileSync("public/pendientes/pendientes.js", "utf8"), login = readFileSync("public/login.js", "utf8");
  assert.match(s, /key = 'pendientes_rrhh_aviso'"\)\)\?\.value === "1"/);
  assert.match(s, /registrarPendientesRRHH\(app, \{ auth: requireAuth\(\["direccion", "rrhh"\]\)/);
  assert.match(js, /login\.html\?regreso=\/pendientes\//); assert.match(login, /regreso==="\/pendientes\/"&&\["rrhh","direccion"\]/);
});
