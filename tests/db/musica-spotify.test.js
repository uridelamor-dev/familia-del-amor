// La música de la tablet contra una base de verdad y un Spotify de mentira.
import { test, describe, before, after, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { conEsquema, disponible, motivoSalto } from "../helpers/pgtmp.js";
import { crearMusica, ensureSchemaMusica } from "../../src/modules/musica/spotify.js";

const HAY_BD = await disponible();
const L1 = "lista0000000001", L2 = "lista0000000002", PET = "peticiones00001";
const uri = (n) => "spotify:track:cancion00000" + n;
const cancion = (n) => ({ uri: uri(n), name: "Canción " + n, artists: [{ name: "Artista" }], duration_ms: 200000 });

function spotifyFalso() {
  const s = { pedidas: [], cola: [], suena: cancion(1), sonando: true, contexto: `spotify:playlist:${L1}`, siguienteLista: 5,
    aparatos: [{ id: "ipad", name: "iPad", is_active: true }], cuenta: "coope", refresco: "ok", forzar: null, tokens: 0, van: 0 };
  const r = (status, j, h = {}) => new Response(j === undefined ? null : JSON.stringify(j), { status, headers: h });
  s.pedir = async (u, o = {}) => {
    const url = new URL(u), m = o.method || "GET", k = `${m} ${url.pathname.replace("/v1", "")}`;
    s.pedidas.push(k + (o.body && k.includes("play") ? " " + o.body : ""));
    if (url.pathname === "/api/token") {
      s.tokens++;
      const d = new URLSearchParams(o.body);
      if (d.get("grant_type") === "refresh_token" && s.refresco !== "ok") return r(400, { error: s.refresco });
      return r(200, { access_token: "acceso" + s.tokens, expires_in: 3600, ...(d.get("grant_type") === "authorization_code" ? { refresh_token: "refresco-secreto" } : {}) });
    }
    if (s.forzar) { const f = s.forzar(k); if (f) return r(...f); }
    if (k === "GET /me") return r(200, { id: s.cuenta, display_name: "La Cooperativa" });
    if (k === "GET /me/playlists") return r(200, { items: [{ id: L1, name: "Uno", owner: { id: "coope" } }, { id: L2, name: "Ajena", owner: { id: "otro" } }], next: null });
    if (k === `GET /playlists/${PET}/items`) return r(200, { items: [2, 3, 4].map((n) => ({ item: cancion(n) })).concat({ item: null }), next: null });
    if (k === "GET /me/player/devices") return r(200, { devices: s.aparatos });
    if (k === "GET /me/player") return s.suena ? r(200, { is_playing: s.sonando, item: s.suena, progress_ms: 50000 + (s.clavado || !s.sonando ? 0 : s.van++), context: { uri: s.contexto } }) : r(204);
    if (k === "POST /me/player/queue") { s.cola.push(url.searchParams.get("uri")); return r(204); }
    if (k === "POST /me/player/next") { const q = s.cola.shift(); s.suena = q ? { ...cancion(0), uri: q } : cancion(s.siguienteLista++); return r(204); }
    if (k.startsWith("PUT /me/player/") || k === "POST /me/player/previous") return r(204);
    return r(500, {});
  };
  return s;
}

describe("música en la tablet", { skip: HAY_BD ? false : motivoSalto() }, () => {
  let db, sp, mus, ahora, auditado;
  const nueva = () => crearMusica({ dbGet: db.get, dbAll: db.all, dbRun: db.run, auditar: async (...a) => auditado.push(a),
    cifrar: (v) => "enc:" + Buffer.from(v).toString("base64"), descifrar: (v) => Buffer.from(v.slice(4), "base64").toString(), puedeCifrar: () => true,
    claves: () => ({ id: "cid", secreto: "sec" }), pedir: (...a) => sp.pedir(...a), ahora: () => ahora, dormir: async () => {} });
  const conectar = async (id = 1) => {
    const u = new URL(mus.empezar(id, { redirect: "https://x/auth/spotify/callback", autor: "uriel" }));
    await mus.terminar({ state: u.searchParams.get("state"), code: "c" });
    return u;
  };
  before(async () => { db = await conEsquema(); await ensureSchemaMusica(db); await ensureSchemaMusica(db); await db.run(`CREATE TABLE fic_dispositivos (id INTEGER, local TEXT, nombre TEXT, revocado_en TEXT)`); });
  after(async () => { if (db) await db.fin(); });
  beforeEach(async () => {
    await db.run(`DELETE FROM mus_tablets`); ahora = Date.UTC(2026, 11, 22); auditado = []; sp = spotifyFalso(); mus = nueva();
    await conectar();
    await mus.guardar(1, { listas: [{ nombre: "Tarde", id: L1 }, { nombre: "Noche", id: L2 }], peticiones: PET, aparato: "iPad" }, "uriel");
    sp.pedidas.length = 0;
  });

  test("sin conectar no se ve nada, y no se molesta a Spotify", async () => {
    assert.deepEqual(await mus.estado(2), { conectada: false });
    assert.deepEqual(await mus.canciones(2), []);
    await assert.rejects(mus.orden(2, { orden: "siguiente" }), /no está conectado/);
    assert.equal(sp.pedidas.length, 0);
  });
  test("el permiso se guarda cifrado, el state vale una vez y diez minutos", async () => {
    assert.ok(!JSON.stringify(await db.get(`SELECT * FROM mus_tablets`)).includes("refresco-secreto"));
    const s = () => new URL(mus.empezar(1, { redirect: "https://x", autor: "u" })).searchParams.get("state");
    const a = s(); await mus.terminar({ state: a, code: "c" });
    await assert.rejects(mus.terminar({ state: a, code: "c" }), /caducado/);
    const b = s(); ahora += 11 * 60000;
    await assert.rejects(mus.terminar({ state: b, code: "c" }), /caducado/);
    await assert.rejects(mus.terminar({ state: undefined, code: "c" }), /caducado/);
  });
  test("lo que ve la tablet: canción, lista que suena, y ni claves ni ids", async () => {
    const e = await mus.estado(1);
    assert.deepEqual(e.listas, [{ n: 0, nombre: "Tarde", suena: true }, { n: 1, nombre: "Noche", suena: false }]);
    assert.equal(e.titulo, "Canción 1"); assert.equal(e.restaMs, 150000); assert.equal(e.peticiones, true);
    await mus.estado(1);
    assert.equal(sp.pedidas.filter((p) => p === "GET /me/player").length, 1, "la segunda sale de memoria");
  });
  test("solo se puede poner lo elegido en el panel", async () => {
    await mus.orden(1, { orden: "lista", lista: 1 });
    assert.ok(sp.pedidas.some((p) => p === `PUT /me/player/play {"context_uri":"spotify:playlist:${L2}"}`));
    for (const mala of [{ orden: "lista", lista: 7 }, { orden: "lista", lista: "0" }, { orden: "ya", cancion: uri(9) }, { orden: "despues", cancion: "x" }, { orden: "volumen" }, {}])
      await assert.rejects(mus.orden(1, mala), (e) => e.http === 400);
  });
  test("«Poner ya» salta a la canción y después sigue la lista", async () => {
    await mus.orden(1, { orden: "ya", cancion: uri(2) });
    assert.equal(sp.suena.uri, uri(2));
    assert.ok(!sp.pedidas.some((p) => p.startsWith("PUT /me/player/play")), "no rompe la lista que sonaba");
    await mus.orden(1, { orden: "siguiente" });
    assert.equal(sp.suena.uri, uri(5));
  });
  test("«Poner ya» no pierde lo que otros habían pedido para después", async () => {
    await mus.orden(1, { orden: "despues", cancion: uri(3) });
    await mus.orden(1, { orden: "despues", cancion: uri(4) });
    await mus.orden(1, { orden: "ya", cancion: uri(2) });
    assert.equal(sp.suena.uri, uri(2));
    assert.deepEqual(sp.cola, [uri(3), uri(4)]);
  });
  test("Spotify cerrado o parado: se dice claro, o se pone directamente", async () => {
    sp.aparatos = [];
    await assert.rejects(mus.orden(1, { orden: "lista", lista: 0 }), /Spotify está cerrado/);
    sp.aparatos = [{ id: "ipad", name: "iPad", is_active: false }]; sp.suena = null;
    assert.equal((await mus.estado(1)).titulo, null);
    await mus.orden(1, { orden: "ya", cancion: uri(2) });
    assert.ok(sp.pedidas.some((p) => p === `PUT /me/player/play {"uris":["${uri(2)}"]}`));
  });
  test("permiso caducado: se esconde, se guardan las listas y el panel pide reconectar", async () => {
    sp.refresco = "invalid_grant"; mus = nueva();
    assert.deepEqual(await mus.estado(1), { conectada: false });
    const a = await mus.ajustes(1);
    assert.equal(a.conectada, false); assert.equal(a.cuenta, "La Cooperativa"); assert.equal(a.listas.length, 2);
    sp.refresco = "ok"; await conectar();
    assert.equal((await mus.estado(1)).listas.length, 2);
  });
  test("un fallo pasajero de Spotify NO tira el permiso", async () => {
    sp.refresco = "server_error"; mus = nueva();
    await assert.rejects(mus.estado(1));
    assert.ok((await db.get(`SELECT refresh_enc FROM mus_tablets WHERE dispositivo_id = 1`)).refresh_enc);
  });
  test("otra cuenta empieza sin las listas de la anterior", async () => {
    sp.cuenta = "otra"; await conectar();
    assert.deepEqual((await mus.estado(1)).listas, []);
  });
  test("si Spotify frena, se le deja en paz hasta que diga", async () => {
    sp.forzar = () => [429, {}, { "retry-after": "60" }];
    await assert.rejects(mus.estado(1), (e) => e.codigo === "freno");
    const n = sp.pedidas.length;
    await assert.rejects(mus.orden(1, { orden: "siguiente" }), (e) => e.codigo === "freno");
    assert.equal(sp.pedidas.length, n);
    sp.forzar = null; ahora += 61000;
    assert.equal((await mus.estado(1)).conectada, true);
  });
  test("Spotify clavado en una canción vieja: no se dice un nombre equivocado", async () => {
    sp.clavado = true;                               // suena, pero el segundo no se mueve
    assert.equal((await mus.estado(1)).titulo, "Canción 1");
    ahora += 60000; assert.equal((await mus.estado(1)).titulo, "Canción 1", "aún podría estar sonando");
    ahora += 120000; let e = await mus.estado(1);
    assert.equal(e.titulo, null); assert.equal(e.artista, null); assert.equal(e.sinDatos, true); assert.equal(e.sonando, true);
    sp.clavado = false; sp.van = 9; ahora += 5000;               // reabren Spotify: vuelve solo
    e = await mus.estado(1); assert.equal(e.titulo, "Canción 1"); assert.equal(e.sinDatos, false);
  });
  test("clavado y mandando órdenes: se nota antes, y vale lo último que se pidió", async () => {
    sp.clavado = true; await mus.estado(1);
    ahora += 5000; await mus.orden(1, { orden: "lista", lista: 1 });
    ahora += 1000; assert.equal((await mus.estado(1)).titulo, "Canción 1", "recién mandada aún no se sabe");
    ahora += 25000; let e = await mus.estado(1);
    assert.equal(e.titulo, null); assert.deepEqual(e.listas.map((l) => l.suena), [false, true]);
    await mus.orden(1, { orden: "pausa" }); ahora += 25000;
    assert.equal((await mus.estado(1)).sonando, false);
  });
  test("en pausa mucho rato no es estar clavado", async () => {
    sp.sonando = false; await mus.estado(1); ahora += 3600000;
    const e = await mus.estado(1); assert.equal(e.titulo, "Canción 1"); assert.equal(e.sinDatos, false);
  });
  test("inicio del panel: cada tablet con su local, solo los pedidos, sin claves y sin gastar de más", async () => {
    await db.run(`DELETE FROM fic_dispositivos`);
    for (const [id, l, n, r] of [[1, "Blanes", "iPad", null], [2, "Lloret", "Terraza", null], [3, "Lloret", "Vieja", "2026-01-01"], [4, "Lloret", "Sin música", null]])
      await db.run(`INSERT INTO fic_dispositivos (id, local, nombre, revocado_en) VALUES (?,?,?,?)`, [id, l, n, r]);
    await conectar(2); await conectar(3);
    await mus.estado(1); ahora += 10000; const n = sp.pedidas.length;
    const b = await mus.resumen(["Blanes"]);
    assert.deepEqual(b, [{ id: 1, local: "Blanes", tablet: "iPad", estado: "sonando", titulo: "Canción 1", artista: "Artista", lista: "Tarde" }]);
    assert.equal(sp.pedidas.length, n, "vale lo que acaba de preguntar la tablet");
    assert.deepEqual((await mus.resumen(["Blanes", "Lloret"])).map((x) => x.id), [1, 2]);
    assert.deepEqual(await mus.resumen([]), []);
    ahora += 60000; sp.sonando = false; assert.equal((await mus.resumen(["Blanes"]))[0].estado, "pausa");
    ahora += 60000; sp.suena = null; assert.equal((await mus.resumen(["Blanes"]))[0].estado, "nada");
    ahora += 60000; sp.forzar = () => [500, {}]; assert.equal((await mus.resumen(["Blanes"]))[0].estado, "sin_respuesta");
    sp.forzar = null; sp.refresco = "invalid_grant"; mus = nueva();
    assert.deepEqual((await mus.resumen(["Blanes", "Lloret"])).map((x) => x.estado), ["caducada", "caducada"]);
  });
  test("token vencido: se renueva una vez, aunque pidan varios a la vez", async () => {
    mus = nueva(); sp.tokens = 0;
    await Promise.all([mus.estado(1), mus.canciones(1), mus.orden(1, { orden: "pausa" })]);
    assert.equal(sp.tokens, 1);
  });
  test("panel: listas, aparatos, días que quedan; desconectar lo borra y queda apuntado", async () => {
    ahora += 160 * 86400000;
    const a = await mus.ajustes(1);
    assert.equal(a.dias, 20); assert.deepEqual(a.aparatos, ["iPad"]); assert.deepEqual(a.disponibles.map((p) => p.propia), [true, false]);
    await mus.desconectar(1, "uriel");
    assert.equal(await db.get(`SELECT * FROM mus_tablets`), undefined);
    assert.deepEqual(auditado.map((x) => x[2]), ["musica_conectar", "musica_listas", "musica_desconectar"]);
  });
  test("Spotify cruzado en dos iPads: se cambian la conexión entera, solo dentro del mismo local", async () => {
    await db.run(`DELETE FROM fic_dispositivos`);
    for (const [id, l] of [[1, "Lloret"], [2, "Lloret"], [3, "Girona"], [4, "Lloret"]]) await db.run(`INSERT INTO fic_dispositivos (id, local, nombre) VALUES (?,?,?)`, [id, l, "T" + id]);
    sp.cuenta = "terraza"; await conectar(2); await conectar(3);
    const foto = (id) => db.get(`SELECT refresh_enc, cuenta_id, listas, peticiones_id, aparato, conectado_ms FROM mus_tablets WHERE dispositivo_id = ?`, [id]);
    await db.run(`UPDATE mus_tablets SET refresh_enc = 'enc:dGVycmF6YQ==' WHERE dispositivo_id = 2`);
    const [a, b, c] = [await foto(1), await foto(2), await foto(3)];
    assert.deepEqual((await mus.vecinas(1)).map((v) => v.id), [2]);
    for (const no of [3, 4, 1, 99, undefined]) await assert.rejects(mus.intercambiar(1, no, "uriel"), /mismo local/);
    await mus.estado(1); auditado = [];
    await mus.intercambiar(1, "2", "uriel");
    assert.deepEqual([await foto(1), await foto(2), await foto(3)], [b, a, c]);
    assert.deepEqual(auditado.map((x) => [x[1], x[2]]), [[1, "musica_intercambiar"], [2, "musica_intercambiar"]]);
    const antes = sp.tokens; await mus.estado(1); assert.ok(sp.tokens > antes, "no sigue con el permiso de la otra");
    await mus.intercambiar(2, 1, "uriel"); assert.deepEqual([await foto(1), await foto(2)], [a, b]);
  });
});
