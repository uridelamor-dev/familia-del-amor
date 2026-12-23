// Unir la reserva con su cuenta de Ágora, seguirla hasta el cobro y dar los puntos UNA vez, contra una base de verdad.
import { test, describe, before, after, beforeEach } from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";
import { conEsquema, disponible, motivoSalto } from "../helpers/pgtmp.js";
import { SALA_SCHEMA } from "../../src/modules/reservas/sala.js";
import { MESAS_SCHEMA, crearMesas, PUNTOS_TRAS_MS } from "../../src/modules/reservas/mesas.js";
import { crearPuntosReserva } from "../../src/modules/fidelizacion/puntos-reserva.js";
import { ensureSchemaFidelizacion } from "../../src/modules/fidelizacion/schema.js";
import { normalizarEntrada } from "../../src/modules/promos/promos.js";
import { ensureSchemaPromos } from "../../src/modules/promos/schema.js";

const DIA = "2026-12-26", L = "La Tapeta - Blanes", hash = (t) => crypto.createHash("sha256").update(String(t)).digest("hex");
const T9 = (c) => `RIGHT(regexp_replace(${c}, '[^0-9]', '', 'g'), 9) = RIGHT(regexp_replace(?, '[^0-9]', '', 'g'), 9)`;
const item = (id, mesa, total) => ({ GlobalId: id, SaleCenter: { Id: 1, Location: mesa }, Date: `${DIA}T21:04:00`, Totals: { GrossAmount: total } });
const fac = (n, it) => ({ GlobalId: "F" + n, Serie: "T", Number: n, DocumentType: "StandardInvoice", Date: `${DIA}T22:30:00`, InvoiceItems: [it], Payments: [{ Amount: it.Totals.GrossAmount, PaidAmount: it.Totals.GrossAmount, ChangeAmount: 0 }], Totals: { GrossAmount: it.Totals.GrossAmount } });

