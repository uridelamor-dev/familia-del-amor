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
    aparatos: [{ id: "ipad", name: "iPad", is_active: true }], cuenta: "coope", refresco: "ok", forzar: null, tokens: 0 };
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
    if (k === "GET /me/player/queue") return s.sinCola ? r(403, {}) : r(200, { currently_playing: s.suena, queue: [] });
    if (k === "GET /me/player" && s.clavado) return r(200, { is_playing: true, item: s.clavado, progress_ms: 50000, context: { uri: s.contexto }, device: { type: "Tablet" } });
    if (k === "GET /me/player") return s.suena ? r(200, { is_playing: s.sonando, item: s.suena, progress_ms: 50000, context: { uri: s.contexto } }) : r(204);
    if (k === "POST /me/player/queue") { s.cola.push(url.searchParams.get("uri")); return r(204); }
    if (k === "POST /me/player/next") { const q = s.cola.shift(); s.suena = q ? { ...cancion(0), uri: q } : cancion(s.siguienteLista++); return r(204); }
    if (k.startsWith("PUT /me/player/") || k === "POST /me/player/previous") return r(204);
    return r(500, {});
  };
  return s;
}

describe("música en la tablet", { skip: HAY_BD ? false : motivoSalto() }, () => {
  let db, sp, mus, ahora, auditado;
  const nueva = () => crearMusica({ dbGet: db.get, dbRun: db.run, auditar: async (...a) => auditado.push(a),
    cifrar: (v) => "enc:" + Buffer.from(v).toString("base64"), descifrar: (v) => Buffer.from(v.slice(4), "base64").toString(), puedeCifrar: () => true,
    claves: () => ({ id: "cid", secreto: "sec" }), pedir: (...a) => sp.pedir(...a), ahora: () => ahora, dormir: async () => {} });
  const conectar = async (id = 1) => {
    const u = new URL(mus.empezar(id, { redirect: "https://x/auth/spotify/callback", autor: "uriel" }));
    await mus.terminar({ state: u.searchParams.get("state"), code: "c" });
    return u;
  };
  before(async () => { db = await conEsquema(); await ensureSchemaMusica(db); await ensureSchemaMusica(db); });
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
  test("/me/player clavado en una canción vieja: se enseña la que suena de verdad", async () => {
    sp.clavado = cancion(1);                         // siempre contesta la 1
    assert.equal((await mus.estado(1)).titulo, "Canción 1");
    ahora += 10000; await mus.orden(1, { orden: "lista", lista: 1 }); sp.suena = cancion(6);
    let e = await mus.estado(1);
    assert.equal(e.titulo, "Canción 6"); assert.equal(e.restaMs, null);
    assert.deepEqual(e.listas.map((l) => l.suena), [false, true], "y la lista encendida es la que se ha pedido");
    ahora += 10000; await mus.orden(1, { orden: "pausa" });
    assert.equal((await mus.estado(1)).sonando, false, "si está clavado, vale lo último que se mandó");
    ahora += 10000; await mus.orden(1, { orden: "siguiente" });
    e = await mus.estado(1);
    assert.equal(e.titulo, "Canción 5"); assert.equal(e.sonando, true);
    // Y cuando Spotify se arregla solo, se vuelve a su respuesta.
    ahora += 10000; sp.clavado = null; assert.equal((await mus.estado(1)).restaMs, 150000);
  });
  test("recién arrancado y sin coincidir, vale la cola; y si la cola falla, lo de siempre", async () => {
    sp.clavado = cancion(1); sp.suena = cancion(6);
    assert.equal((await mus.estado(1)).titulo, "Canción 6");
    sp.sinCola = true; mus = nueva();
    assert.equal((await mus.estado(1)).titulo, "Canción 1");
  });
  test("la que va atrasada es la cola: vale /me/player", async () => {
    await mus.estado(1); ahora += 10000;
    sp.clavado = cancion(7);                         // el player ya ha cambiado; la cola sigue en la 1
    assert.equal((await mus.estado(1)).titulo, "Canción 7");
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
});
