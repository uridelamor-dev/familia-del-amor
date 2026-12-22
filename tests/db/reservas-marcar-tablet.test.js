// Marcar reservas desde la tablet, contra una base de verdad.
import { test, describe, before, after } from "node:test";
import assert from "node:assert/strict";
import { conEsquema, disponible, motivoSalto } from "../helpers/pgtmp.js";
import { SALA_SCHEMA } from "../../src/modules/reservas/sala.js";
import { leerMarca, marcarReserva } from "../../src/modules/reservas/marcar-tablet.js";

test("qué se acepta de la tablet", () => {
  assert.deepEqual(leerMarca({ accion: "vino", personas: 50 }), { estado: "llegada", personas: null });
  assert.deepEqual(leerMarca({ accion: "pax", personas: 7 }), { estado: "llegada", personas: 7 });
  assert.equal(leerMarca({ accion: "no_vino" }).estado, "no_presentada");
  for (const mala of [{}, { accion: "constructor" }, { accion: "pax" }, { accion: "pax", personas: 0 }, { accion: "pax", personas: 100 }, { accion: "pax", personas: "4" }, { accion: "pax", personas: 2.5 }])
    assert.ok(leerMarca(mala).error, JSON.stringify(mala));
});

const HAY_BD = await disponible();
describe("marcar en la base", { skip: HAY_BD ? false : motivoSalto() }, () => {
  let db, id; const DIA = "2026-12-22", T = 1e12;
  const marcar = (x, o = {}) => marcarReserva(db.get, { id, locales: ["Blanes", "Cooperativa"], dia: DIA, marca: leerMarca(x), autor: "Tablet: Barra", ahora: T, ...o });
  before(async () => {
    db = await conEsquema();
    await db.run(`CREATE TABLE reservas (id SERIAL PRIMARY KEY, local TEXT, personas INTEGER, dia TEXT, hora TEXT, telefono TEXT, nombre_reserva TEXT, creado_en TEXT)`);
    for (let i = 0; i < 2; i++) for (const s of SALA_SCHEMA.split(";").filter((q) => q.trim())) await db.run(s);
    id = (await db.get(`INSERT INTO reservas (local,personas,dia,hora,telefono,nombre_reserva,creado_en) VALUES ('Blanes',4,?,'21:00','600','Ana','x') RETURNING id`, [DIA])).id;
  });
  after(async () => { if (db) await db.fin(); });

  test("son otros: cambia el número, queda como llegada y el historial guarda cuántos iban a ser", async () => {
    assert.deepEqual(await marcar({ accion: "pax", personas: 6 }), { id, personas: 6, estado_sala: "llegada" });
    const f = await db.get(`SELECT * FROM reservas WHERE id = ?`, [id]);
    assert.equal(Number(f.sala_en), T); assert.equal(f.version_sala, 1);
    const h = await db.get(`SELECT * FROM reservas_sala_historial`);
    assert.deepEqual([h.autor, h.antes.personas, h.antes.estado_sala, h.despues.personas, h.despues.estado_sala], ["Tablet: Barra", 4, "prevista", 6, "llegada"]);
  });
  test("no han venido no toca cuántos eran; quitar la marca la deja prevista", async () => {
    assert.deepEqual(await marcar({ accion: "no_vino" }), { id, personas: 6, estado_sala: "no_presentada" });
    assert.equal((await marcar({ accion: "quitar" })).estado_sala, "prevista");
    assert.equal((await db.get(`SELECT sala_en FROM reservas WHERE id = ?`, [id])).sala_en, null);
  });
  test("ni de otro local ni de otro día, y entonces no queda rastro", async () => {
    const n = (await db.get(`SELECT count(*)::int n FROM reservas_sala_historial`)).n;
    assert.equal(await marcar({ accion: "vino" }, { locales: ["Lloret"] }), undefined);
    assert.equal(await marcar({ accion: "vino" }, { dia: "2026-12-23" }), undefined);
    assert.equal((await db.get(`SELECT count(*)::int n FROM reservas_sala_historial`)).n, n);
  });
});
