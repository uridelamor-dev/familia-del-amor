import { describe, test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";
import { loteCaducado, filtrarEnviablesWA } from "../src/modules/messaging/queue.js";

const lee = (f) => readFileSync(new URL("../" + f, import.meta.url), "utf8");
const vista = lee("public/panel/campanas-vista.js"), s = lee("server.js");
const ctx = { esc: String, num: String, puedeVer: () => true };
vm.runInNewContext(vista + ";this.acc=campAccionesBase;this.esp=campEspera;this.gru=campGrupo;", ctx);
const c = { id: 5, origen: "campana", canal: "whatsapp", estado: "parada", total: 1059, enviados: 1, errores: 0 };

describe("una campaña parada se puede cambiar y seguir (24 dic 2026)", () => {
  test("ofrece Seguir enviando y Editar, y dice cuántos faltan", () => {
    assert.match(ctx.acc(c), /camp-seguir" data-id="5" data-n="1058"/); assert.match(ctx.acc(c), /camp-editar/);
    assert.match(ctx.esp(c), /faltan 1058/); assert.equal(ctx.gru(c), "curso");
  });
  test("si no falta nadie no ofrece seguir; una terminada, ni eso ni editar", () => {
    assert.doesNotMatch(ctx.acc({ ...c, enviados: 1059 }), /camp-seguir/);
    assert.doesNotMatch(ctx.acc({ ...c, estado: "enviada" }), /camp-seguir|camp-editar/);
  });
  test("dos fichas con el mismo móvil son una persona", () => {
    const { aptos } = filtrarEnviablesWA([{ telefono: "600111222" }, { telefono: "+34 600 111 222" }, { telefono: "600111223" }]);
    assert.equal(aptos.length, 2);
  });
  test("apuntarse por un formulario con otro formato de teléfono no crea otra ficha", () => {
    assert.doesNotMatch(s, /FROM leads WHERE telefono = \?/);
  });
  test("un lote con el texto o la foto de antes ya no vale", () => {
    assert.equal(loteCaducado({ mensaje: "a", adjunto_url: null }, { mensaje: "a", adjunto_url: "" }), false);
    assert.equal(loteCaducado({ mensaje: "a", adjunto_url: null }, { mensaje: "a", adjunto_url: "/uploads/x.jpg" }), true);
    assert.equal(loteCaducado({ mensaje: "a" }, { mensaje: "b" }), true);
  });
  test("a medias no se cambia a quién va, y el lote cortado no la da por terminada", () => {
    const i = s.indexOf('app.patch("/api/campanas/:id"'), ed = s.slice(i, s.indexOf("AUDIENCIAS GUARDADAS", i));
    assert.ok(ed.indexOf("if (aMedias)") < ed.indexOf("traeSegmento(b)") && ed.indexOf("if (aMedias)") > 0);
    assert.match(ed, /aMedias \? "parada"/); assert.match(s, /cortadoPorTope \|\| cortadaAMano \|\| sinLinea\) \? "enviando"/);
  });
  test("si se cae WhatsApp mientras sale un mensaje, esa persona no se pierde: no se apunta y sale luego", () => {
    const i = s.indexOf("async function enviarLoteWAInterno("), l = s.slice(i, s.indexOf("return { enviados, errores, pospuestos", i));
    const b = l.slice(l.indexOf("if (campanaId && !isReady())"), l.indexOf("errores++; seguidos++"));
    assert.match(b, /DELETE FROM campana_reservas/); assert.match(b, /sinLinea\+\+; continue/);
    assert.ok(l.indexOf("sinLinea++") < l.indexOf("INSERT INTO campana_envios"));
  });
  test("al publicar, el mensaje que está saliendo se termina y se apunta antes de cerrar la base", () => {
    const i = s.indexOf("const shutdown = "), b = s.slice(i, s.indexOf("};", i));
    assert.ok(b.indexOf("CERRANDO = true") > 0 && b.indexOf("SALIENDO_WA.size") < b.indexOf("pool.end()"));
    assert.match(s, /if \(CERRANDO\) \{ cortadoPorTope = true; break; \}/);
    assert.equal((s.match(/SALIENDO_WA\.delete\(/g) || []).length, 2);
  });
});
