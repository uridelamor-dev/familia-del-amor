import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { crearContextoTx } from "../src/modules/db/transaccion-contexto.js";

function poolFalso() {
  const log = []; let liberadas = 0;
  const cliente = { query: async (sql) => { log.push("tx:" + sql); if (sql === "FALLA") throw new Error("fallo"); return { rows: [] }; },
    release: () => { liberadas++; } };
  return { log, get liberadas() { return liberadas; },
    connect: async () => cliente, query: async (sql) => { log.push("pool:" + sql); return { rows: [] }; } };
}

test("dentro de la transacción las consultas van por su conexión; fuera, al pool", async () => {
  const pool = poolFalso(); const tx = crearContextoTx(pool);
  await tx.ejecutor().query("A");
  await tx.enTransaccion(async () => { await tx.ejecutor().query("B"); await Promise.resolve(); await tx.ejecutor().query("C"); });
  await tx.ejecutor().query("D");
  assert.deepEqual(pool.log, ["pool:A", "tx:BEGIN", "tx:B", "tx:C", "tx:COMMIT", "pool:D"]);
  assert.equal(pool.liberadas, 1);
});

test("si algo falla se deshace todo y se libera la conexión", async () => {
  const pool = poolFalso(); const tx = crearContextoTx(pool);
  await assert.rejects(tx.enTransaccion(async () => { await tx.ejecutor().query("B"); await tx.ejecutor().query("FALLA"); }));
  assert.deepEqual(pool.log, ["tx:BEGIN", "tx:B", "tx:FALLA", "tx:ROLLBACK"]);
  assert.equal(pool.liberadas, 1);
});

test("una transacción dentro de otra se suma a la de fuera", async () => {
  const pool = poolFalso(); const tx = crearContextoTx(pool);
  await tx.enTransaccion(() => tx.enTransaccion(() => tx.ejecutor().query("B")));
  assert.deepEqual(pool.log, ["tx:BEGIN", "tx:B", "tx:COMMIT"]);
});

test("validar una jornada, auditarla y apuntarla en la bolsa van en una sola transacción", () => {
  const src = readFileSync(new URL("../server.js", import.meta.url), "utf8");
  assert.match(src, /async function ficEscribirValidacion\(datos\) \{\s*return txDb\.enTransaccion\(\(\) => ficEscribirValidacionTx\(datos\)\);/);
  for (const f of ["dbGet", "dbAll", "dbRun"]) {
    const i = src.indexOf(`async function ${f}(sql`);
    assert.match(src.slice(i, i + 160), /txDb\.ejecutor\(\)\.query/, `${f} debe respetar la transacción en curso`);
  }
});
