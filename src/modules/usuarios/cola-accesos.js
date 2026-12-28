// Los accesos salen de UNO EN UNO, con un par de minutos entre ellos (28 dic 2026): once seguidos en 75 segundos, casi iguales y
// con enlace, acabaron con WhatsApp restringido. El botón los pone en esta cola y se puede seguir con otra persona.
// Aquí nunca se guarda la contraseña ni el PIN: se leen de la ficha al enviar.
// Se reclama antes de enviar y un envío incierto NO se repite solo: queda en «revisar».
export const COLA_ACCESOS_SCHEMA = `CREATE TABLE IF NOT EXISTS accesos_cola(id SERIAL PRIMARY KEY, worker_id INTEGER NOT NULL, estado TEXT NOT NULL DEFAULT 'espera',
 motivo TEXT, autor TEXT NOT NULL, creado_en TIMESTAMPTZ NOT NULL DEFAULT NOW(), desde TIMESTAMPTZ NOT NULL DEFAULT NOW(), intento_en TIMESTAMPTZ);
CREATE UNIQUE INDEX IF NOT EXISTS idx_accesos_cola_uno ON accesos_cola(worker_id) WHERE estado IN ('espera','enviando');`;

/** Entre uno y otro: de minuto y medio a dos y medio, nunca el mismo rato. */
export const esperaAcceso = (azar = Math.random) => 90 + Math.round(azar() * 60);

export function crearColaAccesos({ pool, listo, datos, enviar, apuntar = async () => {}, azar = Math.random }) {
  let ocupado = false;
  return {
    /** Lo pone en la cola (o encuentra el que ya esperaba) y dice cuántos tiene delante. */
    async poner(workerId, autor) {
      await pool.query(`INSERT INTO accesos_cola(worker_id,autor,desde) VALUES($1,$2,GREATEST(NOW(),
        COALESCE((SELECT max(intento_en) FROM accesos_cola WHERE estado IN ('enviado','revisar')),'-infinity'::timestamptz)+make_interval(secs=>$3))) ON CONFLICT DO NOTHING`, [workerId, autor, esperaAcceso(azar)]);
      const { rows: [r] } = await pool.query(`SELECT count(*)::int AS delante FROM accesos_cola WHERE estado IN ('espera','enviando')
        AND id < (SELECT max(id) FROM accesos_cola WHERE worker_id=$1 AND estado IN ('espera','enviando'))`, [workerId]);
      return r.delante;
    },
    async ultimo(workerId) {
      return (await pool.query("SELECT estado,motivo,COALESCE(intento_en,creado_en) AS cuando FROM accesos_cola WHERE worker_id=$1 ORDER BY id DESC LIMIT 1", [workerId])).rows[0] || null;
    },
    async procesar() {
      if (ocupado || !listo()) return;
      ocupado = true;
      try {
        await pool.query("UPDATE accesos_cola SET estado='revisar',motivo='No se sabe si le llegó' WHERE estado='enviando' AND intento_en<NOW()-INTERVAL '5 minutes'");
        const { rows: [r] } = await pool.query(`UPDATE accesos_cola SET estado='enviando',intento_en=NOW() WHERE id=(
          SELECT id FROM accesos_cola WHERE estado='espera' AND desde<=NOW() AND NOT EXISTS(SELECT 1 FROM accesos_cola WHERE estado='enviando')
          ORDER BY id FOR UPDATE SKIP LOCKED LIMIT 1) RETURNING id,worker_id,autor`);
        if (!r) return;
        let estado = "revisar", motivo = "No se sabe si le llegó", d = null;
        try { d = await datos(r.worker_id); } catch { d = { motivo: "No se han podido leer sus datos" }; }
        if (d?.motivo || !d?.texto) { estado = "fallo"; motivo = d?.motivo || "No se han podido leer sus datos"; }
        else try { await enviar(d.telefono, d.texto); estado = "enviado"; motivo = null; } catch { /* sin apuntar el error: podría llevar el mensaje */ }
        await pool.query("UPDATE accesos_cola SET estado=$1,motivo=$2 WHERE id=$3", [estado, motivo, r.id]);
        // Los que esperan, no antes de ese rato. También tras un envío dudoso: si WhatsApp se queja, menos prisa.
        if (estado !== "fallo") await pool.query("UPDATE accesos_cola SET desde=GREATEST(desde,NOW()+make_interval(secs=>$1)) WHERE estado='espera'", [esperaAcceso(azar)]);
        if (estado === "enviado") await Promise.resolve(apuntar(r)).catch(() => {});
      } finally { ocupado = false; }
    },
  };
}
