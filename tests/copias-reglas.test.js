import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs"; import os from "node:os"; import path from "node:path";
import { avisoCopias, copiasQueSobran, driveJusto, tocaCopia } from "../src/modules/copias/reglas.js";
import { FUENTES_AVISOS, fuentesDeUsuario } from "../src/modules/avisos/bandeja.js";
import { crearArchivosPrivados } from "../src/modules/rrhh/archivos-privados.js";

const H = 3600000, T = Date.parse("2027-03-10T03:00:00Z"), hace = (h) => new Date(T - h * H).toISOString();
const reloj = { fecha: "2027-03-10", hora: 4 };
test("toca de madrugada, una al día, con tres intentos separados", () => {
  assert.equal(tocaCopia([], reloj, T), true);
  assert.equal(tocaCopia([], { ...reloj, hora: 13 }, T), false); assert.equal(tocaCopia([], { ...reloj, hora: 3 }, T), false);
  const mal = (h) => ({ dia: "2027-03-10", estado: "mal", empezada: hace(h) });
  assert.equal(tocaCopia([mal(0.2)], reloj, T), false); assert.equal(tocaCopia([mal(0.6)], reloj, T), true);
  assert.equal(tocaCopia([mal(3), mal(2), mal(1)], reloj, T), false);
  assert.equal(tocaCopia([{ dia: "2027-03-10", estado: "bien", empezada: hace(1) }], reloj, T), false);
  assert.equal(tocaCopia([{ dia: "2027-03-09", estado: "haciendo", empezada: hace(0.5) }], reloj, T), false);
});
test("se quedan 30 días y la primera de cada mes; la última no se borra nunca", () => {
  const todas = Array.from({ length: 500 }, (_, i) => { const d = new Date(T - i * 24 * H).toISOString(); return { id: 500 - i, dia: d.slice(0, 10), empezada: d, estado: "bien", archivo: "f" + i }; });
  const fuera = new Set(copiasQueSobran(todas).map((c) => c.id)), quedan = todas.filter((c) => !fuera.has(c.id));
  assert.ok(todas.slice(0, 30).every((c) => !fuera.has(c.id)));
  assert.equal(quedan.length, 30 + 11); // el 1 de marzo ya está entre los 30 días
  assert.ok(quedan.slice(30).every((c) => c.dia.endsWith("-01")));
  const justo = copiasQueSobran(todas, { justo: true }); assert.equal(500 - justo.length, 7 + 3); assert.ok(!justo.some((c) => c.id === 500));
  assert.deepEqual(copiasQueSobran([todas[0]], { justo: true }), []);
  assert.deepEqual(copiasQueSobran([{ ...todas[400], estado: "mal" }, ...todas.slice(0, 3)]), []);
});
test("Drive justo: cuando no cabrían diez más", () => {
  assert.equal(driveJusto({ limit: "1000", usage: "500" }, 60), true); assert.equal(driveJusto({ limit: "1000", usage: "300" }, 60), false); assert.equal(driveJusto({ usage: "5" }, 60), false); assert.equal(driveJusto(null, 60), false);
});
test("avisa si una noche no se hace, y no por un intento suelto", () => {
  const c = (h, estado) => ({ estado, empezada: hace(h) });
  assert.equal(avisoCopias([], T), null); assert.equal(avisoCopias([c(1, "mal"), c(24, "bien")], T), null);
  assert.match(avisoCopias([c(7, "mal"), c(31, "bien")], T).titulo, /un día sin/); assert.match(avisoCopias([c(75, "bien")], T).titulo, /3 días/);
  assert.match(avisoCopias([c(6, "mal")], T).titulo, /no se ha podido/);
  assert.ok(FUENTES_AVISOS.copias); assert.ok(fuentesDeUsuario({ rol: "direccion" }).includes("copias"));
  for (const rol of ["encargado", "rrhh", "contabilidad", "marketing"]) assert.ok(!fuentesDeUsuario({ rol }).includes("copias"));
});
test("un documento de personal sobrevive a que se vacíe el disco", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "priv-")), base = new Map();
  const q = async (s, [n, d]) => { if (s.startsWith("INSERT")) base.set(n, d); if (s.startsWith("DELETE")) base.delete(n); return { rows: base.has(n) ? [{ datos: base.get(n) }] : [] }; };
  const a = crearArchivosPrivados({ dir, q });
  fs.writeFileSync(path.join(dir, "dni.pdf"), "hola"); await a.guardar("dni.pdf");
  fs.rmSync(dir, { recursive: true });
  assert.equal(fs.readFileSync(await a.ruta("dni.pdf"), "utf8"), "hola"); assert.equal(await a.ruta("otro.pdf"), null); assert.equal(await a.ruta("../../../etc/passwd"), null);
  await a.borrar("dni.pdf"); assert.equal(await a.ruta("dni.pdf"), null);
});
test("va en otro proceso: si se cae, se dice por qué y el panel sigue", async () => {
  const { EventEmitter } = await import("node:events"), { aparte } = await import("../src/modules/copias/servicio.js");
  const falso = (codigo, err) => (cmd, args) => { const h = new EventEmitter(); h.stderr = new EventEmitter(); h.kill = () => {}; assert.ok(args.some((x) => x.endsWith("scripts/copia-seguridad.mjs"))); setImmediate(() => { if (err) h.stderr.emit("data", err); h.emit("close", codigo, codigo === null ? "SIGKILL" : null); }); return h; };
  await aparte(["hacer", 3], { lanzar: falso(0) });
  await assert.rejects(aparte(["hacer", 3], { lanzar: falso(1, "uno\nDrive ha contestado 500\n") }), /^Error: Drive ha contestado 500$/);
  await assert.rejects(aparte(["probar"], { lanzar: falso(null) }), /SIGKILL/);
  assert.match(fs.readFileSync(new URL("../server.js", import.meta.url), "utf8"), /ejecutar: \(\.\.\.a\) => copiaAparte/);
});
test("cableado: nada de personal se guarda solo en disco ni se abre sin sesión", () => {
  const s = fs.readFileSync(new URL("../server.js", import.meta.url), "utf8");
  assert.equal(s.match(/await archivosPrivados\.guardar\(req\.file\.filename\)/g).length, 2);
  assert.match(s, /app\.get\("\/api\/hr\/applications\/:id\/cv", requireAuth\(\["rrhh", "direccion"\]\)/);
  assert.ok(!/cv_url = req\.file \? `\/uploads/.test(s)); assert.match(s, /if\(PROD\)setInterval\(\(\)=>copiasPanel\.tick/);
});
