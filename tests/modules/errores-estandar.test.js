import { test, describe } from "node:test";
import assert from "node:assert/strict";
import express from "express";
import http from "node:http";
import { ErrorDeUsuario, mensajePublico, respuestaDeError, capturarAsync, manejadorErrores, fichaIncidencia } from "../../src/modules/errores/errores.js";

describe("estándar de errores del panel", () => {
  test("un error de PostgreSQL no se enseña nunca tal cual", () => {
    const e = Object.assign(new Error('invalid input syntax for type integer: "abc"'), { code: "22P02" });
    assert.equal(mensajePublico(e), null);
    const r = respuestaDeError(e);
    assert.equal(r.status, 400);
    assert.doesNotMatch(r.cuerpo.error, /syntax|integer/);
    assert.match(r.cuerpo.error, /No se ha guardado nada/);
  });

  test("un fallo de JavaScript da 500, referencia y qué hacer", () => {
    const r = respuestaDeError(new TypeError("Cannot read properties of undefined (reading 'x')"));
    assert.equal(r.status, 500);
    assert.match(r.cuerpo.ref, /^E-[A-Z0-9]{5}$/);
    assert.match(r.cuerpo.accion, new RegExp(r.cuerpo.ref));
    assert.doesNotMatch(r.cuerpo.error, /Cannot read/);
  });

  test("una frase escrita para personas sí se enseña, con su código HTTP", () => {
    const e = new ErrorDeUsuario("Esta factura ya está conciliada con un cargo del banco.", { status: 409, accion: "Deshaz antes la conciliación." });
    const r = respuestaDeError(e);
    assert.equal(r.status, 409);
    assert.equal(r.cuerpo.error, "Esta factura ya está conciliada con un cargo del banco.");
    assert.equal(r.cuerpo.accion, "Deshaz antes la conciliación.");
    assert.equal(r.cuerpo.ref, undefined, "un error previsto no necesita referencia");
  });

  test("el mes cerrado (trigger) se dice como conflicto, no como fallo interno", () => {
    const r = respuestaDeError(Object.assign(new Error("Noviembre de 2026 está cerrado: no se puede cambiar."), { code: "P3001" }));
    assert.equal(r.status, 409);
    assert.match(r.cuerpo.error, /cerrado/);
  });

  test("el registro técnico no guarda tokens de la URL", () => {
    const f = fichaIncidencia(new Error("x"), { method: "GET", originalUrl: "/api/facturas/x?token=secreto&a=1", user: { username: "u", rol: "contabilidad" } }, "E-AAAAA");
    assert.doesNotMatch(f.ruta, /secreto/);
  });

  test("un manejador async que falla NO tumba el servidor: contesta con el estándar", async () => {
    const app = express();
    capturarAsync(app, ["/api/facturas"]);
    const registradas = [];
    app.get("/api/facturas/roto", async () => { throw Object.assign(new Error("boom interno"), { code: "XX000" }); });
    app.use(manejadorErrores({ prefijos: ["/api/facturas"], registrar: (f) => registradas.push(f), log: () => {} }));
    const srv = http.createServer(app).listen(0);
    try {
      const { port } = srv.address();
      const r = await fetch(`http://127.0.0.1:${port}/api/facturas/roto`);
      const j = await r.json();
      assert.equal(r.status, 500);
      assert.equal(j.ok, false);
      assert.match(j.ref, /^E-/);
      await new Promise((ok) => setTimeout(ok, 10));
      assert.equal(registradas.length, 1);
      assert.equal(registradas[0].ref, j.ref);
      // Y el servidor sigue vivo para la siguiente petición.
      assert.equal((await fetch(`http://127.0.0.1:${port}/api/facturas/roto`)).status, 500);
    } finally { srv.close(); }
  });

  test("no toca las rutas de otros módulos ni la lectura de ajustes de Express", () => {
    const app = express();
    capturarAsync(app, ["/api/facturas"]);
    app.set("x-prueba", 1);
    assert.equal(app.get("x-prueba"), 1);
  });
});

test("el aviso de entrada al panel no exige el módulo de Analítica (lo manda a todo usuario)", async () => {
  const { moduloDeRuta, moduloPermitido } = await import("../../src/modules/usuarios/permisos.js");
  assert.equal(moduloDeRuta("/api/ventas/sync-ping"), null);
  assert.equal(moduloPermitido(["fichajes"], moduloDeRuta("/api/ventas/sync-ping")), true);
  assert.equal(moduloPermitido(["fichajes"], moduloDeRuta("/api/ventas")), false);
});
