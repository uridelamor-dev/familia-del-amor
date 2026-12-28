import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import * as R from "../src/modules/inventario/recuento.js";

const HOY = "2026-12-28";
let id = 0;
const linea = (clave, fecha, cantidad, precio, x = {}) => ({ factura_id: x.factura_id ?? ++id, tipo: "factura", fecha, proveedor: "Prov SL", unidad: "caja", dudosa: false, cantidad, precio, precio_leido: precio, importe: cantidad * precio, clave, nombre: clave, de: null, ...x });
const cadaSemana = (clave, cant, precio, x) => ["2026-10-06", "2026-10-13", "2026-10-20", "2026-10-27", "2026-11-03", "2026-11-10", "2026-11-17", "2026-11-24", "2026-12-01", "2026-12-08", "2026-12-15"].map((f) => linea(clave, f, cant, precio, x));

describe("cómo se cuenta, según el nombre de la factura", () => {
  test("lo que trae la caja", () => {
    for (const [n, c] of [["COCACOLA LATA33 C24", 24], ["Agua Veri 1/3  35ud", 35], ["CACAOLAT VIDRE 20cl R30", 30], ["PULEVA 1L C/6", 6], ["BOCATIN 75 GR 65 UD.", 65], ["CROISSANT 40 U. 95 G.", 40], ["PATATA 2000 G/2UND", 2], ["BACALLA JUMBO C/7Kg", null], ["FINGERS 5 KG", null], ["Estrella Damm Barril", null]]) assert.equal(R.cuantosTrae(n), c, n);
  });
  test("comprado por unidades en cajas solo si todas las compras son cajas enteras", () => {
    assert.equal(R.comoContar("Capsulas 150ud", "ud", [1500, 900]).g.v, 150);
    assert.equal(R.comoContar("Flor 10 UNI X3", "ud", [1, 2]), null);
    assert.equal(R.comoContar("Capsulas 150ud", "ud", []), null);
  });
  test("lo que alguien corrige: la grande tiene que ser más que la pequeña", () => {
    assert.deepEqual(R.sanearContar({ g: { n: "piezas", v: 8 }, p: { n: "kilos", v: 1 } }), { g: { n: "piezas", v: 8 }, p: { n: "kilos", v: 1 } });
    assert.equal(R.sanearContar(null), null);
    for (const mal of [{}, { g: { n: "cajas", v: 1 }, p: { n: "sueltas", v: 1 } }, { g: { n: "", v: 2 }, p: { n: "x", v: 1 } }]) assert.equal(R.sanearContar(mal), undefined);
  });
});

test("la lista: lo que más dinero mueve y se compra a menudo; ni alquileres, ni envases, ni un tostador", () => {
  const l = [...cadaSemana("cerveza", 5, 30), ...cadaSemana("agua", 5, 8), linea("jamon", "2026-11-20", 60, 20, { unidad: "kg" }), linea("tostador", "2026-11-20", 2, 400, { unidad: "ud" }), linea("Lloguer local", "2026-12-01", 1, 1000, { unidad: "servicio" }), ...cadaSemana("BARRIL INOX 30L. EURONORMA", 6, 30)];
  const r = R.proponerLista(l, { hoy: HOY });
  assert.deepEqual(r.lista.map((x) => x.clave), ["cerveza", "jamon", "agua"]);
  assert.equal(R.proponerLista(l, { hoy: HOY, cuantos: 1 }).otros.length, 2);
});

describe("la factura del mes y sus albaranes no cuentan dos veces", () => {
  const alb = (f, c) => linea("pan", f, c, 10, { tipo: "albaran", de: 900 });
  const mes = (c) => linea("pan", "2026-11-30", c, 10, { factura_id: 900 });
  test("si suman lo mismo, valen los albaranes, con su día", () => {
    const r = R.entradas([alb("2026-11-05", 4), alb("2026-11-19", 6), mes(10)]);
    assert.deepEqual(r.lineas.map((x) => x.fecha), ["2026-11-05", "2026-11-19"]); assert.equal(r.inciertos.length, 0);
  });
  test("si no cuadran, ese mes no se sabe cuándo entró", () => {
    const r = R.entradas([alb("2026-11-05", 4), mes(10)]);
    assert.deepEqual(r.inciertos, [{ clave: "pan", desde: "2026-11-01", hasta: "2026-11-30" }]);
    const p = [{ id: 1, clave: "pan", unidad: "cajas" }];
    assert.deepEqual(R.queSeHaGastado(p, { corte: "2026-11-20", contado: { 1: 5 } }, { corte: "2026-11-30", contado: { 1: 3 } }, [alb("2026-11-05", 4), mes(10)], { ventas: 1, ventasBase: 1, hoy: "2026-11-30" }), []);
  });
});

describe("qué pedir", () => {
  const compras = cadaSemana("cerveza", 8, 30), p = { id: 1, clave: "cerveza", unidad: "cajas", contar: null, stock_objetivo: 0 };
  test("lo de una semana y un cuarto más, menos lo que hay, en cajas enteras", () => {
    const [r] = R.quePedir([p], { 1: 2 }, compras, { hoy: HOY });
    assert.ok(r.necesario > 8 && r.necesario < 11); assert.equal(r.pedir, Math.ceil(r.necesario - 2 - 0.05));
  });
  test("lo ya pedido se descuenta; con tope a mano manda el tope; sin historia no se inventa", () => {
    assert.equal(R.quePedir([p], { 1: 2 }, compras, { hoy: HOY, pedidos: { 1: 20 } })[0].pedir, 0);
    assert.equal(R.quePedir([{ ...p, stock_objetivo: 20 }], { 1: 2 }, compras, { hoy: HOY })[0].pedir, 18);
    assert.equal(R.quePedir([p], { 1: 2 }, compras.slice(0, 2), { hoy: HOY })[0].pedir, null);
    assert.deepEqual(R.quePedir([p], {}, compras, { hoy: HOY }), []);
  });
  test("las cápsulas se piden por cajas de 150", () => assert.equal(R.redondearPedido(160, { g: { n: "cajas", v: 150 }, p: { n: "sueltas", v: 1 } }, "ud"), 300));
});

