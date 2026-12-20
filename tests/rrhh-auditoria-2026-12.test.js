// Candados de la auditoría de RR.HH. (18 dic 2026). Leen server.js como texto (mismo patrón que
// el resto de tests de introspección) y prueban la parte pura donde la hay.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { sanearSolicitud } from "../src/modules/rrhh/ausencias.js";

const server = readFileSync(new URL("../server.js", import.meta.url), "utf8");
const bloque = (desde, hasta) => { const i = server.indexOf(desde); return server.slice(i, server.indexOf(hasta, i + desde.length)); };

test("fichaje de la tablet: candado por persona, hora tomada dentro y diferido juzgado a su hora", () => {
  const b = bloque('app.post("/api/fichar/:token/evento"', "// ── Kiosco: validar un cupón");
  assert.match(b, /pg_advisory_xact_lock\(4242, \$1::int\)/);
  assert.ok(b.indexOf("pg_advisory_xact_lock(4242") < b.indexOf("if (!enDiferido) { cuando = Date.now();"), "la hora se toma después del candado");
  assert.match(b, /todos\.filter\(\(e\) => Number\(e\.epoch_ms\) <= cuando\)/);
  assert.match(b, /clienteMs > sesion\.expMs \+ MARGEN/, "el diferido solo vale dentro de la sesión del PIN");
  assert.match(b, /activoAhora\(worker/, "quien está de baja no ficha");
  assert.match(b, /kioscoCupo\(req, res, "evento", 120\)/);
});

test("PIN: comprobación serializada por persona y bloqueo de quien no está en plantilla", () => {
  const b = bloque('app.post("/api/fichar/:token/pin"', 'app.post("/api/fichar/:token/evento"');
  assert.match(b, /FROM users WHERE id = \$1 FOR UPDATE/);
  assert.ok(b.indexOf("FOR UPDATE") < b.indexOf("bcrypt.compare"), "el candado va antes de comparar");
  assert.match(b, /activoAhora\(worker, hoyISO\(\)\)/);
  assert.match(b, /kioscoCupo\(req, res, "pin", 90\)/);
});

// Aprobar y rechazar sigue siendo de Dirección. Quitar días (aprobados o no) lo puede hacer el
// encargado mientras no hayan pasado — decisión de Uriel, dic 2026.
test("vacaciones, permisos y asuntos propios: aprueba Dirección; el encargado solo quita días que no han pasado", () => {
  const resolver = bloque('app.post("/api/horarios/ausencia/:id/resolver"', "app.");
  assert.match(server, /AUS_APRUEBA_DIRECCION\.includes\(a\.tipo\) && !\["direccion", "rrhh"\]\.includes\(req\.user\.rol\)/);
  assert.match(server, /const AUS_APRUEBA_DIRECCION = \["vacaciones", "permiso", "asuntos_propios", TIPO_DIA_LIBRE\]/);
  const borrar = bloque('app.delete("/api/horarios/ausencia/:id"', "\n});");
  assert.match(borrar, /puedeQuitar\(/);
  const quitar = bloque('app.post("/api/horarios/ausencia/:id/quitar"', "\n});");
  assert.match(quitar, /puedeQuitar\(/);
  const crear = bloque('app.post("/api/horarios/ausencia",', "\n});");
  assert.match(crear, /if \(estado === "aprobada" && !puedeAprobar\) estado = "pendiente"/);
  assert.ok(resolver.length > 0);
});

test("las fechas imposibles no entran: solicitud del trabajador, fichaje a mano y validar", () => {
  assert.match(sanearSolicitud({ tipo: "vacaciones", desde: "2027-02-30", hasta: "2027-03-02" }).error || "", /no existe/);
  assert.ok(!sanearSolicitud({ tipo: "vacaciones", desde: "2027-02-27", hasta: "2027-03-02" }, { hoy: "2027-01-10" }).error);
  assert.ok((server.match(/if \(!fechaIsoValida\(dia\)\) return res\.status\(400\)/g) || []).length >= 3);
});

test("anular un fichaje solo marca lo que nadie ha anulado ya", () => {
  assert.match(server, /UPDATE fic_eventos SET anulado_por = \$1 WHERE id = \$2 AND anulado_por IS NULL/);
});
