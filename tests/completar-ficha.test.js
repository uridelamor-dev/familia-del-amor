import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { queFalta, camposParaPagina, repartir, mensajeCompletar, errorInicio } from "../src/modules/rrhh/completar-ficha.js";

import { construirAtencion } from "../src/modules/rrhh/atencion.js";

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
  test("el día que empezó se le pregunta, pero no toca su fecha de alta: va aparte y lo acepta RR. HH.", () => {
    assert.ok(queFalta(ficha).includes("inicio_dicho"));
    assert.ok(!queFalta({ ...ficha, inicio_dicho: "2024-05-02" }).includes("inicio_dicho"));
    const r = repartir({ inicio_dicho: "2024-05-02", fecha_alta: "2024-05-02" }, ["inicio_dicho", "fecha_alta"], ficha);
    assert.deepEqual(r, { users: {}, alta: { inicio_dicho: "2024-05-02" } });
  });
  test("una fecha imposible, futura o de cuando era un niño no se guarda", () => {
    const c = { hoy: "2026-12-28", nacimiento: "2000-03-01" };
    assert.equal(errorInicio("2026-12-28", c), null);
    assert.equal(errorInicio("2019-06-15", c), null);
    for (const mal of ["2026-12-29", "2026-02-30", "ayer", "", "2005-01-01", "0024-05-02"]) assert.ok(errorInicio(mal, c), mal);
  });
  test("lo que dice sale en «Necesita tu atención» con las dos fechas", () => {
    const [a] = construirAtencion({ iniciosPorMirar: [{ worker_id: 5, nombre: "Ana", inicio_dicho: "2024-05-02", fecha_alta: "2026-08-08" }] });
    assert.equal(a.accion.destino, "ficha");
    assert.match(a.texto, /02\/05\/2024.*08\/08\/2026/);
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
