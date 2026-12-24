import { describe, test } from "node:test";
import assert from "node:assert/strict";
import vm from "node:vm";
import { readFileSync } from "node:fs";
import { trasMandar, crearTurno, hastaElSilencio, demasiadasBajas, avisoFreno, primeroConocidos, FALLOS_SEGUIDOS, MAX_DIA } from "../src/modules/messaging/turno-campanas.js";
import { partirVersiones, elegirVersion, pideBaja, versionesValidas } from "../src/modules/messaging/versiones.js";
import { aplicarVariables, pideCupon, dividirPorTope, fueraDePlazo, loteCaducado } from "../src/modules/messaging/queue.js";

const server = readFileSync(new URL("../server.js", import.meta.url), "utf8");
const M = 60000, a = (h, d = "2026-12-28") => Date.parse(`${d}T${h}:00+01:00`);
/** Azar repetible. */
const azar = (s) => () => ((s = (s * 16807) % 2147483647) - 1) / 2147483646;

function dia(desde, semilla) {
  const rnd = azar(semilla), huecos = [], pausas = []; let t = a(desde), e = {}, n = 0;
  while (t < a("22:00") && n < MAX_DIA) {
    n++; e = trasMandar(e, { ahora: t, quedan: MAX_DIA + 1 - n, rnd });
    (e.van ? huecos : pausas).push((e.proximo - t) / M); t = e.proximo;
  }
  return { n, huecos, pausas };
}

describe("cada cuánto sale un mensaje comercial", () => {
  test("empezando a las 9:00 caben 40 repartidos por el día, sin tiempos fijos y con una pausa", () => {
    for (let s = 1; s < 200; s++) {
      const { n, huecos, pausas } = dia("09:00", s * 7919);
      assert.ok(n >= 33, `solo ${n}`);
      assert.ok(huecos.reduce((x, y) => x + y, 0) / huecos.length > 12);
      assert.ok(pausas.length >= 1 && pausas.every((p) => p >= 15 && p <= 26));
      assert.ok(huecos.every((h) => h >= 0.59 && h < 60));
      assert.ok(huecos.every((h, i) => !i || Math.abs(h - huecos[i - 1]) > 1e-6));
    }
  });
  test("si se empieza tarde va más deprisa, pero con suelo: lo que no cabe se queda para mañana", () => {
    const { n, huecos } = dia("18:00", 11);
    assert.ok(n < 40);
    assert.ok(huecos.reduce((x, y) => x + y, 0) / huecos.length > 4.5);
  });
  test("tras un buen rato parado empieza tanda nueva", () => {
    assert.equal(trasMandar({ proximo: a("09:00"), van: 20, tope: 25, ult: [1] }, { ahora: a("12:00"), quedan: 100 }).van, 1);
    assert.equal(hastaElSilencio(a("21:30")), 30 * M);
  });
  test("el freno: bajas de más, y se dice en la campana hasta cuándo", () => {
    assert.equal(demasiadasBajas(4, 10), false);
    assert.equal(demasiadasBajas(5, 150), false);
    assert.equal(demasiadasBajas(8, 150), true);
    const v = JSON.stringify({ freno: { motivo: "5 mensajes seguidos han fallado", en: "x", hasta: a("13:00") } });
    assert.match(avisoFreno(v, a("12:00")).detalle, /han fallado\. Siguen solas a las 13:00/);
    assert.equal(avisoFreno(v, a("13:01")), null);
    assert.equal(avisoFreno(undefined), null);
    const corte = JSON.stringify({ freno: { motivo: "Corte", en: "x", hasta: a("13:00"), aMano: true } });
    assert.match(avisoFreno(corte, a("12:00")).detalle, /hasta que alguien pulse/);
  });
  test("primero quien ya ha hablado con nosotros, y de esos el más reciente", () => {
    const c = (n, w, u) => ({ n, es_contacto_wa: w, ultima_actividad: u });
    assert.equal(primeroConocidos([c("a", 0, "2026-12-20"), c("b", 1, "2026-01-01"), c("c", 1, "2026-12-01"), c("d", 0, null)]).map((x) => x.n).join(""), "cbad");
  });
});

