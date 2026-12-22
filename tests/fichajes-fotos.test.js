import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fotoValida, fotosDeTramos, VEN_FOTOS } from "../src/modules/fichajes/fotos.js";
const lee = (r) => readFileSync(new URL("../" + r, import.meta.url), "utf8");
const server = lee("server.js"), tablet = lee("public/fichar.js"), camara = lee("public/fichar-foto.js");

test("solo se acepta un JPEG de tamaño razonable", () => {
  const b = (n) => { const x = Buffer.alloc(n, 1); x.set([0xff, 0xd8, 0xff]); x.set([0xff, 0xd9], n - 2); return x.toString("base64"); };
  assert.ok(fotoValida(b(20000)));
  for (const mal of [null, {}, "", "<svg>", b(100), b(90 * 1024), Buffer.alloc(5000, 1).toString("base64")]) assert.equal(fotoValida(mal), null);
});
test("cada foto va con su tramo, y sin fotos no hay ojo", () => {
  const t = [{ idInicio: 1, idFin: 2 }, { idInicio: "3", idFin: null }];
  assert.deepEqual(fotosDeTramos(t, new Set([1, 3])), [{ inicio: 1, fin: null }, { inicio: 3, fin: null }]);
  assert.equal(fotosDeTramos(t, new Set()), null);
});
test("las fotos son solo de Dirección y RR. HH.", () => {
  assert.deepEqual(VEN_FOTOS, ["direccion", "rrhh"]);
  assert.match(server, /app\.get\("\/api\/fichajes\/foto\/:id", requireAuth\(VEN_FOTOS\)/);
  assert.match(server, /VEN_FOTOS\.includes\(req\.user\.rol\)\s*\?\s*await ficFotos\.conFoto/);
  assert.match(server, /app\.put\("\/api\/fichajes\/fotos", requireAuth\(FICHAJES_SOLO_DIRECCION\)/);
});
test("la foto nunca frena el fichaje, no se hace en los descansos y «No soy yo» la tira", () => {
  assert.match(tablet, /conFoto = estado\.foto && \(tipo === "entrada" \|\| tipo === "salida"\)/);
  assert.match(tablet, /if \(u\.fotoId\) FicFoto\.olvidar\(u\.fotoId\)/);
  assert.match(server, /if \(anulados\) await ficFotos\.olvidar\(ids\)/);
  assert.match(camara, /BASE = "fichar-fotos"/);
});
test("nadie compara caras: no hay reconocimiento facial", () => {
  for (const f of [camara, lee("src/modules/fichajes/fotos.js")]) assert.doesNotMatch(f, /FaceDetector|face-api|embedding|landmark/i);
});
