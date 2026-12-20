import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { crearControlSesiones } from "../../src/modules/usuarios/sesiones.js";

const control = async (filas) => { const c = crearControlSesiones({ leer: async () => filas }); await c.refrescar(); return c; };

test("un token emitido antes de cambiar permisos deja de valer; el de ahora vale", async () => {
  const c = await control([{ id: 7, token_version: 2, activo: true }]);
  assert.equal(c.comprobar({ id: 7, tv: 2 }, "/api/facturas"), null);
  assert.equal(c.comprobar({ id: 7, tv: 1 }, "/api/facturas").codigo, "permisos_cambiados");
  assert.equal(c.comprobar({ id: 7 }, "/api/facturas").codigo, "permisos_cambiados", "sin tv cuenta como 0");
});

test("al desplegar no se echa a nadie: versión 0 y tokens sin tv", async () => {
  const c = await control([{ id: 7, token_version: 0, activo: true }]);
  assert.equal(c.comprobar({ id: 7 }, "/api/facturas"), null);
});

test("una cuenta dada de baja no entra ni a renovar el token", async () => {
  const c = await control([{ id: 7, token_version: 0, activo: false }]);
  assert.equal(c.comprobar({ id: 7, tv: 0 }, "/api/facturas").codigo, "cuenta_inactiva");
  assert.equal(c.comprobar({ id: 7, tv: 0 }, "/api/auth/me").codigo, "cuenta_inactiva");
});

test("con permisos cambiados, /api/auth/me sí deja renovar; un token más nuevo que la copia vale", async () => {
  const c = await control([{ id: 7, token_version: 3, activo: true }]);
  assert.equal(c.comprobar({ id: 7, tv: 1 }, "/api/auth/me"), null);
  assert.equal(c.comprobar({ id: 7, tv: 4 }, "/api/facturas"), null);
});

test("usuarios aún no copiados y fallos de la base no bloquean ni sueltan a nadie", async () => {
  let fallar = false;
  const c = crearControlSesiones({ leer: async () => { if (fallar) throw new Error("caída"); return [{ id: 1, token_version: 5, activo: true }]; } });
  assert.equal(c.comprobar({ id: 1, tv: 0 }), null, "sin cargar, no se comprueba");
  await c.refrescar(); fallar = true; await c.refrescar();
  assert.equal(c.comprobar({ id: 1, tv: 0 }, "/x").codigo, "permisos_cambiados", "se conserva la copia anterior");
  assert.equal(c.comprobar({ id: 99, tv: 0 }, "/x"), null);
});

test("server.js: comprueba la sesión antes del rol y firma tv en login, cambio de contraseña y /me", () => {
  const src = readFileSync(new URL("../../server.js", import.meta.url), "utf8");
  assert.match(src, /const revocada = sesiones\.comprobar\(payload, req\.path\);/);
  // 4: login, cambio de contraseña, /me y el pase de 15 min para cambiar la de ejemplo (dic 2026).
  assert.equal((src.match(/tv: versionToken\(/g) || []).length, 5);
  assert.match(src, /payload\.solo_cambiar && req\.originalUrl/);
});