describe("versiones y baja", () => {
  const t = "Hola {nombre}\n---\nQué tal, {nombre}\n ---- \n¡Buenas, {nombre}!";
  test("se parte por la línea de guiones y a cada uno le toca siempre la misma", () => {
    assert.equal(partirVersiones(t).length, 3);
    assert.deepEqual(partirVersiones("Un guion - normal"), ["Un guion - normal"]);
    const salen = new Set(Array.from({ length: 60 }, (_, i) => elegirVersion(t, "34600111" + (100 + i))));
    assert.equal(salen.size, 3);
    assert.equal(elegirVersion(t, "+34 600 111 222"), elegirVersion(t, "600111222"));
    assert.ok(![...salen].some((x) => x.includes("---")));
  });
  test("quien contesta BAJA se da de baja; el mensaje no lo menciona", () => {
    assert.doesNotMatch(server, /conBaja\(/);
    for (const x of ["BAJA", "baja.", " Baja ", "stop", "Dar de baja"]) assert.ok(pideBaja(x), x);
    for (const x of ["planta baja", "¿me das mesa?", ""]) assert.ok(!pideBaja(x), x);
  });
  test("de la IA solo se aceptan versiones que no cambian huecos, enlaces ni cifras", () => {
    const o = "Hola {nombre}, el 31 a las 21:00 por 25€";
    assert.deepEqual(versionesValidas(o, ["{nombre}, por 25€ el 31 a las 21:00", "{nombre}, el 31 a las 21:00 por 20€", "El 31 a las 21:00 por 25€", o]),
      [o, "{nombre}, por 25€ el 31 a las 21:00"]);
  });
  test("la BAJA se resuelve también desde @lid", () => {
    assert.match(server, /pideBaja\(texto\)\) \{\s*const telefono = await resolverTelefono\(jid\);/);
  });
});

/** El bucle de verdad, con reloj y WhatsApp de mentira. */
async function lote({ salida = null, estado = () => ({ estado: "enviando" }), contactos, falla = () => false, cupo = 40, reserva = 0, listo = () => true, desde = "09:00", bajas = [], hoy = () => "2026-12-28" }) {
  let t = a(desde), usados = 0; const salidas = [], sql = [], conf = new Map();
  const get = async (q, p) => {
    if (/marketing_prefs/.test(q)) return bajas.includes(p[0]) ? { x: 1 } : null;
    if (/FROM campanas_wa/.test(q)) return estado(salidas.length);
    if (/SELECT value FROM config/.test(q)) return conf.has(p[0]) ? { value: conf.get(p[0]) } : null;
    if (/^UPDATE config/.test(q)) { if (conf.get(p[1]) !== p[2]) return null; conf.set(p[1], p[0]); return { key: 1 }; }
    if (/^INSERT INTO config/.test(q)) { conf.set(p[0], p[1]); return { key: 1 }; }
    return null;
  };
  const cupoWA = async () => ({ max: cupo, usados, quedan: cupo - usados, agotado: usados >= cupo });
  const turnoWA = crearTurno({ get, cupo: cupoWA, ahora: () => t, rnd: azar(5) });
  const i = server.indexOf("async function enviarLoteWAInterno("), j = server.indexOf("/**", i);
  const ctx = vm.createContext({ console: { log() {}, error() {} }, Date: { now: () => t }, JSON, Number, String, Math, Error,
    setTimeout: (f, ms) => { t += ms; setImmediate(f); }, Promise, turnoWA, cupoWA, isReady: () => listo(t), dbGet: get,
    dbRun: async (q, p) => { sql.push([q, p]); return { tel9: 1 }; }, getConfig: async () => null, WA_MAX_DIA: 40, hoyISO: hoy,
    dividirPorTope, reservaAltasWA: async () => reserva, enSilencioWA: () => t >= a("22:00"), MATCH_TEL9: (c) => c + " = ?", elegirVersion,
    IDIOMA_BASE: "es", idiomaDeContacto: () => "es", pideCupon, aplicarVariables, FALLOS_SEGUIDOS, ESPERA_LOTE_MS: 10000, CERRANDO: false, SALIENDO_WA: new Set(), fueraDePlazo, loteCaducado, demasiadasBajas, hastaElSilencioWA: hastaElSilencio,
    contarEnvioWA: async () => { usados++; }, sendMensajeLibre: async (tel, texto) => { if (falla(tel)) throw new Error("no sale"); salidas.push([t, tel, texto]); } });
  vm.runInContext(server.slice(i, j) + "\nglobalThis.f = enviarLoteWAInterno;", ctx);
  const r = await ctx.f({ contactos, mensaje: "Hola {nombre}\n---\nBuenas, {nombre}", campanaId: 1, salida });
  return { r, salidas, fin: sql.find(([q]) => /total_enviados/.test(q))[1][2] };
}
const gente = (n) => Array.from({ length: n }, (_, i) => ({ telefono: String(600000000 + i), nombre: "Ana" }));

describe("el envío de una campaña", () => {
  test("si la cambian y la siguen, el lote viejo no manda ni uno más ni la da por terminada", async () => {
    const vieja = { mensaje: "a", adjunto_url: null };
    const { salidas, fin } = await lote({ contactos: gente(20), salida: vieja, estado: (n) => ({ estado: "enviando", mensaje: "a", adjunto_url: n >= 3 ? "/uploads/x.jpg" : null }) });
    assert.equal(salidas.length, 3); assert.equal(fin, "enviando");
  });
  test("en un día no pasa del tope, nunca después de las 22:00, y el resto espera a mañana", async () => {
    const { salidas, fin } = await lote({ contactos: gente(400) });
    assert.ok(salidas.length >= 33 && salidas.length <= 40, String(salidas.length));
    assert.ok(salidas.every(([t]) => t < a("22:00")));
    assert.equal(fin, "enviando");
    assert.ok(salidas.every(([, , x]) => /^(Hola|Buenas,) Ana$/.test(x)));
    assert.equal(new Set(salidas.map((x) => x[2])).size, 2);
  });
  test("con altas abiertas se guardan diez huecos; quien pidió la baja no lo recibe", async () => {
    assert.ok((await lote({ contactos: gente(400), cupo: 30, reserva: 10 })).salidas.length === 20);
    const x = await lote({ contactos: gente(3), bajas: ["600000001"] });
    assert.deepEqual(x.salidas.map((s) => s[1]), ["600000000", "600000002"]);
    assert.equal(x.fin, "enviada");
  });
  test("sin WhatsApp espera al QR en vez de dar a nadie por fallido", async () => {
    const { r, salidas } = await lote({ contactos: gente(4), listo: (t) => t > a("10:00") });
    assert.deepEqual([r.enviados, r.errores], [4, 0]);
    assert.ok(salidas[0][0] > a("10:00"));
  });
  test("cinco fallos seguidos: una hora parado y sigue", async () => {
    let n = 0;
    const { r, salidas } = await lote({ contactos: gente(8), falla: () => ++n <= 5 });
    assert.deepEqual([r.enviados, r.errores], [3, 5]);
    assert.ok(salidas[0][0] >= a("10:00"));
  });
  test("pasado el último día no sale ni uno más y la campaña queda terminada", async () => {
    const con = (hasta) => (() => ({ estado: "enviando", enviar_hasta: hasta }));
    const fuera = await lote({ contactos: gente(20), estado: con("2026-12-31"), hoy: () => "2027-01-01" });
    assert.deepEqual([fuera.salidas.length, fuera.fin], [0, "enviada"]);
    const ultimo = await lote({ contactos: gente(20), estado: con("2026-12-31"), hoy: () => "2026-12-31" });
    assert.deepEqual([ultimo.salidas.length, ultimo.fin], [20, "enviada"]);
    assert.deepEqual([fueraDePlazo("2026-12-31", "2026-12-31"), fueraDePlazo("2026-12-31", "2027-01-01"), fueraDePlazo(null, "2027-01-01")], [false, true, false]);
    const i = server.indexOf("async function dispatchCampana("), d = server.slice(i, server.indexOf("enviarLoteWA(", i));
    assert.ok(d.indexOf("fueraDePlazo(camp.enviar_hasta") > 0 && d.indexOf("fueraDePlazo(camp.enviar_hasta") < d.indexOf("isReady()"));
  });
});
