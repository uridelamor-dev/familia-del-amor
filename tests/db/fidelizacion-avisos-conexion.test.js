import { test, describe, before, after } from "node:test";
import assert from "node:assert/strict";
import { conEsquema, disponible, motivoSalto } from "../helpers/pgtmp.js";
import { ensureSchemaFidelizacion } from "../../src/modules/fidelizacion/schema.js";
import { avisosConexion, SQL_CONEXIONES } from "../../src/modules/fidelizacion/avisos-conexion.js";
import { caducidadDesde, estadoIntegracion } from "../../src/modules/fidelizacion/agora.js";

const AHORA = "2026-12-23T23:00:00+01:00";
const viva = { local: "La Tapeta - Lloret", activo: true, activada_en: "2026-09-10", workplace_confirmado_en: "2026-09-11", ultima_factura: "2026-12-20T10:00:00+01:00" };
const av = (x) => avisosConexion([{ ...viva, ...x }], { ahora: AHORA });

test("una clave nueva no caduca", () => assert.equal(caducidadDesde(AHORA), null));
test("avisa si está caducada, apagada, anulada o la caja usa la antigua", () => {
  for (const x of [{ caduca_en: "2026-12-09" }, { activo: false }, { revocado_en: "2026-12-01" }, { rechazo: "2026-12-22" }]) {
    const [a] = av(x); assert.equal(a.sev, "crit"); assert.match(a.titulo, /no funciona en Lloret/);
  }
});
test("si va bien o no se ha estrenado, silencio; 30 días sin tickets, una nota", () => {
  assert.deepEqual(av({}), []);
  assert.deepEqual(av({ ultima_factura: null, activo: false }), []);
  const [a] = av({ ultima_factura: "2026-10-01T13:57:00+02:00" });
  assert.equal(a.sev, "info"); assert.match(a.detalle, /01\/10\/2026/);
});

describe("con base de datos", { skip: await disponible() ? false : motivoSalto() }, () => {
  let db;
  before(async () => { db = await conEsquema(); await db.run(`CREATE TABLE IF NOT EXISTS pro_qr (id SERIAL PRIMARY KEY)`); await ensureSchemaFidelizacion(db); });
  after(async () => { if (db) await db.fin(); });
  test("las caducadas vuelven a valer; una anulada sigue anulada", async () => {
    await db.run(`INSERT INTO fid_integraciones (local, token_hash, activo, creado_en, caduca_en, revocado_en) VALUES
      ('La Tapeta - Lloret','a',TRUE,'2026-09-10','2026-12-09T14:47:24.000Z',NULL),
      ('La Tapeta - Girona','b',TRUE,'2026-08-10','2026-11-09T14:47:24.000Z','2026-09-28')`);
    await ensureSchemaFidelizacion(db);
    const f = await db.all(`SELECT * FROM fid_integraciones ORDER BY token_hash`);
    assert.equal(estadoIntegracion(f[0], { ahora: AHORA }).ok, true);
    assert.equal(estadoIntegracion(f[1], { ahora: AHORA }).motivo, "revocada");
  });
  test("la consulta coge la última clave y el rechazo solo si no hubo después una lectura buena", async () => {
    await db.run(`INSERT INTO fid_validaciones (local, resultado, creado_en) VALUES ('La Tapeta - Lloret','caducada','2026-12-10'),('La Tapeta - Lloret','ok','2026-12-24')`);
    const una = async () => (await db.raw(SQL_CONEXIONES, [["La Tapeta - Lloret"]])).rows[0];
    assert.equal((await una()).rechazo, null);
    await db.run(`INSERT INTO fid_validaciones (local, resultado, creado_en) VALUES ('La Tapeta - Lloret','revocada','2026-12-25')`);
    assert.equal((await una()).rechazo, "2026-12-25");
    assert.equal((await db.raw(SQL_CONEXIONES, [[]])).rows.length, 2);
  });
});
