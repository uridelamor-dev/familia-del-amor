// Transacciones que «heredan» las funciones de siempre (dbGet, dbAll, dbRun).
//
// El problema: buena parte del servidor escribe con dbGet/dbRun, que van al pool. Para que
// varias escrituras sean todo-o-nada hacía falta reescribir cada función para que recibiera
// una conexión. Con esto no: dentro de `enTransaccion(fn)`, cualquier dbGet/dbRun que se
// llame —aunque sea tres funciones más abajo— usa la conexión de la transacción.
//
// AsyncLocalStorage viene con Node: no es una dependencia nueva.
import { AsyncLocalStorage } from "node:async_hooks";

export function crearContextoTx(pool) {
  const actual = new AsyncLocalStorage();
  // A quién mandar una consulta: la transacción en curso o, fuera de ella, el pool.
  const ejecutor = () => actual.getStore() || pool;
  async function enTransaccion(fn) {
    // Anidada: se suma a la de fuera. Una sola transacción, un solo COMMIT.
    if (actual.getStore()) return fn(actual.getStore());
    const c = await pool.connect();
    try {
      await c.query("BEGIN");
      const r = await actual.run(c, () => fn(c));
      await c.query("COMMIT");
      return r;
    } catch (e) {
      try { await c.query("ROLLBACK"); } catch { /* la conexión ya se cae: se descarta abajo */ }
      throw e;
    } finally {
      c.release();
    }
  }
  return { ejecutor, enTransaccion, dentro: () => !!actual.getStore() };
}
