import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { queMandar, mensajeAcceso, telefonoOculto } from "../src/modules/usuarios/envio-acceso.js";

describe("enviar el acceso por WhatsApp", () => {
  test("con provisional vigente y legible se manda esa, sin tocar nada", () => {
    assert.deepEqual(queMandar({ passTemporal: true, provisional: "kevin.a2026", coincide: true, caducada: false }), { reusar: true });
  });
  test("si ya eligió la suya, caducó o no se puede leer, hace falta una nueva (y se dice por qué)", () => {
    assert.match(queMandar({ passTemporal: false, provisional: null, coincide: false, caducada: false }).motivo, /propia contraseña/);
    assert.match(queMandar({ passTemporal: true, provisional: "x", coincide: true, caducada: true }).motivo, /caducado/);
    assert.equal(queMandar({ passTemporal: true, provisional: "x", coincide: false, caducada: false }).reusar, false);
  });
  test("el mensaje lleva Mi app, usuario, contraseña y PIN; el panel solo a quien tiene permiso", () => {
    const m = mensajeAcceso({ nombre: "Kevin Adorna", username: "kevin.a", password: "kevin.a2026", pin: "4917", rol: "trabajador", caduca: "2026-12-28T10:00:00Z" });
    assert.match(m, /Hola Kevin/);
    assert.match(m, /familiadelamor\.org\/mi\//);
    assert.match(m, /kevin\.a2026/);
    assert.match(m, /4917/);
    assert.ok(!/\/panel\//.test(m));
    assert.match(mensajeAcceso({ nombre: "Laura", username: "laura", password: "x", rol: "marketing" }), /\/panel\//);
  });
  test("el número se enseña tapado", () => assert.equal(telefonoOculto("+34 600 123 456"), "···456"));
  test("la ruta no devuelve la contraseña ni la apunta en el registro", () => {
    const s = readFileSync(new URL("../server.js", import.meta.url), "utf8");
    const i = s.indexOf('app.post("/api/users/:id/enviar-acceso"');
    const ruta = s.slice(i, s.indexOf("\n});", i));
    assert.ok(i > 0);
    assert.ok(!/res\.json\(\{[^}]*password/.test(ruta), "la respuesta lleva la contraseña");
    assert.ok(!/ficAuditar\([^;]*password/.test(ruta), "el registro lleva la contraseña");
    assert.match(ruta, /req\.body\?\.nueva !== true/, "cambiar la contraseña sin confirmar");
  });
});
