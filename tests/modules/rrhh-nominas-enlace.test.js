import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { emparejarNominas, mismoNombre, normalizarDni, personasDeRecibos } from "../../src/modules/rrhh/nominas-enlace.js";

describe("enlace de la ficha con las nóminas", () => {
  test("el DNI normaliza espacios, puntos y minúsculas", () => {
    assert.equal(normalizarDni(" 12.345.678-z "), "12345678Z");
  });

  test("con el mismo DNI queda enlazada, aunque el nombre esté escrito distinto", () => {
    const r = emparejarNominas([{ id: 1, nombre: "Ana", dni: "12345678z" }],
      [{ nif: "12345678Z", nombre: "GARCIA LOPEZ, ANA" }]);
    assert.deepEqual(r.trabajadores[0], { id: 1, estado: "enlazada", nif: "12345678Z" });
    assert.equal(r.sinFicha.length, 0);
  });

  test("sin DNI y con nombre completo igual: se PROPONE, no se enlaza", () => {
    const r = emparejarNominas([{ id: 1, nombre: "Ana García López", dni: "" }],
      [{ nif: "12345678Z", nombre: "GARCÍA LÓPEZ, ANA" }]);
    assert.equal(r.trabajadores[0].estado, "sugerencia");
    assert.equal(r.trabajadores[0].candidato.nif, "12345678Z");
  });

  test("un nombre solo no propone a nadie", () => {
    assert.equal(mismoNombre("Ana", "ANA GARCIA LOPEZ"), false);
    const r = emparejarNominas([{ id: 1, nombre: "Ana" }], [{ nif: "12345678Z", nombre: "ANA GARCIA LOPEZ" }]);
    assert.equal(r.trabajadores[0].estado, "sin_nomina");
    assert.equal(r.sinFicha.length, 1);
  });

  test("apellidos distintos no casan", () => {
    assert.equal(mismoNombre("Ana Pérez", "ANA GARCIA LOPEZ"), false);
  });

  test("si un recibo encaja con dos fichas, ninguna se da por segura", () => {
    const r = emparejarNominas([{ id: 1, nombre: "Ana García" }, { id: 2, nombre: "Ana García López" }],
      [{ nif: "12345678Z", nombre: "ANA GARCIA LOPEZ" }]);
    assert.deepEqual(r.trabajadores.map((t) => t.estado), ["dudosa", "dudosa"]);
  });

  test("un recibo ya enlazado por DNI no se propone a otra ficha", () => {
    const r = emparejarNominas([{ id: 1, nombre: "Ana García López", dni: "12345678Z" }, { id: 2, nombre: "Ana García López" }],
      [{ nif: "12345678Z", nombre: "ANA GARCIA LOPEZ" }]);
    assert.equal(r.trabajadores[1].estado, "sin_nomina");
  });

  test("la ficha tiene un DNI que no sale en nóminas pero su nombre sí: se avisa del DNI distinto", () => {
    const r = emparejarNominas([{ id: 1, nombre: "Ana García López", dni: "11111111H" }],
      [{ nif: "12345678Z", nombre: "ANA GARCIA LOPEZ" }]);
    assert.equal(r.trabajadores[0].estado, "sugerencia");
    assert.equal(r.trabajadores[0].dniDistinto, true);
  });

  test("personasDeRecibos: una por NIF, con el último mes", () => {
    const p = personasDeRecibos([{ nif: "12345678Z", nombre: "A", periodo: "2026-10" }, { nif: "12345678Z", nombre: "A B", periodo: "2026-11" }]);
    assert.equal(p.length, 1);
    assert.equal(p[0].ultimo, "2026-11");
    assert.equal(p[0].meses, 2);
  });
});

import { readFileSync } from "node:fs";
describe("rutas del enlace con nóminas", () => {
  const panel = readFileSync(new URL("../../src/modules/rrhh/nominas-panel.js", import.meta.url), "utf8");
  test("solo el perfil de Dirección de Nóminas ve los enlaces y las nóminas de una ficha", () => {
    assert.match(panel, /'\/api\/rrhh\/nominas\/enlaces',\.\.\.protegido\(true,/);
    assert.match(panel, /'\/api\/rrhh\/nominas\/trabajador\/:id',\.\.\.protegido\(true,/);
  });
  test("las fichas que se cruzan son solo las de los locales de quien pregunta", () => {
    const server = readFileSync(new URL("../../server.js", import.meta.url), "utf8");
    assert.match(server, /trabajadores:async req=>\(await dbAll\("SELECT id,nombre,local,dni FROM users[^"]*"\)\)\.filter\(w=>rrhhPuedeLocal\(req,w\.local\)\),\n \/\/|trabajadores:async req=>\(await dbAll\("SELECT id,nombre,local,dni FROM users[^"]*"\)\)\.filter\(w=>rrhhPuedeLocal\(req,w\.local\)\)/);
  });
  test("enlazar = guardar el DNI en la ficha, y siempre con confirmación", () => {
    const app = readFileSync(new URL("../../public/panel/app.js", import.meta.url), "utf8");
    const f = app.slice(app.indexOf("async function rrNomEnlazar"), app.indexOf("function rrNomRevisar"));
    assert.match(f, /await confirmModal\(/);
    assert.match(f, /apiSend\("PUT", "\/api\/rrhh\/trabajador\/" \+ id, \{ dni: nif \}\)/);
  });
});
