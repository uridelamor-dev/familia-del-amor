// CÓMO VAN LAS NÓMINAS, DE UN VISTAZO (1 ene 2027, Uriel: «es difícil de entender desde un punto de vista humano»). Puro.
// El hilo de cada PERSONA y mes: HORARIO → FICHADO → NÓMINA → ENVIADA → COBRADA. Si se rompe, se dice dónde y por qué, en una frase.
// Las empresas son la suma de su gente. Aquí no viaja ningún importe de nadie: lo ven también Nerea y Silvia.
import { normalizarDni, dniValido } from "./nominas-enlace.js";
import { mesAnterior, nombreMes } from "./nominas-recordatorio.js";

export const DESDE = "2026-01";
const siguiente = (p) => { const [y, m] = p.split("-").map(Number); return m === 12 ? `${y + 1}-01` : `${y}-${String(m + 1).padStart(2, "0")}`; };
const mediana = (v) => { const o = [...v].sort((a, b) => a - b); return o.length ? o[Math.floor(o.length / 2)] : 0; };
const plural = (n, uno, varios) => `${n} ${n === 1 ? uno : varios}`;
const clave = (e, p) => `${e}|${p}`;
const meter = (m, k, v) => m.set(k, [...(m.get(k) || []), v]);

/**
 * @param d.resultados  grupos empresa/mes del archivo de nóminas
 * @param d.pendientes  PDF que esperan a una persona
 * @param d.reparto     { nuevos, enviadas, sinFicha } (null si no hay)
 * @param d.jornadas    [{ empresa, periodo, worker_id, nombre, dni, local, planificados, fichados, porValidar }]
 * @param d.fichas      [{ id, nombre, local, dni, activo, fecha_baja }]
 * @param d.cobros      Map(empresa|periodo → cobroDelMes) o null si quien mira no ve bancos
 * @param d.empresas    las nuestras, en su orden. Las demás (Viva la Pepa) salen solo si hay algo de ellas.
 */
export function cuadroNominas({ hoy, empresas, resultados = [], pendientes = [], reparto = null, jornadas = [], fichas = [], cobros = null }) {
  const ultimo = mesAnterior(hoy), grupos = new Map(resultados.filter((g) => g.periodo >= DESDE).map((g) => [clave(g.empresa, g.periodo), g]));
  const nuevas = new Map(), enviadas = new Map(), espera = new Map(), gente = new Map();
  for (const r of reparto?.nuevos || []) meter(nuevas, clave(r.empresa, r.periodo), r);
  for (const r of reparto?.enviadas || []) meter(enviadas, clave(r.empresa, r.periodo), r);
  for (const p of pendientes) for (const x of p.partes || []) meter(espera, clave(x.empresa, x.periodo), { ...x, id: String(p.id), confirmar: p.admitePeriodo });
  for (const j of jornadas) meter(gente, clave(j.empresa, j.periodo), j);

  const conDatos = [...grupos.keys(), ...[...espera.keys()].filter((k) => k.split("|")[1] >= DESDE)].map((k) => k.split("|"));
  const propias = new Set(empresas), otras = [...new Set(conDatos.map(([e]) => e).filter((e) => !propias.has(e)))];
  const fin = [ultimo, ...conDatos.map(([, p]) => p)].sort().at(-1), meses = [];
  const primero = new Map(); for (const [e, p] of conDatos) if (!primero.has(e) || p < primero.get(e)) primero.set(e, p);
  const normal = new Map(empresas.map((e) => [e, mediana([...grupos.values()].filter((g) => g.empresa === e && g.recibos.length).map((g) => g.trabajadores))]));

  for (let p = DESDE; p <= fin; p = siguiente(p)) {
    const filas = [...empresas, ...otras].map((empresa) => {
      const k = clave(empresa, p), g = grupos.get(k), esp = espera.get(k) || [], propia = propias.has(empresa);
      const esperada = propia && primero.has(empresa) && primero.get(empresa) <= p && p <= ultimo;
      const provisional = esp.some((x) => x.confirmar && x.recibos), sinLeer = esp.filter((x) => !x.confirmar);
      const recibos = g?.recibos.length || esp.reduce((n, x) => n + x.recibos, 0), personas = g?.recibos.length ? g.trabajadores : recibos;
      const c = { empresa, periodo: p, recibos, personas, resumen: !!(g && (Array.isArray(g.resumen) ? g.resumen.length : g.resumen)) || esp.some((x) => x.resumen),
        nuevas: nuevas.get(k)?.length || 0, enviadas: enviadas.get(k)?.length || 0, cerrado: !!g?.cerrado, normal: normal.get(empresa) || 0,
        vacaciones: (g?.avisos || []).filter((a) => /^Falta recibo de liquidación/.test(a)).length };
      c.estado = !recibos ? (sinLeer.length ? "leer" : esperada ? "falta" : "nada")
        : provisional ? "confirmar" : sinLeer.some((x) => x.recibos) && !g?.recibos.length ? "leer"
        : propia && c.normal >= 5 && personas < c.normal * 0.6 ? "pocas" : c.nuevas ? "enviar" : reparto && !c.enviadas ? "sin_enviar" : "hecho";
      const co = cobros?.get(k); if (co) c.cobro = { estado: co.estado, vistas: co.personas.size, remesas: co.remesas, debido: co.debido, pagado: co.pagado, hasta: co.hasta };
      return c;
    }).filter((c) => propias.has(c.empresa) || c.estado !== "nada");
    // Si a alguna empresa le faltan nóminas ese mes, quien no la tiene puede estar ahí: no se señala a nadie hasta tenerlas todas.
    const enteras = filas.some((c) => c.recibos) && !filas.some((c) => ["falta", "leer", "pocas"].includes(c.estado));
    const m = { periodo: p, empresas: filas, enteras };
    m.personas = personasDelMes({ p, filas, enteras, grupos, gente, fichas, nuevas, enviadas, cobros });
    m.pasos = pasosDe(m.personas); for (const c of filas) c.pasos = pasosDe(m.personas.filter((x) => x.empresa === c.empresa));
    meses.push(m);
  }
  meses.reverse();
  const avisos = {}; for (const m of meses) for (const x of m.personas) if (x.k && x.envio === "no" && (x.cambia || x.blanco)) avisos[x.k] = x.blanco ? "blanco" : x.cambia;
  return { ultimo, meses, avisos, tareas: tareas(meses, pendientes, reparto, ultimo), documentos: documentosPorPedir(meses, ultimo) };
}

