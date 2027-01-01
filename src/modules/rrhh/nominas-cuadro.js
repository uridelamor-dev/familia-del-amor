// CÓMO VAN LAS NÓMINAS, DE UN VISTAZO (1 ene 2027, Uriel: «es difícil de entender desde un punto de vista humano»). Puro.
// El hilo de cada mes: HORARIO → FICHADO → NÓMINA → ENVIADA → COBRADA. Cada empresa y mes sale con UN estado, el del paso donde se
// para, y arriba solo lo que hay que hacer. Aquí no viaja ningún importe: lo ven también Nerea y Silvia.
import { normalizarDni, dniValido } from "./nominas-enlace.js";
import { mesAnterior, nombreMes } from "./nominas-recordatorio.js";

export const DESDE = "2026-01";
const siguiente = (p) => { const [y, m] = p.split("-").map(Number); return m === 12 ? `${y + 1}-01` : `${y}-${String(m + 1).padStart(2, "0")}`; };
const mediana = (v) => { const o = [...v].sort((a, b) => a - b); return o.length ? o[Math.floor(o.length / 2)] : 0; };
const plural = (n, uno, varios) => `${n} ${n === 1 ? uno : varios}`;

/**
 * @param d.resultados  grupos empresa/mes del archivo de nóminas
 * @param d.pendientes  PDF que esperan a una persona
 * @param d.reparto     { nuevos, enviadas, sinFicha } (null si no hay)
 * @param d.jornadas    [{ empresa, periodo, worker_id, nombre, dni, planificados, fichados, porValidar, ausencias }]
 * @param d.empresas    las nuestras, en su orden. Las demás (Viva la Pepa) salen solo si hay algo de ellas.
 */
