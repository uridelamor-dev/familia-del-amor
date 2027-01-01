import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { normNif } from "../src/modules/facturas/emisor.js";
import { contextoIdentidadAuto, identificarAuto } from "../src/modules/facturas/autoregistro-identidad.js";
import { cuadraFiscalAutomatico } from "../src/modules/facturas/autoregistro.js";
import { compararConConfirmada, localSeguro, marcasDelMaestro, motivoParaMirar, prepararLecturas, repararAnio, repararIva } from "../src/modules/facturas/entrada-sola.js";

// Casos reales de los 142 documentos parados el 28-12-2026.
const contexto = contextoIdentidadAuto([
  { proveedor: "BON PA 2003, S.L.", nif: "B63190037" }, { proveedor: "ELABORATS JOPRIMSA, S.L.", nif: "B56652845" }, { proveedor: "L'OU DE L'ESTANY, S.L.", nif: "B17744509" },
  { proveedor: "DDI PROVEA, S.L.", nif: "B67210948" }, { proveedor: "Transgourmet Ibérica, S.A.U.", nif: "A17371758" }, { proveedor: "INDUSTRIAS LINDAMER, S.L.", nif: "B17016718" },
  { proveedor: "CONSIGEL, S.L.", nif: "B17153271" }, { proveedor: "SERHS Distribució i Logística, S.L.", nif: "B08485005" }]);
const doc = (nombre, nif, mas = {}) => ({ tipo: "albaran", titulo_documento: "ALBARÁN", proveedor: nombre, nif_proveedor: nif, evidencia_emisor: { nombre_literal: nombre, nif_literal: nif, ubicacion_nif: "cabecera" },
  nif_receptor: "B70799135", numero_factura: "2026020760", fecha: "2026-12-23", base_imponible: 100, cuota_iva: 10, total: 110, iva_desglose: [{ base: 100, tipo: 10, cuota: 10 }], ...mas });
const prep = (primera, segunda, tercera) => prepararLecturas({ primera, segunda, tercera, contexto, recibida: "2026-12-24" });
const quien = (p) => identificarAuto(p.primera, p.segunda, p.contexto);