describe("qué se ha gastado", () => {
  const compras = cadaSemana("cerveza", 8, 30), p = [{ id: 1, clave: "cerveza", unidad: "cajas" }];
  const ver = (antes, ahora, x = {}) => R.queSeHaGastado(p, { corte: "2026-12-07", contado: { 1: antes } }, { corte: "2026-12-14", contado: { 1: ahora } }, x.lineas || compras, { ventas: 7000, ventasBase: 30000, hoy: "2026-12-14", ...x });
  test("había + entró − hay, comparado con lo que se vende", () => {
    const [f] = ver(5, 1); assert.equal(f.entrado, 8); assert.equal(f.gastado, 12); assert.ok(f.normal > 6 && f.normal < 9);
    assert.equal(R.llamaLaAtencion([f]).length, 1);
    assert.equal(R.llamaLaAtencion(ver(5, 5)).length, 0);
  });
  test("si hay más de lo que puede haber, falta una factura; no se cuenta como gasto", () => assert.equal(ver(1, 20)[0].falta, true));
  test("sin ventas o con una compra ilegible en medio, no se dice qué es normal", () => {
    assert.equal(ver(5, 1, { ventas: null })[0].normal, undefined);
    assert.deepEqual(ver(5, 1, { lineas: [...compras, linea("cerveza", "2026-12-10", 3, 30, { dudosa: true })] }), []);
  });
});

test("contar por la mañana es como quedó anoche, y el del final vale como inventario del mes", () => {
  assert.equal(R.corteDe("2026-12-28", "09:30:00"), "2026-12-27"); assert.equal(R.corteDe("2026-12-28", "23:50:00"), "2026-12-28");
  assert.equal(R.mesQueCierra("2026-12-31"), "2026-12"); assert.equal(R.mesQueCierra("2027-01-02"), "2026-12"); assert.equal(R.mesQueCierra("2026-12-14"), null);
});

describe("la pantalla", () => {
  const js = readFileSync(new URL("../public/panel/recuento.js", import.meta.url), "utf8");
  const trozo = js.slice(js.indexOf("const recN ="), js.indexOf("// ── Lo que aún no ha subido"));
  const f = runInNewContext(trozo + ";({recPalabras,recCantidad,recRaro})", {});
  const c24 = { g: { n: "cajas", v: 1 }, p: { n: "sueltas", v: 0.041667 } }, c150 = { g: { n: "cajas", v: 150 }, p: { n: "sueltas", v: 1 } };
  test("dice las cantidades igual que el servidor", () => {
    for (const [x, c, u] of [[4.25, c24, "cajas"], [1, c24, "cajas"], [0.041667, c24, "cajas"], [0, c24, "cajas"], [463, c150, "unidades"], [2.5, null, "barriles"], [1, null, "barriles"], [1, null, "kilos"], [1, null, "botellas"], [1, null, "docenas"], [0.99999, c24, "cajas"]]) assert.equal(f.recPalabras(x, c, u), R.enPalabras(x, c, u), `${x} ${u}`);
  });
  test("lo tecleado y lo guardado son lo mismo, vuelta incluida", () => {
    for (let s = 0; s < 24; s++) assert.equal(f.recPalabras(f.recCantidad({ g: "3", p: String(s) }, c24), c24, "cajas"), s ? `3 cajas y ${s} ${s === 1 ? "suelta" : "sueltas"}` : "3 cajas");
    assert.equal(f.recCantidad({ g: "", p: "" }, c24), null); assert.equal(f.recCantidad({ g: "2,5", p: "" }, null), 2.5); assert.equal(f.recCantidad({ g: "0", p: "" }, null), 0);
  });
  test("pregunta por un número imposible, igual que el servidor", () => {
    for (const [v, u, s] of [[78, 4, 5], [10, 4, 5], [3, 0, 0], [0, 4, 5], [50, null, null]]) assert.equal(f.recRaro(v, { ultimo: u, semana: s }), R.numeroRaro(v, u, s), `${v}`);
  });
  test("los sitios van en el orden en que se recorren, no por el abecedario", () => {
    const REC = { d: { productos: [{ id: 1, zona: "Cocina" }, { id: 2, zona: "Barra" }, { id: 3, zona: "Cocina" }] } };
    runInNewContext(js.slice(js.indexOf("function recOrdenar"), js.indexOf("function recPintarInicio")) + ";recOrdenar()", { REC });
    assert.equal(REC.orden.map((p) => p.id).join(), "1,3,2");
    assert.ok(!/en_recuento AND i\.activo ORDER BY i\.zona/.test(readFileSync(new URL("../src/routes/recuento.js", import.meta.url), "utf8")));
  });
  test("el panel no escribe a ningún proveedor: abre el WhatsApp de la persona", () => {
    const ruta = readFileSync(new URL("../src/routes/recuento.js", import.meta.url), "utf8");
    assert.ok(!/sendMensaje|enviar\(/.test(ruta)); assert.match(js, /wa\.me/);
  });
});