const HAY_BD = await disponible();
describe("la reserva y su mesa", { skip: HAY_BD ? false : motivoSalto() }, () => {
  let db, T, abiertas, facturas, m, r1, r2;
  const reserva = (id) => db.get(`SELECT id, local, dia, hora FROM reservas WHERE id = ?`, [id]);
  const cuenta = (id) => db.get(`SELECT * FROM reserva_cuentas WHERE reserva_id = ?`, [id]);
  const unir = async (id, c) => m.unir(await reserva(id), c, { hoy: DIA, autor: "Tablet: Barra" });
  const pasada = () => { T += 60000; return m.pasada(DIA); };
  const puntos = () => db.get(`SELECT COALESCE(SUM(unidades) FILTER (WHERE concepto='puntos'),0)::int p, COUNT(*) FILTER (WHERE concepto='visita')::int v FROM fid_movimientos`);
  before(async () => {
    db = await conEsquema();
    await db.run(`CREATE TABLE reservas (id SERIAL PRIMARY KEY, local TEXT, personas INTEGER, dia TEXT, hora TEXT, telefono TEXT, nombre_reserva TEXT, creado_en TEXT)`);
    for (let i = 0; i < 2; i++) for (const s of (SALA_SCHEMA + MESAS_SCHEMA).split(";").filter((q) => q.trim())) await db.run(s);
    await ensureSchemaPromos(db); await ensureSchemaFidelizacion(db);
    await db.run(`INSERT INTO fid_integraciones (local, token_hash, activo, creado_en, workplace_confirmado_en) VALUES (?, 'h', TRUE, 'x', 'x')`, [L]);
  });
  after(async () => { if (db) await db.fin(); });
  beforeEach(async () => {
    for (const t of ["reserva_cuentas", "reservas", "reservas_sala_historial", "fid_movimientos", "fid_facturas", "pro_qr"]) await db.run(`DELETE FROM ${t}`);
    const alta = async (tel) => (await db.get(`INSERT INTO reservas (local,personas,dia,hora,telefono,nombre_reserva,creado_en,estado_sala) VALUES (?,4,?,'21:00',?,'Ana','x','llegada') RETURNING id`, [L, DIA, tel])).id;
    r1 = await alta("+34 600 111 222"); r2 = await alta("600333444");
    T = Date.parse(DIA + "T20:00:00Z"); abiertas = [item("a", "12", 30), item("b", "7", 20)]; facturas = [];
    const regla = { id: 1, version: 1, ambito: "global", local: null, activa: true, puntos_por_euro: 1, redondeo: "floor", puntos_necesarios: 100, descuento_euros: 5, consumo_minimo: 30, caducidad_meses: 6, max_rewards_factura: 1, vigente_desde: "2026-01-01T00:00:00Z", vigente_hasta: null, reward_id: "fid:R1" };
    const darPuntos = crearPuntosReserva({ dbGet: db.get, dbAll: db.all, dbRun: db.run, hash, normalizar: normalizarEntrada, idemV: "fid:v1", matchTel: T9, cifrar: () => null, ahoraIso: () => new Date(T).toISOString(),
      interruptores: async () => ({ sombra: true, conceder: true, ofrecer: true, consumir: true }), promociones: async () => ({}), regla: async () => regla,
      transaccion: async (f) => { await db.run("BEGIN"); try { const x = await f(db); await db.run("COMMIT"); return x; } catch (e) { await db.run("ROLLBACK"); throw e; } } });
    m = crearMesas({ dbGet: db.get, dbAll: db.all, dbRun: db.run, barras: (l) => [l], configs: async () => [{ local: L, host: "https://a.example", token: "t" }], darPuntos, ahora: () => T,
      fetchFn: async (u) => ({ ok: true, json: async () => (u.includes("master") ? {} : u.includes("/tickets/") ? { Tickets: abiertas } : { Invoices: facturas }) }) });
  });
  const carne = (en = "2026-12-01T10:00:00Z") => db.run(`INSERT INTO pro_qr (clase, token, codigo, telefono, nombre, usos_max, creado_en) VALUES ('carnet','TOKENDEANA0000000001','12345678','600111222','Ana',0,?)`, [en]);
  const cobrar = async () => { abiertas = abiertas.slice(1); facturas = [fac(1, item("a", "12", 64.2))]; await pasada(); };

  test("abierta: coge el importe final al cobrarse; sin tarjeta queda el gasto y ni un punto", async () => {
    assert.deepEqual(await unir(r1, "a"), { mesa: "Mesa 12" });
    assert.equal((await db.get(`SELECT mesa FROM reservas WHERE id = ?`, [r1])).mesa, "Mesa 12");
    assert.equal((await db.get(`SELECT COUNT(*)::int n FROM reservas_sala_historial`)).n, 1);
    await cobrar();
    let c = await cuenta(r1);
    assert.deepEqual([c.estado, Number(c.importe_centimos), c.estimado, c.factura, c.puntos], ["cobrada", 6420, false, "T-1", null]);
    T += PUNTOS_TRAS_MS; await pasada(); c = await cuenta(r1);
    assert.equal(c.puntos, "sin_tarjeta"); assert.deepEqual(await puntos(), { p: 0, v: 0 });
  });
  test("con tarjeta: media hora después, los puntos y la visita, y una sola vez", async () => {
    await carne(); await unir(r1, "a"); await cobrar();
    assert.deepEqual(await puntos(), { p: 0, v: 0 });
    T += PUNTOS_TRAS_MS; await pasada(); await pasada();
    assert.equal((await cuenta(r1)).puntos, "dados"); assert.deepEqual(await puntos(), { p: 64, v: 1 });
    await db.run(`UPDATE reserva_cuentas SET puntos = NULL`); await pasada();
    assert.equal((await cuenta(r1)).puntos, "en_caja"); assert.deepEqual(await puntos(), { p: 64, v: 1 });
  });
  test("con los puntos ya dados no se cambia de mesa", async () => {
    await carne(); await unir(r1, "a"); await cobrar(); T += PUNTOS_TRAS_MS; await pasada();
    await assert.rejects(unir(r1, "b"), /no se puede cambiar/);
    assert.equal(await m.soltar(r1), false);
  });
  test("si lo pasaron en caja no se suma otra vez", async () => {
    await carne(); await unir(r1, "a");
    abiertas = []; facturas = [fac(1, { ...item("a", "12", 64.2), LoyaltyProgram: { MemberId: "TOKENDEANA0000000001" } })];
    await pasada(); T += PUNTOS_TRAS_MS; await pasada();
    assert.equal((await cuenta(r1)).puntos, "en_caja"); assert.deepEqual(await puntos(), { p: 0, v: 0 });
  });
  test("una tarjeta hecha después de cenar no suma hacia atrás", async () => {
    await carne("2026-12-26T23:30:00Z"); await unir(r1, "a"); await cobrar(); T += PUNTOS_TRAS_MS; await pasada();
    assert.equal((await cuenta(r1)).puntos, "sin_tarjeta");
  });
  test("una cuenta es de una sola reserva; cancelada o soltada, queda libre", async () => {
    await unir(r1, "a");
    await assert.rejects(unir(r2, "a"), /ya está unida a otra reserva/);
    assert.deepEqual((await m.lista(await reserva(r2), DIA)).abiertas.map((x) => x.mesa), ["7"]);
    assert.equal(await m.soltar(r1), true);
    assert.equal((await db.get(`SELECT mesa FROM reservas WHERE id = ?`, [r1])).mesa, "");
    await unir(r1, "a"); await db.run(`DELETE FROM reservas WHERE id = ?`, [r1]);
    assert.deepEqual(await unir(r2, "a"), { mesa: "Mesa 12" });
  });
  test("ya cobrada: el importe en el acto. Y antes de los puntos se puede cambiar de mesa", async () => {
    facturas = [fac(1, item("z", "3", 40))];
    await unir(r1, "z");
    assert.equal(Number((await cuenta(r1)).importe_centimos), 4000);
    await unir(r1, "b");
    const c = await cuenta(r1); assert.deepEqual([c.mesa, c.estado, c.factura, c.cobrada_ms], ["Mesa 7", "abierta", null, null]);
    await assert.rejects(unir(r1, "no-existe"), /ya no está/);
  });
  test("si Ágora no dice la hora, se apunta cuándo apareció la mesa; lo de antes del arranque queda sin hora", async () => {
    await db.run(`DELETE FROM mesas_vistas`);
    const sin = (id, mesa) => ({ GlobalId: id, SaleCenter: { Id: 1, Location: mesa }, Totals: { GrossAmount: 5 } });
    abiertas = [sin("v", "1")]; await m.vigilar(DIA);
    T += 2 * 60000; abiertas = [sin("v", "1"), sin("n", "2")]; await m.vigilar(DIA); await m.vigilar(DIA);
    const l = (await m.lista(await reserva(r1), DIA)).abiertas;
    assert.deepEqual(l.map((x) => [x.mesa, x.desde, x.cerca]), [["2", "21:02", true], ["1", null, false]]);
  });
  test("lo que tomaron se guarda, y a lo ya enlazado antes de esto se le pone sin tocar los puntos", async () => {
    facturas = [fac(1, { ...item("z", "3", 40), Lines: [{ ProductName: "Paella", Quantity: 2, TotalAmount: 40 }] })];
    await unir(r1, "z"); const D = [{ n: "Paella", q: 2, t: 4000 }];
    assert.deepEqual((await cuenta(r1)).detalle, D);
    await db.run(`UPDATE reserva_cuentas SET detalle = NULL, puntos = 'sin_tarjeta'`); await pasada();
    const c = await cuenta(r1); assert.deepEqual([c.detalle, c.puntos], [D, "sin_tarjeta"]);
  });
  test("no vinieron: ni gasto ni puntos aunque estuviera unida", async () => {
    await carne(); await unir(r1, "a"); await db.run(`UPDATE reservas SET estado_sala='no_presentada' WHERE id=?`, [r1]);
    await cobrar(); T += PUNTOS_TRAS_MS; await pasada();
    assert.equal((await cuenta(r1)).estado, "abierta"); assert.deepEqual(await puntos(), { p: 0, v: 0 });
  });
});
