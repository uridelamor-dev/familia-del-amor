// LO QUE FALTA POR PONER EN RR. HH., PREGUNTADO (31 dic 2026, pedido de Uriel). Puro.
// A Nerea le llega un WhatsApp corto con el enlace a /pendientes/. Allí sale UNA pregunta por pantalla; lo contestado va
// derecho a la ficha y no vuelve a salir. Primero lo que corre (`URGE`): quién no ficha, horas de contrato y teléfono.
// Solo cuando eso está a cero sale lo demás (nombre completo y primer día), para que la lista nunca asuste.
export const PENDIENTES_RRHH_SCHEMA = `
CREATE TABLE IF NOT EXISTS rrhh_pendientes_dichos (
 id SERIAL PRIMARY KEY, worker_id INTEGER NOT NULL, tipo TEXT NOT NULL, dicho TEXT NOT NULL, hasta TEXT, autor TEXT NOT NULL,
 creado_en TIMESTAMPTZ NOT NULL DEFAULT NOW());
CREATE INDEX IF NOT EXISTS idx_rrhh_pendientes_dichos ON rrhh_pendientes_dichos (worker_id, tipo, id);
CREATE TABLE IF NOT EXISTS rrhh_pendientes_avisos (clave TEXT PRIMARY KEY, estado TEXT NOT NULL, creado_en TIMESTAMPTZ NOT NULL DEFAULT NOW());`;

export const URGE = ["sigue", "horas", "telefono"], LUEGO = ["nombre", "inicio"];
export const TIPOS = [...URGE, ...LUEGO];
const DIAS_CALLADO = 30, DIAS_NUEVO = 7;
const dia = (v) => String(v || "").slice(0, 10);
export const masDias = (f, n) => { const d = new Date(f + "T12:00:00Z"); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };

/** Lo que le falta a una persona, sin mirar aún qué se ha contestado. */
export function faltaDe(p, hoy) {
  const alta = dia(p.fecha_alta), creada = dia(p.creado_en), r = [];
  // Recién llegado, o aún por llegar: es normal que no haya fichado.
  if (!p.ha_fichado && !p.ausente && alta <= masDias(hoy, -DIAS_NUEVO) && creada <= masDias(hoy, -DIAS_NUEVO)) r.push("sigue");
  if (!p.tiene_horas && p.tipo_jornada !== "por_horas") r.push("horas");
  if (!String(p.telefono || "").replace(/\D/g, "")) r.push("telefono");
  if (String(p.nombre || "").trim().split(/\s+/).length < 2) r.push("nombre");
  // La fecha de alta es la del día en que se creó la ficha: casi nunca es la de verdad. O él ha dicho otra.
  if (!p.alta_sabida && (p.inicio_dicho || (alta && alta === creada))) r.push("inicio");
  return r;
}

/**
 * Las preguntas que tocan. `dichos`: lo último que se contestó de cada cosa, { "id:tipo": { dicho, hasta } }.
 * «No lo sé» (sin fecha) deja de salirle a RR. HH. y pasa a Dirección. `para`: "rrhh" o "direccion".
 */
export function preguntas(personas, dichos, { hoy, para = "rrhh" }) {
  const todas = [];
  for (const p of personas) for (const tipo of faltaDe(p, hoy)) {
    const d = dichos[`${p.id}:${tipo}`], duda = !!d && d.dicho === "no_se" && !d.hasta;
    if (para === "direccion" ? !duda : duda || (d?.hasta && d.hasta > hoy)) continue;
    todas.push({ worker_id: p.id, tipo, nombre: p.nombre, local: p.local, fecha_alta: dia(p.fecha_alta) || null, inicio_dicho: p.inicio_dicho || null });
  }
  const orden = (q) => TIPOS.indexOf(q.tipo);
  todas.sort((a, b) => String(a.local).localeCompare(String(b.local), "es") || String(a.nombre).localeCompare(String(b.nombre), "es") || a.worker_id - b.worker_id || orden(a) - orden(b));
  if (para === "direccion") return todas;
  const urge = todas.filter((q) => URGE.includes(q.tipo));
  return urge.length ? urge : todas;
}

/** Hasta cuándo no se vuelve a preguntar. «No lo sé» de RR. HH. no caduca: espera a Dirección. */
export function hastaCuando(dicho, { hoy, esDireccion }) {
  if (dicho === "no_se") return esDireccion ? masDias(hoy, DIAS_CALLADO) : null;
  return ["si", "ausente"].includes(dicho) ? masDias(hoy, DIAS_CALLADO) : undefined;
}

/** ¿Toca avisar hoy? En enero de 2027, los lunes; después, el primer día laborable del mes. Devuelve la clave o null. */
export function claveAviso(fecha, festivos = []) {
  const sem = (f) => new Date(f + "T12:00:00Z").getUTCDay();
  if (fecha < "2027-01-01") return null;
  if (fecha < "2027-02-01") return sem(fecha) === 1 ? fecha : null;
  let d = fecha.slice(0, 7) + "-01";
  while ([0, 6].includes(sem(d)) || festivos.includes(d)) d = masDias(d, 1);
  return fecha >= d && ![0, 6].includes(sem(fecha)) && !festivos.includes(fecha) ? fecha.slice(0, 7) : null;
}

// El texto es de Uriel: corto, porque recibe muchos mensajes. No alargarlo.
export const mensajePendientes = (nombre, base = "https://familiadelamor.org") => `${nombre}, cosas pendientes de ti en el panel:\n${base}/pendientes/`;

/** Una vez por clave, de 10 a 21. Se apunta ANTES de enviar: si algo se corta, no se repite solo. */
export function crearAvisoPendientes({ pool, listo, enviar, activo, quien, cuantas, reloj }) {
  return async () => {
    const { fecha, hora } = reloj();
    if (hora < "10:00:00" || hora >= "21:00:00" || !listo() || !(await activo())) return;
    const festivos = (await pool.query("SELECT dia FROM hor_festivos WHERE COALESCE(municipio,'')='' AND dia LIKE $1", [fecha.slice(0, 7) + "-%"])).rows.map((f) => f.dia);
    const clave = claveAviso(fecha, festivos); if (!clave) return;
    if ((await pool.query("SELECT 1 FROM rrhh_pendientes_avisos WHERE clave=$1", [clave])).rows.length) return;
    const p = await quien(); if (!p?.telefono) return;
    const n = await cuantas();
    const r = await pool.query("INSERT INTO rrhh_pendientes_avisos(clave,estado) VALUES($1,$2) ON CONFLICT DO NOTHING RETURNING clave", [clave, n ? "enviando" : "nada"]);
    if (!r.rows.length || !n) return;
    let estado = "revisar";
    try { await enviar(p.telefono, mensajePendientes(String(p.nombre).trim().split(/\s+/)[0])); estado = "enviado"; }
    finally { await pool.query("UPDATE rrhh_pendientes_avisos SET estado=$2 WHERE clave=$1", [clave, estado]); }
  };
}
