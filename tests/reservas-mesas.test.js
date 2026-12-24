// Leer de Ágora las cuentas abiertas y cobradas, y ordenarlas para una reserva.
import test from "node:test";
import assert from "node:assert/strict";
import { leerAbiertas, leerCobradas, listaParaReserva, horaAgora, momentoReserva, resumenConsumo, nombreMesa, crearMesas, platos } from "../src/modules/reservas/mesas.js";
import { resumenDelDia } from "../src/modules/reservas/kiosco.js";

const maestro = { SaleCenters: [{ Id: 1, Name: "Sala" }, { Id: 2, Name: "Barra" }, { Id: 3, Name: "Para llevar", StartTakeOutOrder: true }] };
const DIA = "2026-12-26";
const tk = (id, mesa, hora, total = 10, x = {}) => ({ GlobalId: id, SaleCenter: { Id: 1, Location: mesa }, Date: `${DIA}T${hora}:00`, Totals: { GrossAmount: total }, ...x });
const fac = (n, items, hora, x = {}) => ({ Serie: "T", Number: n, Date: `${DIA}T${hora}:00`, InvoiceItems: items, Totals: { GrossAmount: items.reduce((s, i) => s + i.Totals.GrossAmount, 0) }, ...x });

test("abiertas: fuera anuladas, repetidas, para llevar y sin sitio", () => {
  const l = leerAbiertas({ Tickets: [tk("a", "12", "21:04"), tk("a", "12", "21:04"), tk("b", "3", "20:00", 5, { Status: "Cancelled" }), tk("c", "", "20:00"), tk("d", "1", "20:00", 5, { SaleCenter: { Id: 3, Location: "1" } })] }, maestro);
  assert.deepEqual(l, [{ id: "a", mesa: "12", centro: "Sala", abierta: `${DIA}T21:04`, importe: 1000, detalle: [] }]);
  assert.equal(leerAbiertas({ Otro: 1 }), null);
});
test("cobradas: suma la cuenta partida, resta la devolución y marca lo que no está claro", () => {
  const l = leerCobradas({ Invoices: [fac(1, [tk("a", "12", "21:04", 40)], "22:30"), fac(2, [tk("a", "12", "21:04", 24.2)], "22:31"), fac(3, [tk("b", "5", "20:00", 30)], "21:00"),
    { Serie: "D", Number: 1, RelatedInvoice: { Serie: "T", Number: 3 }, Totals: { GrossAmount: -10 }, InvoiceItems: [] },
    fac(4, [tk("c", "6", "20:00", 10), tk("d", "7", "20:00", 12)], "21:00"), fac(5, [tk("e", "8", "20:00", 9, { LoyaltyProgram: { MemberId: "x" } })], "21:10")] }, maestro);
  const de = (id) => l.find((x) => x.id === id);
  assert.deepEqual([de("a").importe, de("a").partes, de("a").abierta, de("a").cobrada], [6420, 2, `${DIA}T21:04`, `${DIA}T22:31`]);
  assert.deepEqual([de("b").importe, de("b").devuelto], [2000, true]);
  assert.equal(de("c").varias, true); assert.equal(de("e").enCaja, true); assert.equal(de("e").varias, false);
});
test("la más cercana a la hora de la reserva va la primera; las de otra reserva no salen", () => {
  const abiertas = leerAbiertas([tk("a", "4", "20:15"), tk("b", "12", "21:04"), tk("c", "9", "21:02")], maestro);
  const cobradas = leerCobradas([fac(1, [tk("z", "3", "20:50", 64.2)], "22:10"), fac(2, [tk("y", "2", "13:00", 20)], "14:00")], maestro);
  const l = listaParaReserva({ abiertas, cobradas, reserva: { dia: DIA, hora: "21:00" }, ocupadas: new Set(["c"]) });
  assert.deepEqual(l.abiertas.map((x) => [x.mesa, x.cerca, x.desde]), [["12", true, "21:04"], ["4", false, "20:15"]]);
  assert.equal(l.masCobradas, 0);
  assert.deepEqual(l.cobradas, [{ id: "z", mesa: "3", zona: "", desde: "20:50", hasta: "22:10", importe: 6420 }]);
});
test("lo cobrado al llegar la reserva es de otros; en Blanes se dice la sala y no salen cien", () => {
  const c = (id, cobrada, centro = "TAPETA", abierta = null) => ({ id, mesa: "5", centro, abierta: abierta && `${DIA}T${abierta}`, cobrada: `${DIA}T${cobrada}`, importe: 500 });
  const l = listaParaReserva({ cobradas: [c("a", "21:05"), c("b", "22:10", "COOPERATIVA"), c("c", "23:00", "TAPETA", "21:02"), c("d", "21:40")], reserva: { dia: DIA, hora: "21:00" }, max: 2 });
  assert.deepEqual(l.cobradas.map((x) => [x.id, x.zona]), [["c", "TAPETA"], ["d", "TAPETA"]]); assert.equal(l.masCobradas, 1);
});
test("la hora de apertura sale de las líneas; la jornada no vale, y la mesa de anulaciones no es una mesa", () => {
  const l = leerAbiertas([{ GlobalId: "a", BusinessDay: `${DIA}T00:00:00`, SaleCenter: { Id: 1, Location: "2" }, Lines: [{ CreationDate: `${DIA}T21:20:00` }, { CreationDate: `${DIA}T21:03:00` }] },
    { GlobalId: "b", BusinessDay: DIA, SaleCenter: { Id: 1, Location: "3" } }, { GlobalId: "c", SaleCenter: { Id: 1, Location: "Cancelaciones superv" } }], maestro);
  assert.deepEqual(l.map((x) => [x.mesa, x.abierta]), [["2", `${DIA}T21:03`], ["3", null]]);
});
test("qué tomaron: junto por producto, sin lo anulado y sumando las partes de una cuenta partida", () => {
  const ln = (n, q, t) => ({ ProductName: n, Quantity: q, TotalAmount: t });
  assert.deepEqual(platos([ln("Bravas", 1, 6.5), ln("Caña", 2, 5), ln("Bravas", 2, 13), ln("Vino", 1, 18), ln("Vino", -1, -18), { Quantity: 1 }]), [{ n: "Bravas", q: 3, t: 1950 }, { n: "Caña", q: 2, t: 500 }]);
  const l = leerCobradas([fac(1, [tk("a", "1", "21:00", 6.5, { Lines: [ln("Bravas", 1, 6.5)] })], "22:00"), fac(2, [tk("a", "1", "21:00", 6.5, { Lines: [ln("Bravas", 1, 6.5)] })], "22:01")], maestro);
  assert.deepEqual(l[0].detalle, [{ n: "Bravas", q: 2, t: 1300 }]);
});
test("sin horas no se inventa cuál está cerca", () => {
  const l = listaParaReserva({ abiertas: [{ id: "a", mesa: "1", centro: "Sala", abierta: null }], reserva: { dia: DIA, hora: "21:00" } });
  assert.deepEqual([l.abiertas[0].cerca, l.abiertas[0].desde], [false, null]);
});
test("la hora: sin huso es la de Madrid; con huso se convierte; pasada la medianoche es el mismo día", () => {
  assert.equal(horaAgora("2026-12-26T21:04:33.12"), "2026-12-26T21:04");
  assert.equal(horaAgora("2026-12-26T20:04:33Z"), "2026-12-26T21:04");
  assert.equal(horaAgora("ayer"), null);
  assert.equal(momentoReserva(DIA, "00:30") - momentoReserva(DIA, "23:30"), 60);
});
test("nombres de mesa", () => assert.deepEqual(["12", "T3", "Barra 3", "7B"].map(nombreMesa), ["Mesa 12", "Mesa T3", "Barra 3", "Mesa 7B"]));
test("el gasto solo cuenta lo ya cobrado", () => assert.deepEqual(resumenConsumo([{ estado: "cobrada", importe_centimos: 6000, personas: 3 }, { estado: "cobrada", importe_centimos: "4000", personas: 2 }, { estado: "abierta", importe_centimos: 900, personas: 9 }]),
  { visitas: 2, total: 10000, media: 5000, porPersona: 2000 }));

