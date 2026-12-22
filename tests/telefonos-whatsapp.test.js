import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { proponerTelefonos, parecido, telefonoLegible } from "../src/modules/rrhh/telefonos-whatsapp.js";

const L = "La Tapeta - Lloret";
const g = (miembros, locales = [L]) => [{ nombre: "Grupo", locales, miembros }];

test("propone solo cuando hay un único número y una única persona", () => {
  const [a] = proponerTelefonos([{ id: 1, nombre: "Edimar C. Pedraza", local: L }], g([{ telefono: "34600112233", nombre: "Edimar Pedraza" }, { telefono: "34611111111", nombre: "Pan" }]));
  assert.deepEqual([a.propuesta, a.segura], ["34600112233", true]);
  const dos = proponerTelefonos([{ id: 1, nombre: "Maria Pino", local: L }, { id: 2, nombre: "María Padillo", local: L }], g([{ telefono: "34600112233", nombre: "Maria" }]));
  assert.deepEqual(dos.map((x) => x.propuesta), [null, null]);
  const rep = proponerTelefonos([{ id: 1, nombre: "Ana Gil", local: L }], g([{ telefono: "34600112233", nombre: "Ana" }, { telefono: "34600112234", nombre: "Ana" }]));
  assert.equal(rep[0].propuesta, null);
  assert.equal(rep[0].opciones.length, 2);
});
test("con solo el nombre avisa, y un apellido suelto no vale", () => {
  const [a] = proponerTelefonos([{ id: 1, nombre: "Andres Soto", local: L }], g([{ telefono: "34600112233", nombre: "Andrés ⚽" }]));
  assert.deepEqual([a.propuesta, a.segura], ["34600112233", false]);
  assert.equal(parecido("Andres Soto", "Soto"), 0);
});
test("no ofrece números que ya son de alguien, ni el nuestro, ni los de otro local", () => {
  const p = [{ id: 1, nombre: "Ana Gil", local: L }, { id: 2, nombre: "Carlos Vacas", local: L, telefono: "+34 600 11 22 33" }];
  const [a] = proponerTelefonos(p, [...g([{ telefono: "34600112233", nombre: "Ana" }, { telefono: "34699999999", nombre: "Reservas" }]), ...g([{ telefono: "34622222222", nombre: "Ana Gil" }], ["Oficina"])], ["34699999999"]);
  assert.deepEqual(a.opciones, []);
});
test("los números se leen bien", () => {
  assert.equal(telefonoLegible("34600112233"), "600 112 233");
  assert.equal(telefonoLegible("573001112233"), "+573001112233");
});
test("leer los grupos no manda mensajes y es solo de Dirección y no sale en el panel", () => {
  const wa = readFileSync(new URL("../whatsapp.js", import.meta.url), "utf8");
  const f = wa.slice(wa.indexOf("export async function miembrosDeGrupos"), wa.indexOf("export async function getGroups"));
  assert.ok(f.length > 200); assert.doesNotMatch(f, /sendMessage|enviarDesdeAplicacion/);
  const s = readFileSync(new URL("../server.js", import.meta.url), "utf8");
  assert.match(s, /registrarTelefonosWhatsapp\(app, \{\s*auth: requireAuth\(\["direccion"\]\)/);
  assert.doesNotMatch(readFileSync(new URL("../public/panel/app.js", import.meta.url), "utf8"), /telefonos-whatsapp|rr-telefonos/);
});
