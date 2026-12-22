import { test, describe, before, after } from "node:test";
import assert from "node:assert/strict";
import { conEsquema, disponible, motivoSalto } from "../helpers/pgtmp.js";
import { ensureSchemaFichajes } from "../../src/modules/fichajes/schema.js";
import { ensureSchemaHorarios } from "../../src/modules/horarios/schema.js";
import { crearOtraPersona } from "../../src/modules/fichajes/otra-persona.js";
import { crearFotos } from "../../src/modules/fichajes/fotos.js";

const HAY_BD = await disponible();
describe("marcar que fichó otra persona", { skip: HAY_BD ? false : motivoSalto() }, () => {
  let db, otra; const auditado = [], base = { autor: "nerea", puede: () => true, valeFicho: async (id) => id === 2 };
  const evento = async (dia, tipo = "entrada") => Number((await db.get(`INSERT INTO fic_eventos (worker_id, local, tipo, ocurrido_en, epoch_ms, dia_negocio, minuto_local, creado_en)
    VALUES (1,'Blanes',?,'x',1,?,600,'x') RETURNING id`, [tipo, dia])).id);
  before(async () => {
    db = await conEsquema();
    await db.run(`CREATE TABLE IF NOT EXISTS users (id SERIAL PRIMARY KEY, username TEXT, rol TEXT, nombre TEXT, local TEXT)`);
    await db.run(`INSERT INTO users (nombre) VALUES ('Ana'),('Berta')`);
    await ensureSchemaHorarios(db); await ensureSchemaFichajes(db); await ensureSchemaFichajes(db);
    otra = crearOtraPersona({ dbGet: db.get, dbAll: db.all, dbRun: db.run, auditar: async (...a) => auditado.push(a) });
  });
  after(async () => { if (db) await db.fin(); });

  test("llegada y salida del mismo día cuentan como un día, y cada año por separado", async () => {
    const a = await evento("2026-12-21"), b = await evento("2026-12-21", "salida"), c = await evento("2027-01-02");
    assert.equal((await otra.marcar({ ...base, eventoId: a, fichoId: 2, nota: " x " })).dias, 1);
    assert.equal((await otra.marcar({ ...base, eventoId: b })).dias, 1);
    assert.equal((await otra.marcar({ ...base, eventoId: c })).dias, 1);
    assert.equal(await otra.diasDe(1, "2026"), 1);
    const l = await otra.delAnio(["Blanes"], "2026");
    assert.equal(l.length, 2); assert.equal(l.at(-1).ficho, "Berta"); assert.equal(l.at(-1).nota, "x");
    assert.equal((await otra.entre([1], "2026-12-21", "2026-12-21")).length, 2);
  });
  test("no se marca dos veces, ni un descanso, ni uno anulado, ni con alguien de fuera", async () => {
    const e = await evento("2026-12-22");
    assert.equal((await otra.marcar({ ...base, eventoId: e, fichoId: 9 })).http, 400);
    assert.equal((await otra.marcar({ ...base, eventoId: e, fichoId: 1 })).http, 400);
    assert.equal((await otra.marcar({ ...base, eventoId: e, puede: () => false })).http, 404);
    assert.equal((await otra.marcar({ ...base, eventoId: e })).http, 200);
    assert.equal((await otra.marcar({ ...base, eventoId: e })).http, 409);
    assert.equal((await otra.marcar({ ...base, eventoId: await evento("2026-12-22", "pausa_inicio") })).http, 409);
    const an = await evento("2026-12-23"); await db.run(`UPDATE fic_eventos SET anulado_por = 1 WHERE id = ?`, [an]);
    assert.equal((await otra.marcar({ ...base, eventoId: an })).http, 409);
  });
  test("quitar la marca no la borra, y se puede volver a marcar", async () => {
    const m = (await otra.entre([1], "2026-12-22", "2026-12-22"))[0];
    assert.equal((await otra.quitar(m.id, base)).http, 200);
    assert.equal((await otra.quitar(m.id, base)).http, 404);
    assert.equal((await db.get(`SELECT quitado_por FROM fic_otra_persona WHERE id = ?`, [m.id])).quitado_por, "nerea");
    assert.equal((await otra.marcar({ ...base, eventoId: m.evento_id })).http, 200);
    assert.ok(auditado.some((a) => a[2] === "otra_persona_quitar"));
  });
  test("borrar las fotos no borra las marcas", async () => {
    const antes = await otra.diasDe(1, "2026");
    const f = crearFotos({ dbGet: db.get, dbAll: db.all, dbRun: db.run, auditar: async () => {}, ahora: () => Date.now() * 2 });
    await f.limpiar();
    assert.equal(await otra.diasDe(1, "2026"), antes);
  });
});
