import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { localesDeTablet, localDelFichaje, localesQueCompartenPin } from "../src/modules/fichajes/tablet-compartida.js";
const server = readFileSync(new URL("../server.js", import.meta.url), "utf8");
const barras = (l) => (["Blanes", "Cooperativa"].includes(l) ? ["Blanes", "Cooperativa"] : [l]);
const mismo = (a, b) => barras(a).includes(b);
const oficina = { local: "Oficina", locales_extra: ["Tienda"] };

test("cada fichaje va al local de la persona, no al de la tablet", () => {
  assert.equal(localDelFichaje({ local: "Oficina" }, oficina, mismo), "Oficina");
  assert.equal(localDelFichaje({ local: "Tienda" }, oficina, mismo), "Tienda");
  assert.equal(localDelFichaje({ local: "Blanes" }, oficina, mismo), null);
  assert.equal(localDelFichaje({ local: null }, oficina, mismo), null);
  // Las dos barras de Blanes siguen como siempre: cuenta la barra de la tablet.
  assert.equal(localDelFichaje({ local: "Cooperativa" }, { local: "Blanes" }, mismo), "Blanes");
});
test("sin locales apuntados, la tablet es solo del suyo", () => {
  assert.deepEqual(localesDeTablet({ local: "Oficina" }, barras), ["Oficina"]);
  assert.deepEqual(localesDeTablet(oficina, barras), ["Oficina", "Tienda"]);
});
test("el PIN no se repite entre locales que comparten tablet", () => {
  const t = [oficina, { local: "Tienda" }, { local: "Blanes" }];
  assert.deepEqual(localesQueCompartenPin("Tienda", t, barras).sort(), ["Oficina", "Tienda"]);
  assert.deepEqual(localesQueCompartenPin("Oficina", t, barras).sort(), ["Oficina", "Tienda"]);
  assert.deepEqual(localesQueCompartenPin("Blanes", t, barras), ["Blanes", "Cooperativa"]);
});
test("el servidor escribe el fichaje con el local de la persona, y el cupón ya no usa variables de otro sitio", () => {
  const ev = server.slice(server.indexOf('app.post("/api/fichar/:token/evento"'), server.indexOf("// ── Kiosco: validar un cupón"));
  assert.match(ev, /\[worker\.id, localF, f\.tipo/); assert.doesNotMatch(ev, /disp\.local/);
  const cu = server.slice(server.indexOf('app.post("/api/fichar/:token/cupon/canjear"'), server.indexOf("// ── El cupón que ve el cliente"));
  assert.doesNotMatch(cu, /enDiferido/);
});
