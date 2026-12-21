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
    assert.deepEqual(r.trabajadores[0], { id: 1, estado: "enlazada", nif: "12345678Z" }); // sin meses en la persona de prueba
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
    assert.match(server, /trabajadores:async req=>\(await dbAll\([`"]SELECT id,nombre,local,dni FROM users[^`"]*[`"]\)\)\.filter\(w=>rrhhPuedeLocal\(req,w\.local\)\),\n \/\/|trabajadores:async req=>\(await dbAll\([`"]SELECT id,nombre,local,dni FROM users[^`"]*[`"]\)\)\.filter\(w=>rrhhPuedeLocal\(req,w\.local\)\)/);
  });
  test("enlazar = guardar el DNI en la ficha, y siempre con confirmación", () => {
    const app = readFileSync(new URL("../../public/panel/app.js", import.meta.url), "utf8");
    const f = app.slice(app.indexOf("async function rrNomEnlazar"), app.indexOf("function rrNomRevisar"));
    assert.match(f, /await confirmModal\(/);
    assert.match(f, /apiSend\("PUT", "\/api\/rrhh\/trabajador\/" \+ id, \{ dni: nif \}\)/);
  });
});

import { nombrePanelDeNomina, localPanelDeNomina, planAltasDesdeNominas } from "../../src/modules/rrhh/nominas-enlace.js";
const LOCALES = ["La Tapeta - Blanes", "La Tapeta - Lloret", "La Tapeta - Girona", "Can Mateu - Tordera", "La Tapa Ibérica - Tordera", "Botiga d'en Mateu - Tordera", "Tribeca - Palafolls", "Oficina"];
describe("fichas nuevas a partir de las nóminas", () => {
  test("el nombre de la gestoría se pone en orden y con mayúsculas", () => {
    assert.equal(nombrePanelDeNomina("GARCIA DE LA FUENTE, ANA MARIA"), "Ana Maria Garcia de la Fuente");
    assert.equal(nombrePanelDeNomina("PEREZ SOLA, MARTA"), "Marta Perez Sola");
  });
  test("el local corto de la nómina se convierte en el del panel, y solo si casa con uno", () => {
    assert.equal(localPanelDeNomina("Lloret", LOCALES), "La Tapeta - Lloret");
    assert.equal(localPanelDeNomina("Can Mateu", LOCALES), "Can Mateu - Tordera");
    assert.equal(localPanelDeNomina("La Tapa Ibérica", LOCALES), "La Tapa Ibérica - Tordera");
    assert.equal(localPanelDeNomina("Oficina", LOCALES), "Oficina");
    assert.equal(localPanelDeNomina("Tordera", LOCALES), null);
    assert.equal(localPanelDeNomina("Local sin asignar", LOCALES), null);
  });
  test("se crea quien no tiene ficha; quien ya no cobra, archivado con baja a fin de su último mes", () => {
    const personas = personasDeRecibos([
      { nif: "11111111H", nombre: "PEREZ SOLA, MARTA", periodo: "2026-06", empresa: "E", local: "Lloret" },
      { nif: "11111111H", nombre: "PEREZ SOLA, MARTA", periodo: "2026-07", empresa: "E", local: "Lloret" },
      { nif: "22222222J", nombre: "RUIZ, JUAN", periodo: "2026-11", empresa: "E", local: "Blanes" },
      { nif: "33333333P", nombre: "GOMEZ VIDAL, CARLOS", periodo: "2026-11", empresa: "E", local: "Blanes" },
    ]);
    const { crear } = planAltasDesdeNominas({ fichas: [{ id: 1, nombre: "Carlos", dni: "33333333P" }], personas, locales: LOCALES });
    assert.deepEqual(crear.map((c) => [c.nombre, c.local, c.fecha_alta, c.fecha_baja]), [
      ["Marta Perez Sola", "La Tapeta - Lloret", "2026-06-01", "2026-07-31"],
      ["Juan Ruiz", "La Tapeta - Blanes", "2026-11-01", null],
    ]);
  });
  test("quien tiene una ficha con su nombre no se crea dos veces: eso es una propuesta de enlace", () => {
    const personas = personasDeRecibos([{ nif: "11111111H", nombre: "PEREZ SOLA, MARTA", periodo: "2026-11", empresa: "E", local: "Lloret" }]);
    const r = planAltasDesdeNominas({ fichas: [{ id: 1, nombre: "Marta Pérez Sola" }], personas, locales: LOCALES });
    assert.equal(r.crear.length, 0);
  });
  test("sin local reconocible, o sin nombre y apellido, no se crea y se dice por qué", () => {
    const personas = personasDeRecibos([
      { nif: "11111111H", nombre: "PEREZ SOLA, MARTA", periodo: "2026-11", empresa: "E", local: null },
      { nif: "22222222J", nombre: "JUAN", periodo: "2026-11", empresa: "E", local: "Blanes" },
    ]);
    const r = planAltasDesdeNominas({ fichas: [], personas, locales: LOCALES });
    assert.equal(r.crear.length, 0);
    assert.equal(r.omitidas.length, 2);
  });
});

