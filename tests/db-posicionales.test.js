import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { aPosicionales } from "../src/modules/db/posicionales.js";

test("numera los ? de la consulta en orden", () => {
  assert.equal(aPosicionales("SELECT * FROM t WHERE a = ? AND b = ANY(?)"), "SELECT * FROM t WHERE a = $1 AND b = ANY($2)");
});

test("no toca el ? de una expresión regular ni de un texto", () => {
  assert.equal(aPosicionales("SELECT substring(d from 'uds?') FROM t WHERE x = ?"), "SELECT substring(d from 'uds?') FROM t WHERE x = $1");
  assert.equal(aPosicionales("WHERE d ~* 'ous?' AND l = ?"), "WHERE d ~* 'ous?' AND l = $1");
  assert.equal(aPosicionales("SELECT 'it''s ?' , ?"), "SELECT 'it''s ?' , $1");
  assert.equal(aPosicionales("SELECT E'a\\'?' , ?"), "SELECT E'a\\'?' , $1");
});

test("no toca comentarios, identificadores ni textos con dólar", () => {
  assert.equal(aPosicionales("SELECT 1 -- ¿y esto?\nWHERE a = ?"), "SELECT 1 -- ¿y esto?\nWHERE a = $1");
  assert.equal(aPosicionales("SELECT /* ¿? /* anidado? */ */ ?"), "SELECT /* ¿? /* anidado? */ */ $1");
  assert.equal(aPosicionales('SELECT "col?" FROM t WHERE a = ?'), 'SELECT "col?" FROM t WHERE a = $1');
  assert.equal(aPosicionales("SELECT $$a?b$$, $f$x?$f$, ?"), "SELECT $$a?b$$, $f$x?$f$, $1");
});

test("los $1 ya escritos se dejan como están", () => {
  assert.equal(aPosicionales("WHERE a = $1 AND b = $2"), "WHERE a = $1 AND b = $2");
});

test("server.js traduce con este módulo y no con un reemplazo ciego", () => {
  const src = readFileSync(new URL("../server.js", import.meta.url), "utf8");
  const fn = src.slice(src.indexOf("function toPositional"), src.indexOf("function toPositional") + 200);
  assert.match(fn, /aPosicionales\(/);
  assert.doesNotMatch(fn, /replace\(\/\\\?\/g/);
});