/** Los mismos cinco números, para el mes entero y para cada empresa. */
function pasosDe(l) {
  const n = (f) => l.filter(f).length;
  return { horario: n((x) => x.horario), fichado: n((x) => x.fichado), porValidar: l.reduce((s, x) => s + x.porValidar, 0), nomina: n((x) => ["si", "confirmar"].includes(x.nomina)),
    enviada: n((x) => x.envio === "si"), cobrada: n((x) => x.cobro === "si"), pendientes: n((x) => ["mal", "aviso"].includes(x.estado)) };
}

/** Una línea por persona y empresa, con sus cinco pasos y, si se ha parado, dónde y por qué. */
function personasDelMes({ p, filas, enteras, grupos, gente, fichas, nuevas, enviadas, cobros }) {
  const porDni = new Map(), personas = new Map();
  for (const f of fichas) { const d = normalizarDni(f.dni); if (dniValido(d) && Number(f.activo ?? 1) !== 0) meter(porDni, d, f); }
  // Quien trabaja en dos locales tiene una ficha en cada uno con el mismo DNI: la suya es la de esa empresa.
  const fichaDe = (dni, empresa) => { const l = porDni.get(dni) || []; return l.find((f) => f.empresa === empresa) || l[0]; };
  const pon = (k, x) => { const y = personas.get(k) || { id: null, nombre: "", local: "", empresa: "", horario: 0, fichado: 0, porValidar: 0, nomina: null, envio: null, cobro: null }; personas.set(k, Object.assign(y, x)); return y; };
  const conNomina = new Set();
  for (const c of filas) {
    const g = grupos.get(clave(c.empresa, p)); if (!g) continue;
    const ya = new Set((enviadas.get(clave(c.empresa, p)) || []).map((r) => `${r.archivo}:${r.pagina}`)), van = new Set((nuevas.get(clave(c.empresa, p)) || []).map((r) => `${r.archivo}:${r.pagina}`));
    const cobro = cobros?.get(clave(c.empresa, p));
    for (const r of g.recibos) {
      const dni = normalizarDni(r.nif), f = fichaDe(dni, c.empresa), k = `${c.empresa}|${dni || r.nombre}`, kr = `${r.archivoId}:${r.pagina}`; conNomina.add(dni);
      const x = pon(k, { id: f?.id ?? null, nombre: f?.nombre || r.nombre, local: r.local || f?.local || "", empresa: c.empresa, nomina: c.estado === "confirmar" ? "confirmar" : "si" });
      if (r.enBlanco) x.blanco = true; else if (x.blanco) delete x.blanco;
      // Con dos recibos (una paga extra), manda el que esté sin enviar.
      if (c.estado !== "confirmar") { if (van.has(kr)) { x.envio = "no"; x.k = kr; } else if (ya.has(kr)) { if (!x.envio) { x.envio = "si"; x.k = kr; } } else if (!x.envio) { x.envio = "sin_ficha"; x.k = kr; } }
      if (cobro) x.cobro = cobro.personas.has(r.nif) ? "si" : cobro.estado === "cuadra" || cobro.remesas ? "remesa" : cobro.estado === "sin_extracto" ? "extracto" : cobro.estado === "falta" ? "no" : "no_se_ve";
      const c3 = cambio(grupos, c.empresa, p, r.nif); if (c3) x.cambia = c3;
    }
  }
  for (const c of filas) for (const j of gente.get(clave(c.empresa, p)) || []) {
    const dni = normalizarDni(j.dni), propia = `${c.empresa}|${dni}`;
    // Quien trabaja en un local y cobra de otra sociedad es UNA persona: sus días van con su nómina.
    const k = dni && personas.has(propia) ? propia : [...personas.keys()].find((q) => dni && q.endsWith("|" + dni)) || `${c.empresa}|${dni || "id" + j.worker_id}`, antes = personas.get(k);
    pon(k, { id: antes?.id ?? j.worker_id, nombre: antes?.nombre || j.nombre, local: antes?.local || j.local || "", empresa: antes?.empresa || c.empresa,
      horario: (antes?.horario || 0) + j.planificados, fichado: (antes?.fichado || 0) + j.fichados, porValidar: (antes?.porValidar || 0) + j.porValidar, sinDni: !dniValido(dni) || undefined });
  }
  // Tenía nómina el mes pasado, sigue en la plantilla y este mes no: o se ha olvidado o se ha ido.
  const previo = mesAnterior(p);
  for (const c of filas) if (["enviar", "sin_enviar", "hecho", "confirmar"].includes(c.estado)) for (const r of grupos.get(clave(c.empresa, previo))?.recibos || []) {
    const dni = normalizarDni(r.nif), f = fichaDe(dni, c.empresa), k = `${c.empresa}|${dni}`;
    if (!dni || conNomina.has(dni) || !f || (f.fecha_baja && String(f.fecha_baja).slice(0, 7) <= p)) continue;
    pon(k, { id: f.id, nombre: f.nombre || r.nombre, local: personas.get(k)?.local || f.local || "", empresa: c.empresa, antes: true });
  }
  const ficha = new Set(filas.filter((c) => { const l = [...personas.values()].filter((x) => x.empresa === c.empresa && x.nomina); return l.length && l.filter((x) => x.fichado).length >= l.length / 2; }).map((c) => c.empresa));
  return [...personas.values()].map((x) => { if (!x.nomina) x.nomina = "no"; return Object.assign(x, parada(x, { enteras, seFicha: ficha.has(x.empresa)})); })
    .sort((a, b) => ORDEN.indexOf(a.estado) - ORDEN.indexOf(b.estado) || a.paso - b.paso || a.nombre.localeCompare(b.nombre, "es"));
}
const ORDEN = ["mal", "aviso", "espera", "bien"];
/** Dónde se para. Un solo motivo: el primero que hay que arreglar. paso: 0 horario … 4 cobrada, 5 completo. */
function parada(x, { enteras, seFicha }) {
  const r = (estado, paso, dice) => ({ estado, paso, dice });
  if (x.nomina === "no") {
    if (!enteras) return r("espera", 2, "Su nómina aún no ha llegado");
    if (x.fichado && x.sinDni) return r("mal", 2, "Su ficha no tiene DNI: no se puede buscar su nómina");
    if (x.fichado) return r("mal", 2, "Ha fichado y no tiene nómina");
    return x.antes ? r("aviso", 2, "El mes pasado tenía nómina y este no") : r("aviso", 2, "Tenía horario y no tiene nómina");
  }
  if (x.nomina === "confirmar") return r("aviso", 2, "Su nómina está por confirmar");
  if (x.envio === "sin_ficha") return r("mal", 3, "No se le puede enviar: no hay una ficha activa con su DNI");
  if (x.envio === "no") return r("aviso", 3, "Por enviar");
  if (x.cobro === "no") return r("aviso", 4, "No se ve el pago en el banco");
  if (x.porValidar) return r("aviso", 1, `${plural(x.porValidar, "día fichado", "días fichados")} por validar`);
  if (seFicha && !x.fichado && !x.blanco) return r("aviso", 1, "No ha fichado ningún día");
  return r("bien", 5, x.cobro === "si" ? "Completo" : "Enviada");
}
/** ¿Cobra muy distinto de lo normal? Contra la media de sus tres meses anteriores: 15 % y 100 € como poco. Sin decir cuánto. */
function cambio(grupos, empresa, p, nif) {
  const suma = (q) => { const l = (grupos.get(clave(empresa, q))?.recibos || []).filter((r) => r.nif === nif && Number.isSafeInteger(r.liquido)); return l.length ? l.reduce((n, r) => n + r.liquido, 0) : null; };
  const ahora = suma(p), antes = []; let hubo = false;
  for (let i = 1; i <= 3; i++) { const q = mesAnterior(p, i); if (grupos.get(clave(empresa, q))?.recibos.length) hubo = true; const v = suma(q); if (v != null) antes.push(v); }
  if (ahora == null || !hubo) return null; if (!antes.length) return "primera";
  const media = antes.reduce((n, v) => n + v, 0) / antes.length, d = ahora - media;
  return Math.abs(d) >= 10000 && Math.abs(d) >= media * 0.15 ? (d > 0 ? "sube" : "baja") : null;
}

