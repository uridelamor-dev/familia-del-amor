import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { passwordInicial, llevaPasswordPredecible, esPasswordPredecible, provisionalCaducada,
         caducidadProvisional, validarPassword, DIAS_PROVISIONAL } from "../src/modules/usuarios/acceso.js";

test("la inicial de un trabajador es su usuario + el año", () => {
  assert.equal(passwordInicial("kevin.a", "2026"), "kevin.a2026");
});

test("solo los trabajadores de los locales llevan la adivinable; encargados y oficina, al azar", () => {
  assert.equal(llevaPasswordPredecible({ rol: "trabajador", local: "La Tapeta - Blanes" }), true);
  assert.equal(llevaPasswordPredecible({ rol: "encargado", local: "La Tapeta - Blanes" }), false);
  assert.equal(llevaPasswordPredecible({ rol: "trabajador", local: "Oficina" }), false);
  assert.equal(llevaPasswordPredecible({ rol: "rrhh", local: "" }), false);
});

test("se reconoce la adivinable (usuario + año, o el usuario a secas) sin importar mayúsculas", () => {
  assert.equal(esPasswordPredecible("Kevin.A2026", "kevin.a"), true);
  assert.equal(esPasswordPredecible("kevin.a", "kevin.a"), true);
  assert.equal(esPasswordPredecible("kevin.a20261", "kevin.a"), false);
  assert.equal(esPasswordPredecible("gdet-gxrs-85", "kevin.a"), false);
});

test("no se puede elegir como nueva la de usuario + año", () => {
  assert.equal(validarPassword("kevin.a2027", { username: "kevin.a" }).ok, false);
  assert.equal(validarPassword("mi-clave-buena", { username: "kevin.a" }).ok, true);
});

test("la provisional caduca a los 7 días y solo si sigue siendo provisional", () => {
  const ahora = Date.parse("2027-01-01T10:00:00Z");
  const hasta = caducidadProvisional(ahora);
  assert.equal(DIAS_PROVISIONAL, 7);
  assert.equal(provisionalCaducada({ pass_temporal: true, pass_prov_caduca: hasta }, ahora + 6 * 864e5), false);
  assert.equal(provisionalCaducada({ pass_temporal: true, pass_prov_caduca: hasta }, ahora + 8 * 864e5), true);
  assert.equal(provisionalCaducada({ pass_temporal: false, pass_prov_caduca: hasta }, ahora + 8 * 864e5), false);
  assert.equal(provisionalCaducada({ pass_temporal: true, pass_prov_caduca: null }, ahora + 99 * 864e5), false);
});

test("el login obliga a cambiar la adivinable y rechaza la caducada; el cambio borra la caducidad", () => {
  const s = readFileSync(new URL("../server.js", import.meta.url), "utf8");
  const login = s.slice(s.indexOf('app.post("/api/auth/login"'), s.indexOf('app.put("/api/mi-password"'));
  assert.match(login, /provisionalCaducada\(user, ahora\)/);
  assert.match(login, /esPasswordPredecible\(password, user\.username\)[\s\S]{0,300}solo_cambiar: true/);
  assert.match(s, /pass_temporal = FALSE, pass_prov_caduca = NULL/);
});

test("las contraseñas de arranque no tocan a quien ya tiene la suya ni a «direccion»", () => {
  const s = readFileSync(new URL("../server.js", import.meta.url), "utf8");
  const b = s.slice(s.indexOf("async function arranqueCandidatos"), s.indexOf('app.post("/api/users/arranque"') + 900);
  assert.match(b, /username <> 'direccion'/);
  assert.match(b, /u\.pendiente &&/);
});

test("trabajadores: sin mínimos, pueden poner su PIN como contraseña", () => {
  assert.equal(validarPassword("1234", { username: "kevin.a", libre: true }).ok, true);
  assert.equal(validarPassword("a", { username: "kevin.a", libre: true }).ok, true);
  assert.equal(validarPassword("   ", { username: "kevin.a", libre: true }).ok, false);
  assert.equal(validarPassword("kevin.a2027", { username: "kevin.a", libre: true }).ok, false, "la provisional no");
  assert.equal(validarPassword("kevin.a", { username: "kevin.a", libre: true }).ok, false);
  assert.equal(validarPassword("1234", { username: "encargado" }).ok, false, "gestión sigue con mínimo");
});