export function cuadroNominas({ hoy, empresas, resultados = [], pendientes = [], reparto = null, jornadas = [], bancos = false }) {
  const ultimo = mesAnterior(hoy), clave = (e, p) => `${e}|${p}`;
  const grupos = new Map(resultados.filter((g) => g.periodo >= DESDE).map((g) => [clave(g.empresa, g.periodo), g]));
  const contar = (lista) => { const m = new Map(); for (const r of lista || []) { const k = clave(r.empresa, r.periodo); m.set(k, (m.get(k) || 0) + 1); } return m; };
  const nuevas = contar(reparto?.nuevos), enviadas = contar(reparto?.enviadas), espera = new Map();
  for (const p of pendientes) for (const x of p.partes || []) { const k = clave(x.empresa, x.periodo); espera.set(k, [...(espera.get(k) || []), { ...x, id: String(p.id), confirmar: p.admitePeriodo }]); }
  const gente = new Map(); for (const j of jornadas) { const k = clave(j.empresa, j.periodo); gente.set(k, [...(gente.get(k) || []), j]); }

  const conDatos = [...grupos.keys(), ...[...espera.keys()].filter((k) => k.split("|")[1] >= DESDE)].map((k) => k.split("|"));
  const propias = new Set(empresas), otras = [...new Set(conDatos.map(([e]) => e).filter((e) => !propias.has(e)))];
  const fin = [ultimo, ...conDatos.map(([, p]) => p)].sort().at(-1), meses = [];
  const primero = new Map(); for (const [e, p] of conDatos) if (!primero.has(e) || p < primero.get(e)) primero.set(e, p);
  const normal = new Map([...empresas].map((e) => [e, mediana([...grupos.values()].filter((g) => g.empresa === e && g.recibos.length).map((g) => g.trabajadores))]));
  // Quién tiene nómina cada mes, en cualquier empresa: hay gente que ficha en un local y cobra de otra sociedad.
  const conNomina = new Map(); for (const g of grupos.values()) for (const r of g.recibos) { const s = conNomina.get(g.periodo) || new Set(); if (r.nif) s.add(normalizarDni(r.nif)); conNomina.set(g.periodo, s); }

  for (let p = DESDE; p <= fin; p = siguiente(p)) {
    const filas = [...empresas, ...otras].map((empresa) => {
      const k = clave(empresa, p), g = grupos.get(k), esp = espera.get(k) || [], propia = propias.has(empresa);
      const esperada = propia && primero.has(empresa) && primero.get(empresa) <= p && p <= ultimo;
      const provisional = esp.filter((x) => x.confirmar && x.recibos).length > 0, sinLeer = esp.filter((x) => !x.confirmar);
      const recibos = g?.recibos.length || esp.reduce((n, x) => n + x.recibos, 0);
      const personas = g?.recibos.length ? g.trabajadores : recibos;
      const c = { empresa, periodo: p, recibos, personas, resumen: !!(g && (Array.isArray(g.resumen) ? g.resumen.length : g.resumen)) || esp.some((x) => x.resumen),
        nuevas: nuevas.get(k) || 0, enviadas: enviadas.get(k) || 0, cerrado: !!g?.cerrado, normal: normal.get(empresa) || 0,
        locales: [...new Set((g?.recibos || []).map((r) => r.local).filter(Boolean))].sort(),
        vacaciones: (g?.avisos || []).filter((a) => /^Falta recibo de liquidación/.test(a)).length };
      c.estado = !recibos ? (sinLeer.length ? "leer" : esperada ? "falta" : "nada")
        : provisional ? "confirmar" : sinLeer.some((x) => x.recibos) && !g?.recibos.length ? "leer"
        : propia && c.normal >= 5 && personas < c.normal * 0.6 ? "pocas" : c.nuevas ? "enviar" : reparto && !c.enviadas ? "sin_enviar" : "hecho";
      if (bancos && g?.recibos.length) c.cobradas = { vistas: g.recibosCotejados || 0, de: g.recibos.length };
      const j = gente.get(k) || [];
      if (j.length) {
        const tiene = conNomina.get(p) || new Set();
        c.hilo = { conHorario: j.filter((x) => x.planificados).length, fichan: j.filter((x) => x.fichados).length, porValidar: j.reduce((n, x) => n + x.porValidar, 0) };
        // Solo cuando ya han llegado: antes, no tener nómina es lo normal.
        if (recibos && c.estado !== "pocas") c.hilo.sinNomina = j.filter((x) => x.fichados && dniValido(normalizarDni(x.dni)) && !tiene.has(normalizarDni(x.dni))).map((x) => x.nombre);
        if (recibos && c.estado !== "pocas") c.hilo.sinDni = j.filter((x) => x.fichados && !dniValido(normalizarDni(x.dni))).map((x) => x.nombre);
        if (g?.recibos.length && c.hilo.fichan) c.hilo.sinFichar = g.recibos.filter((r) => r.nif && !r.enBlanco && !j.some((x) => x.fichados && normalizarDni(x.dni) === normalizarDni(r.nif)) && !fichaEnOtra(gente, p, r.nif)).map((r) => r.nombre);
      }
      return c;
    }).filter((c) => propias.has(c.empresa) || c.estado !== "nada");
    // Si a alguna empresa le faltan nóminas ese mes, quien no la tiene puede estar ahí: no se señala a nadie hasta tenerlas todas.
    if (filas.some((c) => ["falta", "leer", "pocas"].includes(c.estado))) for (const c of filas) if (c.hilo) delete c.hilo.sinNomina;
    meses.push({ periodo: p, empresas: filas });
  }
  meses.reverse();
  return { ultimo, meses, tareas: tareas(meses, pendientes, reparto, ultimo), documentos: documentosPorPedir(meses, ultimo) };
}
const fichaEnOtra = (gente, p, nif) => [...gente].some(([k, v]) => k.endsWith("|" + p) && v.some((x) => x.fichados && normalizarDni(x.dni) === normalizarDni(nif)));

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
  if (leer.length) t.push({ tipo: "leer", n: leer.length });
  const u = meses.find((m) => m.periodo === ultimo)?.empresas || [], suma = (k) => u.flatMap((c) => c.hilo?.[k] || []);
  const sin = suma("sinNomina"); if (sin.length) t.push({ tipo: "sin_nomina", n: sin.length });
  return t;
}
