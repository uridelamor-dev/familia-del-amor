// Las fotos al fichar, contra una base de verdad.
import { test, describe, before, after } from "node:test";
import assert from "node:assert/strict";
import { conEsquema, disponible, motivoSalto } from "../helpers/pgtmp.js";
import { ensureSchemaFichajes } from "../../src/modules/fichajes/schema.js";
import { ensureSchemaHorarios } from "../../src/modules/horarios/schema.js";
import { crearFotos, DIAS_FOTO } from "../../src/modules/fichajes/fotos.js";

const HAY_BD = await disponible(), DIA = 86400000, T0 = Date.UTC(2026, 11, 22, 9);
const jpeg = (n = 3000) => { const b = Buffer.alloc(n, 7); b.set([0xff, 0xd8, 0xff]); b.set([0xff, 0xd9], n - 2); return b; };
const FOTO = jpeg().toString("base64");

describe("foto al fichar", { skip: HAY_BD ? false : motivoSalto() }, () => {
  let db, fotos, ahora = T0; const auditado = [], tablet = { id: 1, local: "Blanes" };
  const evento = async (clave, x = {}) => (await db.get(
    `INSERT INTO fic_eventos (worker_id, local, tipo, ocurrido_en, epoch_ms, dia_negocio, minuto_local, dispositivo_id, idempotencia_key, creado_en)
     VALUES (5,'Blanes',?,'x',?,'2026-12-22',600,?,?,'x') RETURNING id`, [x.tipo || "entrada", x.ms ?? T0, x.disp ?? 1, clave])).id;
  before(async () => {
    db = await conEsquema();
    await db.run(`CREATE TABLE IF NOT EXISTS users (id SERIAL PRIMARY KEY, username TEXT, rol TEXT, nombre TEXT, local TEXT)`);
    await ensureSchemaHorarios(db); await ensureSchemaFichajes(db);
    await ensureSchemaFichajes(db); // dos arranques seguidos
    fotos = crearFotos({ dbGet: db.get, dbAll: db.all, dbRun: db.run, auditar: async (...a) => auditado.push(a), ahora: () => ahora });
  });
  after(async () => { if (db) await db.fin(); });

  test("viene apagada, y apagada no guarda nada", async () => {
    await evento("a");
    assert.equal(await fotos.activa("Blanes"), false);
    assert.equal((await fotos.guardar(tablet, { clienteId: "a", foto: FOTO })).http, 410);
    assert.equal((await fotos.estado("Blanes")).guardadas, 0);
  });
  test("encendida solo en su local, y queda apuntado quién la enciende", async () => {
    await fotos.cambiar("Blanes", true, "uriel");
    assert.equal(await fotos.activa("Blanes"), true);
    assert.equal(await fotos.activa("Lloret"), false);
    assert.equal(auditado.at(-1)[2], "foto_fichaje_encendida");
  });
  test("se guarda una vez, se lee igual y queda apuntado quién la mira", async () => {
    const id = Number((await db.get(`SELECT id FROM fic_eventos WHERE idempotencia_key='a'`)).id);
    assert.equal((await fotos.guardar(tablet, { clienteId: "a", foto: FOTO })).http, 200);
    assert.equal((await fotos.guardar(tablet, { clienteId: "a", foto: jpeg(4000).toString("base64") })).http, 200);
    assert.deepEqual(await fotos.leer(id, { puede: () => true, autor: "nerea" }), jpeg());
    assert.deepEqual(auditado.at(-1).slice(0, 4), ["evento", id, "ver_foto", "nerea"]);
    const n = auditado.length;
    assert.equal(await fotos.leer(id, { puede: () => false, autor: "x" }), null);
    assert.equal(auditado.length, n);
    assert.deepEqual([...await fotos.conFoto([id, 999])], [id]);
  });
  test("404 si el fichaje no ha llegado; no vale otra tablet, un descanso, uno viejo ni uno anulado", async () => {
    const pon = async (clienteId) => (await fotos.guardar(tablet, { clienteId, foto: FOTO })).http;
    assert.equal(await pon("nada"), 404);
    await evento("otra", { disp: 2 }); assert.equal(await pon("otra"), 410);
    await evento("pausa", { tipo: "pausa_inicio" }); assert.equal(await pon("pausa"), 410);
    await evento("vieja", { ms: T0 - 4 * DIA }); assert.equal(await pon("vieja"), 410);
    const id = await evento("anulada"); await db.run(`UPDATE fic_eventos SET anulado_por = 1 WHERE id = ?`, [id]);
    assert.equal(await pon("anulada"), 410);
    assert.equal((await fotos.guardar(tablet, { clienteId: "a", foto: "hola" })).http, 400);
  });
  test("«No soy yo» la borra y el fichaje sigue", async () => {
    const id = await evento("yo"); await fotos.guardar(tablet, { clienteId: "yo", foto: FOTO });
    await fotos.olvidar([id]);
    assert.equal((await fotos.conFoto([id])).size, 0);
    assert.ok(await db.get(`SELECT id FROM fic_eventos WHERE id = ?`, [id]));
  });
  test("a los 30 días no se ve, y la limpieza la borra sin tocar fichajes", async () => {
    const id = Number((await db.get(`SELECT id FROM fic_eventos WHERE idempotencia_key='a'`)).id);
    const antes = (await db.get(`SELECT count(*)::int n FROM fic_eventos`)).n;
    ahora = T0 + DIAS_FOTO * DIA; await fotos.limpiar();
    assert.equal((await fotos.conFoto([id])).size, 1, "el día 30 justo todavía está");
    ahora++;
    assert.equal(await fotos.leer(id, { puede: () => true, autor: "x" }), null);
    await fotos.limpiar();
    assert.equal((await db.get(`SELECT count(*)::int n FROM fic_fotos`)).n, 0);
    assert.equal((await db.get(`SELECT count(*)::int n FROM fic_eventos`)).n, antes);
  });
});