/** Lo que hay que conseguir de la gestoría: las nóminas de cualquier mes; el resumen y las liquidaciones, solo del último. */
export function documentosPorPedir(meses, ultimo) {
  const r = [];
  for (const m of meses) for (const c of m.empresas) {
    const de = { empresa: c.empresa, periodo: m.periodo }, pon = (tipo, texto, nota = "") => r.push({ k: `${c.empresa}|${m.periodo}|${tipo}`, ...de, tipo, texto, nota });
    if (c.estado === "falta") pon("nominas", `Las nóminas de ${nombreMes(m.periodo)}`);
    else if (c.estado === "pocas") pon("nominas", `Las nóminas de ${nombreMes(m.periodo)}`, `Solo hay ${plural(c.personas, "persona", "personas")}. Lo normal son unas ${c.normal}.`);
    if (m.periodo !== ultimo || !["confirmar", "enviar", "sin_enviar", "hecho"].includes(c.estado)) continue;
    if (!c.resumen && c.normal) pon("resumen", `El resumen de costes de ${nombreMes(m.periodo)}`);
    if (c.vacaciones) pon("vacaciones", `${plural(c.vacaciones, "recibo", "recibos")} de liquidación de vacaciones de ${nombreMes(m.periodo)}`, "El resumen lo cuenta, pero el recibo no ha llegado.");
  }
  return r.sort((a, b) => (b.tipo === "nominas") - (a.tipo === "nominas"));   // primero las nóminas; dentro, el mes más reciente
}

function tareas(meses, pendientes, reparto, ultimo) {
  const t = [], docs = documentosPorPedir(meses, ultimo), confirmar = pendientes.filter((p) => p.admitePeriodo), leer = pendientes.filter((p) => !p.admitePeriodo);
  if (confirmar.length) t.push({ tipo: "confirmar", n: confirmar.length });
  if (reparto?.nuevos.length) t.push({ tipo: "enviar", n: reparto.nuevos.length });
  if (docs.length) t.push({ tipo: "faltan", n: docs.length });
  // «Alguien» es alguien del último mes: lo antiguo se ve en su mes.
  const mal = (meses.find((m) => m.periodo === ultimo)?.personas || []).filter((x) => x.estado === "mal"); if (mal.length) t.push({ tipo: "personas", n: mal.length });
  if (leer.length) t.push({ tipo: "leer", n: leer.length });
  return t;
}
