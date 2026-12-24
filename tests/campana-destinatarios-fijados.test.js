import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { pendientesCampana } from "../src/modules/messaging/queue.js";

const c = (t) => ({ telefono: t, nombre: "x" });
const set = (...t) => new Set(t);

test("primera salida: se fijan los de hoy y van todos", () => {
  const r = pendientesCampana({ aptosHoy: [c("600000001"), c("600000002")], fijados: null, yaHechos: set(), empezada: false });
  assert.equal(r.accion, "fijar");
  assert.equal(r.pendientes.length, 2);
});

test("al retomarla, un cliente nuevo NO entra: solo los fijados", () => {
  const r = pendientesCampana({ aptosHoy: [c("600000001"), c("600000002"), c("699999999")],
    fijados: set("600000001", "600000002"), yaHechos: set("600000001"), empezada: true });
  assert.equal(r.accion, "seguir");
  assert.deepEqual(r.pendientes.map((p) => p.telefono), ["600000002"]);
});

test("los que fallaron no cuentan como pendientes: la campaña puede terminar", () => {
  const r = pendientesCampana({ aptosHoy: [c("600000001"), c("600000002")],
    fijados: set("600000001", "600000002"), yaHechos: set("600000001", "600000002"), empezada: true });
  assert.equal(r.pendientes.length, 0);
});

test("quien se dio de baja después no la recibe aunque estuviera en la lista", () => {
  // `aptosHoy` ya viene sin las bajas.
  const r = pendientesCampana({ aptosHoy: [c("600000002")], fijados: set("600000001", "600000002"), yaHechos: set(), empezada: true });
  assert.deepEqual(r.pendientes.map((p) => p.telefono), ["600000002"]);
});

test("una campaña antigua sin lista fijada y ya empezada se cierra, no se retoma", () => {
  const r = pendientesCampana({ aptosHoy: [c("699999999")], fijados: null, yaHechos: set("600000001"), empezada: true });
  assert.equal(r.accion, "cerrar");
  assert.equal(r.pendientes.length, 0);
});

test("el servidor fija la lista en las dos salidas y deja parar una campaña", () => {
  const s = readFileSync(new URL("../server.js", import.meta.url), "utf8");
  assert.match(s, /CREATE TABLE IF NOT EXISTS campana_destinatarios/);
  assert.match(s, /await fijarDestinatarios\(id, aptos\);\s*\n\s*res\.json\(\{ ok: true, campana_id: id, estado: "enviando"/);
  // El mensaje rápido desde Clientes también: sin lista fijada, al segundo día se cerraba a medias.
  assert.match(s, /await fijarDestinatarios\(campanaId, aptos\);\s*\n\s*res\.json\(\{ ok: true, total: contactos\.length/);
  assert.match(s, /if \(decision\.accion === "fijar"\) await fijarDestinatarios\(campanaId, aptosHoy\);/);
  assert.match(s, /app\.post\("\/api\/campanas\/:id\/parar"/);
  assert.match(s, /ahora\.estado === "parada" \|\| \(salida && loteCaducado\(salida, ahora\)\)\) \{ parada = true; break; \}/);
  assert.match(s, /estado = CASE WHEN estado = 'parada' THEN 'parada' ELSE \? END/);
});