describe("candados de las fichas creadas desde nóminas", () => {
  const server = readFileSync(new URL("../../server.js", import.meta.url), "utf8");
  const f = server.slice(server.indexOf("async function crearFichasDesdeNominasYa"), server.indexOf("// Lo que se le cuenta a quien acaba de dar el alta."));
  test("solo con PDF ya aceptados por Dirección", () => assert.match(f, /personas\(\{ soloAceptados: true \}\)/));
  test("sin acceso: contraseña aleatoria que nadie sabe y sin PIN", () => {
    assert.match(f, /bcrypt\.hash\(crypto\.randomBytes\(24\)/);
    assert.doesNotMatch(f, /pin_hash/);
  });
  test("se compara con TODAS las fichas, de cualquier rol y estado", () => assert.match(f, /SELECT id, nombre, dni, local FROM users", \[\]/));
  test("aceptar en bloque es solo para Dirección de Nóminas", () => {
    const panel = readFileSync(new URL("../../src/modules/rrhh/nominas-panel.js", import.meta.url), "utf8");
    assert.match(panel, /'\/api\/rrhh\/nominas\/periodo\/todos',\.\.\.protegido\(true,/);
  });
});

import { mismaPila, fichasRepetidas } from "../../src/modules/rrhh/nominas-enlace.js";
describe("fichas con solo el nombre de pila", () => {
  test("«Ana» de Lloret y la nómina de Ana de Lloret: se propone, no se crea otra", () => {
    const personas = personasDeRecibos([{ nif: "11111111H", nombre: "BALBUENA GOMEZ, ANA", periodo: "2026-11", empresa: "E", local: "Lloret" }]);
    const fichas = [{ id: 1, nombre: "Ana", local: "La Tapeta - Lloret" }];
    assert.equal(planAltasDesdeNominas({ fichas, personas, locales: LOCALES }).crear.length, 0);
    assert.equal(emparejarNominas(fichas, personas, { locales: LOCALES }).trabajadores[0].estado, "sugerencia");
  });
  test("si la Ana de la ficha es de otro local, no es ella", () => {
    assert.equal(mismaPila({ nombre: "Ana", local: "La Tapeta - Blanes" }, { nombre: "BALBUENA GOMEZ, ANA", local: "Lloret" }, LOCALES), false);
  });
  test("encuentra los pares repetidos claros y deja los dudosos", () => {
    const pares = fichasRepetidas([
      { id: 1, nombre: "Ana", local: "L" }, { id: 2, nombre: "Ana Balbuena Gomez", local: "L", dni: "11111111H", deNominas: true },
      { id: 3, nombre: "Sara", local: "B" }, { id: 4, nombre: "Sara Uno", local: "B", dni: "22222222J", deNominas: true }, { id: 5, nombre: "Sara Dos", local: "B", dni: "33333333P", deNominas: true },
      { id: 6, nombre: "Pepe", local: "L", dni: "44444444A" }, { id: 7, nombre: "Pepe Ruiz", local: "L", dni: "55555555B", deNominas: true },
    ]);
    assert.deepEqual(pares.map((p) => [p.original.id, p.duplicada.id]), [[1, 2]]);
  });
});
