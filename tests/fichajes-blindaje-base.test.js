import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const schema = readFileSync(new URL("../src/modules/fichajes/schema.js", import.meta.url), "utf8");

test("la base impide modificar o borrar fichajes, salvo marcar anulado_por una vez", () => {
  assert.match(schema, /CREATE TRIGGER fic_eventos_inmutable BEFORE UPDATE OR DELETE ON fic_eventos/);
  assert.match(schema, /to_jsonb\(NEW\) - 'anulado_por'\) IS DISTINCT FROM \(to_jsonb\(OLD\) - 'anulado_por'\)/);
  assert.match(schema, /OLD\.anulado_por IS NOT NULL/);
});

test("la bolsa de horas solo admite añadir filas, también frente a TRUNCATE", () => {
  assert.match(schema, /CREATE TRIGGER fic_bolsa_solo_anadir BEFORE UPDATE OR DELETE ON fic_bolsa_movimientos/);
  assert.match(schema, /BEFORE TRUNCATE ON fic_bolsa_movimientos/);
  assert.match(schema, /BEFORE TRUNCATE ON fic_eventos/);
});
