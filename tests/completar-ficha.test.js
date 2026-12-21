import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { queFalta, camposParaPagina, repartir, mensajeCompletar } from "../src/modules/rrhh/completar-ficha.js";

describe("pedirle al trabajador que complete su ficha", () => {
  const ficha = { dni: "12345678Z", email: "", fecha_nac: null, direccion: "C/ Mar 1", iban: null, talla_camiseta: "M" };
  test("solo se le pide lo que falta y puede poner él (nunca jornada, contrato ni categoría)", () => {
    const f = queFalta(ficha);
    assert.ok(f.includes("email") && f.includes("iban") && f.includes("fecha_nac"));
    assert.ok(!f.includes("dni") && !f.includes("direccion") && !f.includes("talla_camiseta"));
    assert.ok(!f.some((k) => ["tipo_jornada", "tipo_contrato", "puesto", "local", "horas_semana"].includes(k)));
  });
  test("si RR. HH. lo rellenó entre medias, la página ya no lo pide", () => {
    assert.deepEqual(camposParaPagina(["email", "iban"], { ...ficha, email: "a@b.es" }).map((c) => c.k), ["iban"]);
  });
  test("al guardar solo entran huecos pedidos, y cada uno a su tabla", () => {
    const r = repartir({ dni: "99999999R", email: "a@b.es", iban: "ES9121000418450200051332", tipo_contrato: "indefinido" }, ["dni", "email", "iban"], ficha);
    assert.deepEqual(r.users, { email: "a@b.es" });
    assert.deepEqual(r.alta, { iban: "ES9121000418450200051332" });
  });
  test("el mensaje dice qué falta y lleva el enlace personal", () => {
    const m = mensajeCompletar({ nombre: "NEREA DEL AMOR", token: "abc", faltan: ["iban", "talla_sudadera"] });
    assert.match(m, /Hola Nerea/);
    assert.match(m, /cuenta bancaria y talla de sudadera/);
    assert.match(m, /completar-ficha\.html#abc/);
  });
  test("el servidor guarda solo el hash del enlace y no pisa lo que ya hay", () => {
    const s = readFileSync(new URL("../server.js", import.meta.url), "utf8");
    const i = s.indexOf('app.post("/api/rrhh/trabajador/:id/pedir-completar"'), j = s.indexOf('app.post("/api/completar-ficha/guardar"');
    assert.ok(i > 0 && j > 0);
    assert.match(s.slice(i, i + 2500), /hashToken\(token\)/);
    assert.match(s.slice(j, j + 3500), /COALESCE\(NULLIF/);
    assert.match(s.slice(j, j + 3500), /repartirCompletar\(/);
  });
});
