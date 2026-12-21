import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { ultimoDomingoAcabado, domingosRecientes, validarHastaRevision, revisionVigente, movimientosVisibles } from "../src/modules/fichajes/bolsa-revisada.js";

test("último domingo acabado: el de la semana pasada si hoy es domingo", () => {
  assert.equal(ultimoDomingoAcabado("2027-01-13"), "2027-01-10"); // miércoles
  assert.equal(ultimoDomingoAcabado("2027-01-10"), "2027-01-03"); // domingo: aún no ha acabado
  assert.equal(ultimoDomingoAcabado("2027-01-11"), "2027-01-10"); // lunes
  assert.deepEqual(domingosRecientes("2027-01-13", 3), ["2027-01-10", "2027-01-03", "2026-12-27"]);
});

test("solo se revisan semanas acabadas, y por domingos", () => {
  assert.equal(validarHastaRevision("2027-01-10", "2027-01-11").ok, true);
  assert.equal(validarHastaRevision("2027-01-10", "2027-01-10").ok, false);
  assert.equal(validarHastaRevision("2027-01-08", "2027-01-20").ok, false);
  assert.equal(validarHastaRevision("2027-02-31", "2027-03-20").ok, false);
});

test("manda la última revisión, también si va hacia atrás", () => {
  assert.equal(revisionVigente([]), null);
  assert.equal(revisionVigente([{ id: 1, hasta: "2027-01-10" }, { id: 2, hasta: "2027-01-03" }]).hasta, "2027-01-03");
});

test("el trabajador solo ve lo revisado; sin revisión, nada", () => {
  const movs = [{ dia: "2027-01-10", minutos: 60 }, { dia: "2027-01-17", minutos: 30 }];
  assert.deepEqual(movimientosVisibles(movs, null), []);
  assert.deepEqual(movimientosVisibles(movs, "2027-01-10").map((m) => m.minutos), [60]);
});

test("Mi bolsa y Mis fichajes filtran el saldo por la revisión", () => {
  const s = fs.readFileSync(new URL("../server.js", import.meta.url), "utf8");
  const miBolsa = s.slice(s.indexOf('app.get("/api/mi-bolsa"'), s.indexOf('app.post("/api/mis-ausencias"'));
  assert.match(miBolsa, /movimientosVisibles\(todos, revisadaHasta\)/);
  const miReg = s.slice(s.indexOf('app.get("/api/mi-registro"'), s.indexOf('app.get("/api/mi-registro/csv"'));
  assert.match(miReg, /saldoBolsa: saldoDe\(movimientosVisibles\(/);
  assert.match(s, /app\.post\("\/api\/fichajes\/bolsa\/revisada", requireAuth\(\["direccion", "rrhh"\]\)/);
});