test("un CIF mal leído no para la factura si el nombre es el de la ficha", () => {
  for (const [nombre, a, b, nif] of [["BON PA 2003, S.L.", "B63190301", "B63190001", "B63190037"], ["ELABORATS JOPRIMSA. S.L.", "B66652845", "B66652845", "B56652845"], ["BON PA 2003, S.L.", "B6319037", "B6319037", "B63190037"]]) {
    const i = quien(prep(doc(nombre, a), doc(nombre, b)));
    assert.equal(i.conflicto, false, nombre + a); assert.equal(i.nif, nif); assert.equal(i.maestro, true);
  }
  assert.equal(normNif("CIF B17744509"), "B17744509"); assert.equal(normNif("C.I.F.: B-17744509"), "B17744509"); assert.equal(normNif("CIF: 46535781-L"), "46535781L");
  assert.equal(normNif("CIFUENTES"), "CIFUENTES");
});
test("un CIF válido y distinto en las dos lecturas sí la para: puede ser otra empresa", () => {
  assert.equal(quien(prep(doc("CONSIGEL, S.L.", "B55255418"), doc("CONSIGEL, S.L.", "B55255418"))).conflicto, true);
  // El de otro proveedor nuestro, si sale las dos veces, tampoco se tapa. Si sale una sola vez, es un despiste de la lectura.
  assert.equal(quien(prep(doc("BON PA 2003, S.L.", "B67210948"), doc("BON PA 2003, S.L.", "B67210948"))).conflicto, true);
  assert.equal(quien(prep(doc("BON PA 2003, S.L.", "B67210948"), doc("BON PA 2003, S.L.", "B63190037"))).conflicto, false);
});
test("el nombre corto encuentra su ficha, y un nombre corriente no encuentra a nadie", () => {
  for (const [n, nif] of [["TRANSGOURMET", "A17371758"], ["LINDAMER SOLUCIONES INTEGRALES", "B17016718"], ["SERHS Distribució Logística, S.L.", "B08485005"]]) {
    const i = quien(prep(doc(n, "B70799135"), doc(n, null))); assert.equal(i.nif, nif, n); assert.equal(i.maestro, true);
  }
  const i = quien(prep(doc("DISTRIBUCIONES JORDI", null), doc("DISTRIBUCIONES JORDI", null))); assert.equal(i.maestro, false);
  const dos = contextoIdentidadAuto([{ proveedor: "Lindamer Norte", nif: "B17016718" }, { proveedor: "Lindamer Sur", nif: "B08485005" }]);
  assert.equal(marcasDelMaestro(dos.maestro).has("lindamer"), false, "dos con la misma palabra: no vale para ninguno");
  // Dos lecturas con dos proveedores distintos siguen siendo un conflicto.
  assert.equal(quien(prep(doc("TRANSGOURMET", null), doc("LINDAMER", null))).conflicto, true);
});
test("la base sale de las filas del IVA solo si todo cuadra al céntimo", () => {
  const gilmar = { base_imponible: 513.56, cuota_iva: 51.36, total: 591.2, iva_desglose: [{ base: 513.56, tipo: 10, cuota: 51.36 }, { base: 21.72, tipo: 21, cuota: 4.56 }] };
  const r = repararIva(gilmar); assert.deepEqual([r.base_imponible, r.cuota_iva], [535.28, 55.92]); assert.equal(cuadraFiscalAutomatico(r), true);
  const mal = { ...gilmar, total: 600 }; assert.equal(repararIva(mal), mal);
  const fila = { ...gilmar, iva_desglose: [{ base: 513.56, tipo: 10, cuota: 60 }] }; assert.equal(repararIva(fila), fila);
});
test("el año mal leído se corrige; un papel de hace un año justo, no", () => {
  assert.equal(repararAnio("2020-12-22", "2026-12-24"), "2026-12-22"); assert.equal(repararAnio("2008-12-28", "2026-12-28"), "2026-12-28");
  assert.equal(repararAnio("2025-12-22", "2026-12-24"), "2025-12-22"); assert.equal(repararAnio("2027-01-15", "2026-12-24"), "2027-01-15");
  assert.equal(repararAnio("2020-12-30", "2027-01-02"), "2026-12-30"); assert.equal(repararAnio("2026-12-20", "2026-12-24"), "2026-12-20");
});
test("entra sola solo si todo coincide; lo demás dice por qué lo mira una persona", () => {
  const p = doc("BON PA 2003, S.L.", "B63190037"), plan = { accion: "registrar", datos: p, local: "La Tapeta - Lloret", reglaLocal: "código de cliente 12" };
  const ok = { primera: p, segunda: { ...p }, tercera: null, maestro: true, posibleDuplicado: false, historial: [], cuadra: cuadraFiscalAutomatico };
  const mira = (a = {}, b = {}) => motivoParaMirar({ ...plan, ...a }, { ...ok, ...b });
  assert.equal(mira(), null);
  assert.match(mira({}, { tercera: { ...p, numero_factura: "2026020768" } }), /número/, "dos lecturas iguales también se equivocan: si la tercera difiere, se mira");
  assert.match(mira({}, { segunda: { ...p, total: 111 } }), /importe/);
  assert.match(mira({}, { segunda: { ...p, fecha: "2026-12-21" } }), /fecha/);
  assert.match(mira({}, { segunda: { ...p, tipo: "factura", titulo_documento: "FACTURA" } }), /factura o albarán/);
  assert.match(mira({ altaProveedor: true }), /nuevo/); assert.match(mira({ sinNif: true }), /NIF/); assert.match(mira({ eventos: {} }), /Pepa/);
  assert.match(mira({}, { posibleDuplicado: true }), /repetida/);
  assert.match(mira({ albaranes: { referenciaConDiferencia: true } }), /albaranes/);
  assert.match(mira({}, { historial: [{ tipo: "albaran", fecha: "2026-12-23", total: 110 }] }), /mismo día/);
  const caro = { ...p, base_imponible: 1000, cuota_iva: 100, total: 1100, iva_desglose: [{ base: 1000, tipo: 10, cuota: 100 }] };
  assert.match(mira({ datos: caro }, { primera: caro, segunda: caro, historial: [90, 100, 120].map((total) => ({ tipo: "albaran", fecha: "2026-11-01", total })) }), /mucho mayor/);
  assert.match(mira({ reglaLocal: "historial del proveedor con el titular (4 de 5)" }), /local/);
});
test("el local: una regla vale, y el historial solo si siempre ha sido el mismo", () => {
  assert.equal(localSeguro("historial del proveedor con el titular (6 de 6)"), true); assert.equal(localSeguro("historial del proveedor con el titular (3 de 3)"), false);
  assert.equal(localSeguro("NIF B70799135 · Muralla 28 → La Tapeta - Blanes"), true); assert.equal(localSeguro("Pedido por: BLANES"), true); assert.equal(localSeguro(""), false);
});
test("el ensayo dice exactamente qué dato saldría distinto", () => {
  const p = doc("BON PA 2003, S.L.", "B63190037"), f = { nif: "B63190037", numero_factura: "2026020760", total: 110, base_imponible: 100, fecha: "2026-12-23", tipo: "albaran", local: "L" };
  assert.deepEqual(compararConConfirmada({ datos: p, local: "L" }, f), []);
  assert.deepEqual(compararConConfirmada({ datos: p, local: "B" }, { ...f, total: 120 }), ["total", "local"]);
});
test("viene apagado y el ensayo no escribe", () => {
  const s = readFileSync("src/modules/facturas/autoregistro-rutas.js", "utf8");
  assert.match(s, /if\(!fila\)return \{activo:true,maximo:30,amplio:false\}/);
  const e = s.slice(s.indexOf("app.get(ruta+'/ensayo'"), s.indexOf("app.get(ruta+'/metricas'"));
  assert.doesNotMatch(e, /\b(db|tx)\.run\(|UPDATE |INSERT |DELETE /);
});

// 1 ene 2027: 232 parados; en los del correo casi lo único que faltaba era el local, y el papel lo decía.
test("el nombre del local impreso vale como dirección de entrega; «Girona» suelto, no", async () => {
  const { localPorNombre, localParaAutoRegistro } = await import("../src/modules/facturas/autoregistro.js"), { TITULARES_LOCALES } = await import("../src/modules/facturas/reglas-local-compra.js");
  const slu = TITULARES_LOCALES.B70799135, mateu = TITULARES_LOCALES["46535781L"];
  for (const [d, l, p] of [[{ nombre_receptor: "TRIBECA (MATEO DEL AMOR )" }, "Tribeca - Palafolls", mateu], [{ nombre_receptor: "LA TAPA IBERICA MATEO DEL AMOR SALINAS" }, "La Tapa Ibérica - Tordera", mateu], [{ direccion_entrega: "LA TAPETA GIRONA" }, "La Tapeta - Girona", slu],
    [{ local_receptor: "LA COOPERATIVA (BLANES)" }, "La Tapeta - Blanes", slu]]) assert.equal(localPorNombre(d, p), l);
  for (const d of [{ nombre_receptor: "DEL AMOR URIEL, S.L.U." }, { direccion_entrega: "PERE QUART 13, TORDERA, GIRONA" }, { nombre_receptor: "LA TAPETA GIRONA", pedido_por: "LA TAPETA LLORET" }, { nombre_receptor: "TRIBECA" }]) assert.equal(localPorNombre(d, slu), null, JSON.stringify(d));
  const r = localParaAutoRegistro({ nif_receptor: "B70799135", proveedor: "Virutas", direccion_entrega: "LA TAPETA LLORET" }, {});
  assert.deepEqual([r.local, localSeguro(r.regla)], ["La Tapeta - Lloret", true]);
});
