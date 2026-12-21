import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { plantillaSQL, esPlantilla } from "../src/modules/usuarios/plantilla.js";
import { rellenoDeFusion } from "../src/modules/rrhh/fusion-relleno.js";

describe("una sola ficha por persona: el contrato hace plantilla, no el rol", () => {
  test("con rol de sala o con contrato es plantilla; una cuenta de gestión sin contrato, no", () => {
    assert.equal(esPlantilla("trabajador", false), true);
    assert.equal(esPlantilla("encargado", false), true);
    assert.equal(esPlantilla("marketing", true), true);
    assert.equal(esPlantilla("direccion", true), true);
    assert.equal(esPlantilla("contabilidad", false), false);
  });
  test("el filtro SQL cualifica el id (dentro del EXISTS un id suelto sería el del contrato)", () => {
    assert.match(plantillaSQL(), /pc\.worker_id = users\.id/);
    assert.match(plantillaSQL("u"), /u\.rol IN \('trabajador','encargado'\)/);
    assert.throws(() => plantillaSQL("u; DROP"));
  });
  test("server.js ya no decide la plantilla solo por el rol (salvo los diagnósticos del arranque)", () => {
    const server = readFileSync(new URL("../server.js", import.meta.url), "utf8");
    const lineas = server.split("\n");
    const fuera = lineas.map((l, i) => [i + 1, l]).filter(([n, l]) => n > 2000 && /rol IN \('trabajador','encargado'\)/.test(l));
    assert.deepEqual(fuera, []);
    assert.match(server, /const SQL_PLANTILLA = plantillaSQL\(\);/);
  });
});

describe("al juntar fichas solo se rellenan huecos", () => {
  const cuenta = { username: "laura", rol: "marketing", telefono: null, local: "Oficina", fecha_alta: null, pin_hash: null };
  const ficha = { username: "lauragalindo", rol: "trabajador", telefono: "600", local: "Oficina", fecha_alta: "2026-03-01", fecha_baja: null,
    pin_hash: "h", pin_busqueda: "b", pin_len: 4, pin_visible_enc: "e", pin_temporal: false, pin_actualizado_en: "x" };
  test("trae teléfono, fechas y el PIN entero; no pisa lo que ya tiene", () => {
    const { antes, nuevo } = rellenoDeFusion(cuenta, ficha);
    assert.equal(nuevo.telefono, "600");
    assert.equal(nuevo.fecha_alta, "2026-03-01");
    assert.equal(nuevo.pin_hash, "h");
    assert.equal(nuevo.pin_busqueda, "b");
    assert.ok(!("local" in nuevo), "el local ya lo tenía");
    assert.ok(!("username" in nuevo) && !("rol" in nuevo), "el acceso no se toca aquí");
    assert.equal(antes.telefono, null);
  });
  test("un PIN no se trae a medias ni se pisa el que ya hay", () => {
    const { nuevo } = rellenoDeFusion({ ...cuenta, pin_hash: "mio" }, ficha);
    assert.ok(!("pin_hash" in nuevo) && !("pin_busqueda" in nuevo));
  });
  test("si los periodos vienen de la otra, las fechas también aunque la que queda tenga", () => {
    const { nuevo } = rellenoDeFusion({ ...cuenta, fecha_alta: "2026-12-01" }, ficha, { fechasDeLaOtra: true });
    assert.equal(nuevo.fecha_alta, "2026-03-01");
  });
});

import { configurarPerfilesNominas, permisoNominas } from "../src/modules/rrhh/nominas-panel.js";
test("Nóminas: Uriel entra con su usuario «uriel» aunque no haya Secret (dic 2026)", () => {
  const p = configurarPerfilesNominas({});
  assert.ok(p.direccion.includes("uriel") && p.direccion.includes("nerea"));
});