test("se enciende solo: sin clave o con el TPV caído no pregunta la mesa", async () => {
  let va = true;
  const m = crearMesas({ dbGet: null, dbAll: null, dbRun: null, barras: (l) => [l], configs: async () => [{ local: "Blanes", host: "https://a.example", token: "t" }, { local: "Can Mateu", host: "https://b.example", token: "" }],
    fetchFn: async (u) => { if (!va) throw new Error("x"); return { ok: true, json: async () => (u.includes("master") ? maestro : { Tickets: [] }) }; } });
  assert.equal(await m.disponible("Can Mateu"), false);
  assert.equal(await m.disponible("Lloret"), false);
  assert.equal(await m.disponible("Blanes"), false, "la primera vez no espera al TPV");
  assert.equal(await m.disponible("Blanes", { esperar: true }), true);
  va = false;
  const n = crearMesas({ barras: (l) => [l], configs: async () => [{ local: "Blanes", host: "https://a.example", token: "t" }], fetchFn: async () => { throw new Error("x"); } });
  assert.equal(await n.disponible("Blanes", { esperar: true }), false);
});
test("en la tablet: «falta la mesa» aguanta y no le quita el sitio a las que vienen; unida se va a los 5 minutos", () => {
  const T = 1e12, r = (id, o) => ({ id, hora: "13:00", personas: 2, nombre: "N" + id, estado: "prevista", ...o });
  const vieja = T - 6 * 60000;
  const d = resumenDelDia([r(1, { estado: "llegada", marcadaMs: vieja, faltaMesa: true }), r(2, { estado: "llegada", marcadaMs: vieja, mesa: "Mesa 4" }), r(3, { hora: "21:00" }), r(4, { hora: "21:30" })], { ahora: "16:00", ahoraMs: T, max: 1 });
  assert.deepEqual(d.lista.map((x) => [x.id, x.faltaMesa]), [[1, true], [3, false]]);
  assert.equal(d.mas, 1);
  assert.equal(resumenDelDia([r(5, { estado: "prevista", faltaMesa: true, hora: "21:00" })], { ahora: "20:00", ahoraMs: T }).lista[0].faltaMesa, false);
});

test("en la tablet: a las tres horas se va TODO, con mesa, sin mesa o sin marcar", () => {
  const T = 1e12, r = (id, o) => ({ id, hora: "14:00", personas: 2, nombre: "N" + id, ...o });
  const dia = [r(1, { estado: "prevista" }), r(2, { estado: "llegada", marcadaMs: T - 9e6, faltaMesa: true }),
    r(3, { estado: "llegada", marcadaMs: T - 1000, mesa: "Mesa 4" }), r(4, { estado: "no_presentada", marcadaMs: T - 1000 }), r(5, { estado: "prevista", hora: "21:00" })];
  const ids = (ahora) => resumenDelDia(dia, { ahora, ahoraMs: T }).lista.map((x) => x.id);
  assert.deepEqual(ids("17:00"), [1, 2, 3, 4, 5]);
  assert.deepEqual(ids("17:01"), [5]);
});
