// Los accesos salen de uno en uno: contra una base de verdad.
import { test, describe, before, after, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { conEsquema, disponible, motivoSalto } from "../helpers/pgtmp.js";
import { COLA_ACCESOS_SCHEMA, crearColaAccesos, esperaAcceso } from "../../src/modules/usuarios/cola-accesos.js";

describe("cola de accesos por WhatsApp", { skip: (await disponible()) ? false : motivoSalto() }, () => {
  let db, cola, salen, listo, datos, falla, apuntados;
  before(async () => { db = await conEsquema(); await db.raw(COLA_ACCESOS_SCHEMA); await db.raw(COLA_ACCESOS_SCHEMA); });
  after(() => db?.fin());
  beforeEach(async () => {
    await db.raw("DELETE FROM accesos_cola"); salen = []; listo = true; falla = false; apuntados = []; datos = async (id) => ({ telefono: "60000000" + id, texto: "clave-secreta-" + id });
    cola = crearColaAccesos({ pool: { query: db.raw }, listo: () => listo, datos: (id) => datos(id), azar: () => 0.5, apuntar: async (r) => apuntados.push(r.worker_id),
      enviar: async (tel) => { if (falla) throw Error("clave-secreta"); salen.push(tel); } });
  });
  const pasa = () => db.raw("UPDATE accesos_cola SET desde = NOW() - INTERVAL '1 second' WHERE estado = 'espera'");
  test("uno, y el siguiente espera su rato; en orden y sin repetir a nadie", async () => {
    assert.deepEqual([await cola.poner(1, "n"), await cola.poner(2, "n"), await cola.poner(1, "n"), await cola.poner(3, "n")], [0, 1, 0, 2]);
    await cola.procesar(); await cola.procesar(); await cola.procesar();
    assert.deepEqual(salen, ["600000001"]);
    const { rows: [r] } = await db.raw("SELECT EXTRACT(EPOCH FROM desde - NOW())::int AS s FROM accesos_cola WHERE worker_id = 2"); assert.ok(r.s > 100 && r.s <= 120, r.s);
    await pasa(); await cola.procesar(); await cola.procesar(); await pasa(); await cola.procesar(); await pasa(); await cola.procesar();
    assert.deepEqual(salen, ["600000001", "600000002", "600000003"]); assert.deepEqual(apuntados, [1, 2, 3]);
    assert.equal((await cola.ultimo(3)).estado, "enviado"); assert.equal(await cola.ultimo(9), null);
  });
  test("quien se añade justo después de un envío también espera", async () => {
    await cola.poner(1, "n"); await cola.procesar(); await cola.poner(2, "n"); await cola.procesar();
    assert.deepEqual(salen, ["600000001"]);
  });
  test("sin WhatsApp se queda esperando", async () => { listo = false; await cola.poner(1, "n"); await cola.procesar(); assert.equal((await cola.ultimo(1)).estado, "espera"); });
  test("un fallo al enviar queda para revisar, no se repite solo, y nada guarda la contraseña", async () => {
    falla = true; await cola.poner(1, "n"); await cola.procesar(); falla = false; await cola.procesar();
    assert.equal((await cola.ultimo(1)).estado, "revisar"); assert.deepEqual(salen, []);
    assert.ok(!JSON.stringify((await db.raw("SELECT * FROM accesos_cola")).rows).includes("clave-secreta"));
  });
  test("si ya eligió su contraseña o está de baja no sale, y no hace esperar al siguiente", async () => {
    const antes = datos; datos = async (id) => id === 1 ? { motivo: "Está de baja" } : antes(id);
    await cola.poner(1, "n"); await cola.poner(2, "n"); await cola.procesar(); await cola.procesar();
    assert.equal((await cola.ultimo(1)).motivo, "Está de baja"); assert.deepEqual(salen, ["600000002"]);
  });
  test("cortado a medias (se reinicia): a revisar, nunca otra vez", async () => {
    await cola.poner(1, "n"); await db.raw("UPDATE accesos_cola SET estado='enviando', intento_en=NOW()-INTERVAL '10 minutes'");
    await cola.procesar(); assert.equal((await cola.ultimo(1)).estado, "revisar"); assert.deepEqual(salen, []);
  });
  test("entre minuto y medio y dos y medio; el botón nunca envía directo", () => {
    assert.equal(esperaAcceso(() => 0), 90); assert.equal(esperaAcceso(() => 1), 150);
    const s = readFileSync(new URL("../../server.js", import.meta.url), "utf8"), i = s.indexOf('app.post("/api/users/:id/enviar-acceso"');
    assert.doesNotMatch(s.slice(i, s.indexOf("\n});", i)), /sendMensajeLibre/);
  });
});
