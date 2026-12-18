import { POR_PAGAR_SQL, DOMICILIADA_PENDIENTE_SQL, importe2 } from "../facturas/por-pagar.js";
// Dashboard ejecutivo — motor de inteligencia sobre datos REALES (PostgreSQL). Solo lectura.
// Filosofía: no enseñar datos, sino RESPONDER preguntas de dirección y terminar en DECISIONES.
// Sara razona como Directora General cruzando TODA la información que ya existe en la BD:
//   reservas (ayer + lo que viene), mantenimiento, reseñas por local, facturas (gasto y lo que
//   debo), equipo (incidencias y check-ins mensuales), clientes (fuga y mejores).
// Lo que NO existe en la BD (ventas/margen vía Ágora, rendimiento/horas vía Skello) se marca
// de forma HONESTA, sin inventar un solo número.
//
// Robustez: cada señal se calcula en su propio try/catch (safe); si una consulta falla, ese
// bloque queda "sin datos" y el resto del dashboard sigue funcionando (nunca tumba la pantalla).
// Recibe x = { get, all } (wrappers dbGet/dbAll de server.js; placeholders `?`).

import { imputarGastoEmpresa } from "../facturas/reparto.js";
import { agruparPorCentro } from "../locales/centros.js";
import { ABIERTOS } from "../mantenimiento/estados.js";

// Qué cuenta como «pendiente», tomado de estados.js y no escrito a mano: la lista estaba
// puesta en negativo (`NOT IN ('resuelta','cerrada')`) en cuatro consultas, y en negativo un
// estado nuevo entra solo en el recuento sin que nadie lo decida.
const SQL_ABIERTOS = ABIERTOS.map((e) => `'${e}'`).join(",");

export const LOCAL_PRUEBAS_RESERVAS = "Botiga d'en Mateu - Tordera";

const DOW = ["domingo", "lunes", "martes", "miércoles", "jueves", "viernes", "sábado"];
function addDays(iso, n) { const d = new Date(iso + "T00:00:00.000Z"); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); }
function addMonths(ym, n) { const [y, m] = ym.split("-").map(Number); const d = new Date(Date.UTC(y, m - 1 + n, 1)); return d.toISOString().slice(0, 7); }
const signed = (n, d = 0) => (n >= 0 ? "+" : "−") + Math.abs(n).toFixed(d) + "%";
// Las narrativas se pintan como HTML en el cliente (innerHTML). Todo valor que venga de la BD
// o de Google (títulos de incidencia, proveedor, nombres, texto de reseña, local) se escapa
// aquí antes de incrustarlo, para que un texto con < > no pueda inyectar nada.
const esc = (s) => String(s == null ? "" : s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const eur = (n) => Math.round(n).toLocaleString("es-ES") + " €";
const nombreCorto = (s) => String(s || "").split(" ")[0];
const diasEntre = (aIso, bIso) => Math.max(0, Math.round((new Date(aIso + "T00:00:00Z") - new Date(String(bIso).slice(0, 10) + "T00:00:00Z")) / 86400000));

async function safe(fn, fallback) { try { return await fn(); } catch { return fallback; } }

// Ejecuta un array de "thunks" (funciones que devuelven promesa) con concurrencia limitada.
// El dashboard hace muchas consultas; acotarlas deja conexiones libres del pool para las
// operaciones críticas (reservas, WhatsApp/Sara). Preserva el orden del array de entrada.
async function mapLimit(thunks, limit, tiempos = null) {
  const results = new Array(thunks.length);
  let i = 0;
  async function worker() {
    while (i < thunks.length) {
      const idx = i++;
      // Cuánto tarda cada señal. Sin esto, «el dashboard va lento» solo se puede contestar
      // adivinando: son treinta consultas y basta con que UNA se ponga tonta al crecer los
      // datos. Medir cuesta un `Date.now()` por consulta.
      const t0 = tiempos ? Date.now() : 0;
      results[idx] = await thunks[idx]();
      if (tiempos) tiempos[idx] = Date.now() - t0;
    }
  }
  await Promise.all(Array.from({ length: Math.min(limit, thunks.length) }, worker));
  return results;
}

// ── Recolección de señales reales (cada una defensiva) ───────────────────────
// De cuatro en cuatro se dejaban conexiones libres del pool (max 10) para lo urgente
// —reservas, Sara—, pero treinta consultas de cuatro en cuatro son ocho viajes seguidos a la
// base, y cada viaje son decenas de milisegundos. Con seis siguen sobrando cuatro conexiones
// y se ahorran casi tres viajes enteros.
const CONCURRENCIA = 6;
const AVISO_LENTO_MS = 2500;
// Para poder nombrar a la lenta en el registro. Mismo orden que los thunks de abajo.
const NOMBRES_SENAL = [
  "reservas-ayer", "reservas-ayer-local", "base-mismo-dia",
  "reservas-hoy", "reservas-hoy-local", "reservas-7dias",
  "incid-recurrentes", "incid-antiguedad", "incid-abiertas", "incid-por-local",
  "reseñas-agg", "reseñas-bajas", "reseñas-por-local",
  "por-pagar", "acreedores", "factura-mas-antigua", "gasto-mes", "gasto-mes-anterior",
  "proveedores-mes", "proveedores-mes-anterior",
  "incid-trabajadores", "plantilla", "checkins-mes",
  "clientes-fuga", "mejores-clientes",
  "candidaturas", "facturas-pendientes",
  "serie-reservas", "reseñas-sin-responder",
  "ventas", "ventas-por-local",
  "gasto-empresa", "locales-por-empresa",
];

async function gatherSignals(x, { hoy, local }) {
  const tiempos = [];
  const ayer = addDays(hoy, -1);
  const dow = new Date(ayer + "T12:00:00.000Z").getUTCDay();
  const mesActual = hoy.slice(0, 7);
  const mesPrev = addMonths(mesActual, -1);
  const finProx = addDays(hoy, 7);
  const lf = local ? " AND local = ?" : " AND local IS DISTINCT FROM ?";
  const lp = [local || LOCAL_PRUEBAS_RESERVAS];
  // El denominador y las conversaciones deben referirse al mismo equipo ACTIVO y ámbito.
  const activos = "u.rol IN ('trabajador','encargado') AND COALESCE(u.activo,1)=1 AND (NULLIF(u.fecha_alta,'') IS NULL OR u.fecha_alta <= ?) AND (NULLIF(u.fecha_baja,'') IS NULL OR u.fecha_baja >= ?)";
  const equipoLocal = local ? " AND u.local = ?" : " AND u.local IS DISTINCT FROM ?";

  const [
    ayerTot, ayerLocal, base,                                   // cómo fue ayer
    hoyTot, hoyLocal, prox7,                                    // qué viene
    recur, aging, openInc, incPorLocal,                        // mantenimiento
    resAgg, low, repLocal,                                      // reputación
    porPagar, domiciliadas, acreedores, masAntigua, gastoAct, gastoPrev, // dinero
    provAct, provPrev,                                          // proveedores
    incWorkers, plantilla, checkinsMes,                        // equipo
    churn, mejores,                                             // clientes
    cand, facPend,                                              // pendientes
    serieRes, sinResp,                                          // serie de reservas + reseñas sin responder
    ventasTot, ventasLocal,                                     // ventas (Ágora) — vacío hasta conectar
    gastoEmpresa, localesEmpresa,                               // gasto de empresa, para repartirlo
  ] = await mapLimit([
    // — cómo fue ayer —
    () => safe(() => x.get(`SELECT COUNT(*)::int n, COALESCE(SUM(personas),0)::int personas FROM reservas WHERE dia = ?${lf}`, [ayer, ...lp]), null),
    () => safe(() => x.all(`SELECT local, COUNT(*)::int n, COALESCE(SUM(personas),0)::int personas FROM reservas WHERE dia = ? GROUP BY local ORDER BY personas DESC`, [ayer]), []),
    () => safe(() => x.get(`SELECT COUNT(*)::int total, COUNT(DISTINCT dia)::int dias FROM reservas WHERE EXTRACT(DOW FROM dia::date) = ? AND dia::date < ?::date AND dia::date >= ?::date${lf}`, [dow, ayer, addDays(ayer, -56), ...lp]), null),
    // — qué viene (ocupación futura) —
    () => safe(() => x.get(`SELECT COUNT(*)::int n, COALESCE(SUM(personas),0)::int personas FROM reservas WHERE dia = ?${lf}`, [hoy, ...lp]), null),
    () => safe(() => x.all(`SELECT local, COUNT(*)::int n, COALESCE(SUM(personas),0)::int personas FROM reservas WHERE dia = ? GROUP BY local ORDER BY personas DESC`, [hoy]), []),
    () => safe(() => x.get(`SELECT COUNT(*)::int n, COALESCE(SUM(personas),0)::int personas FROM reservas WHERE dia::date > ?::date AND dia::date <= ?::date${lf}`, [hoy, finProx, ...lp]), null),
    // — mantenimiento —
    () => safe(() => x.all(`SELECT local, titulo, COUNT(*)::int c FROM maintenance_issues WHERE plan_id IS NULL AND creado_en::date >= ?::date${lf} GROUP BY local, titulo HAVING COUNT(*) >= 2 ORDER BY c DESC LIMIT 5`, [addDays(hoy, -56), ...lp]), []),
    () => safe(() => x.all(`SELECT id, local, titulo, creado_en FROM maintenance_issues WHERE estado IN (${SQL_ABIERTOS}) AND creado_en::date <= ?::date${lf} ORDER BY creado_en ASC LIMIT 5`, [addDays(hoy, -3), ...lp]), []),
    () => safe(() => x.get(`SELECT COUNT(*)::int n FROM maintenance_issues WHERE estado IN (${SQL_ABIERTOS})${lf}`, [...lp]), null),
    () => safe(() => x.all(`SELECT local, COUNT(*)::int n FROM maintenance_issues WHERE estado IN (${SQL_ABIERTOS}) GROUP BY local`, []), []),
    // — reputación —
    () => safe(() => x.get(`SELECT COALESCE(ROUND(AVG(rating)::numeric,1),0)::float media, COUNT(*)::int total FROM google_reviews WHERE COALESCE(fecha,creado_en)::date >= ?::date`, [addDays(hoy, -90)]), null),
    () => safe(() => x.all(`SELECT author, rating, text, COALESCE(fecha,creado_en) AS fecha, location_name FROM google_reviews WHERE rating <= 2 AND COALESCE(fecha,creado_en)::date >= ?::date ORDER BY COALESCE(fecha,creado_en) DESC LIMIT 3`, [addDays(hoy, -30)]), []),
    () => safe(() => x.all(`SELECT location_name, ROUND(AVG(rating)::numeric,1)::float media, COUNT(*)::int n FROM google_reviews WHERE rating IS NOT NULL AND location_name IS NOT NULL AND location_name <> '' AND COALESCE(fecha,creado_en)::date >= ?::date GROUP BY location_name HAVING COUNT(*) >= 3 ORDER BY media ASC`, [addDays(hoy, -180)]), []),
    // — dinero (lo que debo) —
    () => safe(() => x.get(`SELECT COUNT(*)::int n, COALESCE(SUM(total),0)::float total FROM facturas WHERE ${POR_PAGAR_SQL}${lf}`, [...lp]), null),
    () => safe(() => x.get(`SELECT COUNT(*)::int n, COALESCE(SUM(total),0)::float total FROM facturas WHERE ${DOMICILIADA_PENDIENTE_SQL}${lf}`, [...lp]), null),
    () => safe(() => x.all(`SELECT proveedor, COALESCE(SUM(total),0)::float t, COUNT(*)::int n FROM facturas WHERE ${POR_PAGAR_SQL} AND proveedor IS NOT NULL AND proveedor <> ''${lf} GROUP BY proveedor ORDER BY t DESC LIMIT 5`, [...lp]), []),
    () => safe(() => x.get(`SELECT proveedor, total::float total, fecha FROM facturas WHERE ${POR_PAGAR_SQL} AND fecha IS NOT NULL AND fecha <> ''${lf} ORDER BY fecha::date ASC LIMIT 1`, [...lp]), null),
    () => safe(() => x.all(`SELECT local, COALESCE(SUM(total),0)::float t FROM facturas WHERE COALESCE(tipo,'factura') <> 'albaran' AND factura_mensual_id IS NULL AND COALESCE(dup_estado,'') NOT IN ('duda','duplicado') AND COALESCE(reparto,'') <> 'empresa' AND TO_CHAR(fecha::date,'YYYY-MM') = ? GROUP BY local`, [mesActual]), []),
    () => safe(() => x.all(`SELECT local, COALESCE(SUM(total),0)::float t FROM facturas WHERE COALESCE(tipo,'factura') <> 'albaran' AND factura_mensual_id IS NULL AND COALESCE(dup_estado,'') NOT IN ('duda','duplicado') AND COALESCE(reparto,'') <> 'empresa' AND TO_CHAR(fecha::date,'YYYY-MM') = ? GROUP BY local`, [mesPrev]), []),
    // — proveedores (subida de gasto) —
    () => safe(() => x.all(`SELECT proveedor, COALESCE(SUM(total),0)::float t FROM facturas WHERE COALESCE(tipo,'factura') <> 'albaran' AND factura_mensual_id IS NULL AND COALESCE(dup_estado,'') NOT IN ('duda','duplicado') AND proveedor IS NOT NULL AND proveedor <> '' AND fecha::date >= ?::date${lf} GROUP BY proveedor`, [addDays(hoy, -30), ...lp]), []),
    () => safe(() => x.all(`SELECT proveedor, COALESCE(SUM(total),0)::float t FROM facturas WHERE COALESCE(tipo,'factura') <> 'albaran' AND factura_mensual_id IS NULL AND COALESCE(dup_estado,'') NOT IN ('duda','duplicado') AND proveedor IS NOT NULL AND proveedor <> '' AND fecha::date >= ?::date AND fecha::date < ?::date${lf} GROUP BY proveedor`, [addDays(hoy, -60), addDays(hoy, -30), ...lp]), []),
    // — equipo —
    () => safe(() => x.all(`SELECT n.worker_id, MAX(u.nombre) AS nombre, MAX(u.local) AS local, COUNT(*)::int c, MAX(n.creado_en) AS ult FROM hr_worker_notes n JOIN users u ON u.id = n.worker_id WHERE n.tipo = 'incidencia' AND n.creado_en::date >= ?::date${equipoLocal} GROUP BY n.worker_id ORDER BY c DESC LIMIT 5`, [addDays(hoy, -45), ...lp]), []),
    () => safe(() => x.get(`SELECT COUNT(*)::int n, COUNT(*) FILTER (WHERE NULLIF(TRIM(COALESCE(u.telefono,'')),'') IS NULL)::int sin_telefono FROM users u WHERE ${activos}${equipoLocal}`, [hoy,hoy,...lp]), null),
    () => safe(() => x.get(`SELECT COUNT(DISTINCT c.worker_id)::int n FROM hr_llamadas_mes c JOIN users u ON u.id=c.worker_id WHERE c.mes = ? AND COALESCE(c.realizada,0) = 1 AND ${activos}${equipoLocal}`, [mesActual,hoy,hoy,...lp]), null),
    // — clientes —
    () => safe(() => x.all(`SELECT telefono, MAX(nombre_reserva) AS nombre, COUNT(*)::int visitas, MAX(dia) AS ultima, MAX(local) AS local FROM reservas WHERE telefono IS NOT NULL AND telefono <> ''${lf} GROUP BY telefono HAVING COUNT(*) >= 3 AND MAX(dia)::date < ?::date ORDER BY visitas DESC LIMIT 8`, [...lp, addDays(hoy, -42)]), []),
    () => safe(() => x.all(`SELECT telefono, MAX(nombre_reserva) AS nombre, COUNT(*)::int visitas, MAX(dia) AS ultima, MAX(local) AS local FROM reservas WHERE telefono IS NOT NULL AND telefono <> ''${lf} GROUP BY telefono HAVING COUNT(*) >= 4 AND MAX(dia)::date >= ?::date ORDER BY visitas DESC LIMIT 6`, [...lp, addDays(hoy, -60)]), []),
    // — pendientes —
    () => safe(() => x.get(`SELECT COUNT(*)::int n, MIN(creado_en) AS oldest FROM hr_applications WHERE estado = 'nuevo'`, []), null),
    () => safe(() => x.get(`SELECT COUNT(*)::int n FROM facturas_pendientes`, []), null),
    // — serie de reservas por día (últimos 30) para el gráfico de actividad —
    () => safe(() => x.all(`SELECT dia, COUNT(*)::int n, COALESCE(SUM(personas),0)::int personas FROM reservas WHERE dia::date >= ?::date AND dia::date <= ?::date${lf} GROUP BY dia ORDER BY dia`, [addDays(hoy, -29), hoy, ...lp]), []),
    // — histórico y trabajo reciente: fecha de publicación, nunca fecha de importación —
    () => safe(() => x.get(`SELECT COUNT(*)::int n, COUNT(*) FILTER (WHERE LEFT(fecha,10) >= ? AND LEFT(fecha,10) <= ?)::int recientes FROM google_reviews WHERE NULLIF(TRIM(reply),'') IS NULL`, [addDays(hoy, -29), hoy]), null),
    // — ventas (Ágora): total últimos 30 días + por local. Vacío hasta conectar el TPV. —
    () => safe(() => x.get(`SELECT COALESCE(SUM(ventas),0)::float total, COUNT(DISTINCT dia)::int dias FROM ventas_diarias WHERE dia::date >= ?::date${lf}`, [addDays(hoy, -30), ...lp]), null),
    () => safe(() => x.all(`SELECT local, COALESCE(SUM(ventas),0)::float total FROM ventas_diarias WHERE dia::date >= ?::date GROUP BY local ORDER BY total DESC`, [addDays(hoy, -30)]), []),
    // — gasto de empresa: el que no es de un local sino de todos los suyos —
    // Una sola consulta para los dos meses: son dos filas por empresa, y partirla en dos era
    // pagar un viaje más a la base en la pantalla que ya se quejaba de lenta.
    () => safe(() => x.all(`SELECT empresa, TO_CHAR(fecha::date,'YYYY-MM') AS mes, COALESCE(SUM(total),0)::float total FROM facturas WHERE COALESCE(tipo,'factura') <> 'albaran' AND factura_mensual_id IS NULL AND COALESCE(dup_estado,'') NOT IN ('duda','duplicado') AND reparto = 'empresa' AND TO_CHAR(fecha::date,'YYYY-MM') IN (?, ?) GROUP BY empresa, TO_CHAR(fecha::date,'YYYY-MM')`, [mesActual, mesPrev]), []),
    () => safe(() => x.all(`SELECT local, empresa FROM facturas_locales`, []), []),
  ], CONCURRENCIA, tiempos);

  // Si la recogida se ha ido de tiempo, se dice CUÁL ha sido y cuánto: un aviso de «va lento»
  // sin el culpable obliga a adivinar entre treinta consultas. Solo cuando pasa, para no
  // ensuciar el registro con lo normal.
  if (tiempos) {
    const total = tiempos.reduce((a, b) => a + (b || 0), 0);
    if (total > AVISO_LENTO_MS) {
      const peores = tiempos.map((ms, i) => ({ ms: ms || 0, señal: NOMBRES_SENAL[i] || `#${i}` }))
        .sort((a, b) => b.ms - a.ms).slice(0, 3)
        .map((x2) => `${x2.señal} ${x2.ms} ms`).join(" · ");
      console.warn(`[dashboard] lento (${total} ms sumados${local ? ", " + local : ""}). Lo más caro: ${peores}`);
    }
  }

  // Correlación de la peor reseña reciente con la carga/incidencias de ese día.
  let lowCorr = null;
  if (low && low[0] && low[0].fecha) {
    const dia = String(low[0].fecha).slice(0, 10);
    const [resDia, incDia] = await Promise.all([
      safe(() => x.get(`SELECT COUNT(*)::int n FROM reservas WHERE dia = ?${lf}`, [dia, ...lp]), null),
      safe(() => x.get(`SELECT COUNT(*)::int n FROM maintenance_issues WHERE creado_en::date = ?::date`, [dia]), null),
    ]);
    lowCorr = { review: low[0], dia, reservasDia: resDia ? resDia.n : null, incidenciasDia: incDia ? incDia.n : null };
  }

  // Proveedor con mayor subida de gasto mes vs mes anterior.
  const prevMap = new Map((provPrev || []).map((r) => [r.proveedor, r.t]));
  const risers = (provAct || []).map((r) => { const prev = prevMap.get(r.proveedor) || 0; const delta = prev > 0 ? (r.t - prev) / prev * 100 : null; return { proveedor: r.proveedor, actual: r.t, prev, delta }; })
    .filter((r) => r.delta != null && r.delta >= 15 && r.actual >= 200).sort((a, b) => b.delta - a.delta);

  // Gasto por local: mes actual vs mes anterior.
  // A cada local, su parte del gasto de empresa. Sin esto, la gestoría de las tres sociedades
  // caía entera sobre el local donde está archivado el papel: ese salía disparado y los otros
  // dos, limpios. El aviso de «el gasto de X se ha disparado» se disparaba justo por eso.
  // Los desgloses «por local» se agrupan por CENTRO antes de nada. Dos de las fuentes siguen
  // escribiendo con el nombre de cada barra y no se pueden cambiar —las ventas las manda el
  // TPV de cada una y una reserva está donde está—, así que sin esto la Cooperativa reaparecía
  // aquí como un establecimiento más aunque ya no se pueda elegir en ninguna pantalla. Y el
  // gasto del Dashboard diría una cosa y el de Compras otra.
  const porCentro = (filas, campos) => agruparPorCentro((filas || []).filter(fila => fila.local !== LOCAL_PRUEBAS_RESERVAS), campos);
  const hoyLocalC = porCentro(hoyLocal, ["n", "personas"]);
  const ayerLocalC = porCentro(ayerLocal, ["n", "personas"]);
  const incPorLocalC = porCentro(incPorLocal, ["n"]);
  const gastoActC = porCentro(gastoAct, ["t"]);
  const gastoPrevC = porCentro(gastoPrev, ["t"]);
  const ventasLocalC = porCentro(ventasLocal, ["total"]);

  const repartirGasto = (filas, mes) => imputarGastoEmpresa({
    base: filas || [], campo: "t", locEmp: localesEmpresa || [],
    deEmpresa: (gastoEmpresa || []).filter((e) => e.mes === mes),
    // Los pesos son las ventas de los últimos 30 días, no las del mes exacto: aquí solo deciden
    // la PROPORCIÓN, y el total repartido es el mismo con unas ventas o con otras.
    ventas: (ventasLocalC || []).map((v) => ({ local: v.local, ventas: v.total })),
  }).porLocal.filter(fila => fila.local !== LOCAL_PRUEBAS_RESERVAS);
  const gastoActR = repartirGasto(gastoActC, mesActual);
  const gastoPrevR = repartirGasto(gastoPrevC, mesPrev);

  const gPrevMap = new Map((gastoPrevR || []).map((r) => [r.local, r.t]));
  const gastoLocal = (gastoActR || []).map((r) => { const prev = gPrevMap.get(r.local) || 0; const delta = prev > 0 ? (r.t - prev) / prev * 100 : null; return { local: r.local, actual: r.t, prev, delta }; })
    .sort((a, b) => b.actual - a.actual);

  // Radar por local: cruza ocupación próxima + incidencias abiertas + gasto del mes.
  const radar = buildRadar({ hoyLocal: hoyLocalC, ayerLocal: ayerLocalC, incPorLocal: incPorLocalC, gastoAct: gastoActR });

  return {
    hoy, ayer, dow, local, mesActual,
    ayerTot, ayerLocal: ayerLocalC, base, hoyTot, hoyLocal: hoyLocalC, prox7,
    recur, aging, openInc, incPorLocal: incPorLocalC,
    resAgg, low, lowCorr, repLocal,
    porPagar, domiciliadas, acreedores, masAntigua, gastoLocal, risers,
    incWorkers, plantilla, checkinsMes,
    churn, mejores, cand, facPend, radar, serieRes, sinResp, ventasTot, ventasLocal: ventasLocalC,
  };
}

function buildRadar({ hoyLocal, ayerLocal, incPorLocal, gastoAct }) {
  const locs = new Set();
  (hoyLocal || []).forEach((r) => locs.add(r.local));
  (ayerLocal || []).forEach((r) => locs.add(r.local));
  (incPorLocal || []).forEach((r) => locs.add(r.local));
  (gastoAct || []).forEach((r) => locs.add(r.local));
  const hoyMap = new Map((hoyLocal || []).map((r) => [r.local, r]));
  const incMap = new Map((incPorLocal || []).map((r) => [r.local, r.n]));
  const gasMap = new Map((gastoAct || []).map((r) => [r.local, r.t]));
  return [...locs].filter(Boolean).map((l) => ({
    local: l,
    hoyPersonas: hoyMap.get(l) ? hoyMap.get(l).personas : 0,
    hoyReservas: hoyMap.get(l) ? hoyMap.get(l).n : 0,
    incidenciasAbiertas: incMap.get(l) || 0,
    gastoMes: Math.round(gasMap.get(l) || 0),
  })).sort((a, b) => b.incidenciasAbiertas - a.incidenciasAbiertas || b.gastoMes - a.gastoMes);
}

// ── Razonamiento PURO y testeable ────────────────────────────────────────────
export function ayerNarrativa(s, localName) {
  if (!s.ayerTot || s.ayerTot.n == null) return { disponible: false, texto: "Aún no hay datos de reservas de ayer." };
  const sujeto = esc(localName || "el grupo");
  const dowN = DOW[s.dow] || "día";
  let texto = `Ayer ${sujeto} tuvo <b>${s.ayerTot.n} reserva${s.ayerTot.n === 1 ? "" : "s"}</b> (${s.ayerTot.personas} comensales)`;
  let delta = null;
  if (s.base && s.base.dias >= 3) {
    const avg = s.base.total / s.base.dias;
    delta = avg > 0 ? (s.ayerTot.n - avg) / avg * 100 : 0;
    texto += `, un ${signed(delta)} respecto a un ${dowN} normal`;
  } else {
    texto += ` (aún sin histórico suficiente para comparar con un ${dowN} normal)`;
  }
  texto += ".";
  if (!localName && s.ayerLocal && s.ayerLocal.length > 1) {
    const mejor = s.ayerLocal[0], peor = s.ayerLocal[s.ayerLocal.length - 1];
    texto += ` El más movido fue <b>${esc(mejor.local)}</b> (${mejor.personas} comensales); el más flojo, ${esc(peor.local)} (${peor.personas}).`;
  }
  return { disponible: true, texto, delta, reservas: s.ayerTot.n, comensales: s.ayerTot.personas };
}

// "Qué tengo por delante": ocupación de hoy + próximos 7 días.
export function hoyNarrativa(s, localName) {
  if (!s.hoyTot || s.hoyTot.n == null) return { disponible: false, texto: "" };
  const sujeto = localName ? "" : " en el grupo";
  let texto = `Para hoy hay <b>${s.hoyTot.n} reserva${s.hoyTot.n === 1 ? "" : "s"}</b> (${s.hoyTot.personas} comensales)${sujeto}`;
  if (!localName && s.hoyLocal && s.hoyLocal.length) {
    const top = s.hoyLocal[0];
    if (top && top.personas > 0) texto += `; el que más llena es <b>${esc(top.local)}</b> (${top.personas})`;
  }
  if (s.prox7 && s.prox7.n != null) texto += `. Los próximos 7 días suman ${s.prox7.n} reservas (${s.prox7.personas} comensales)`;
  texto += ".";
  const vacio = (s.hoyTot.n === 0) && (!s.prox7 || s.prox7.n === 0);
  if (vacio) texto = `No hay reservas registradas para hoy ni los próximos días${localName ? "" : " en ningún local"}. Si esperas servicio, conviene revisar que Sara esté tomando reservas.`;
  return { disponible: true, texto, hoy: s.hoyTot, prox7: s.prox7 || null, alerta: vacio };
}

export function buildConcerns(s, { localName, whatsappConnected } = {}) {
  const out = [];
  const scope = localName ? ` en ${esc(localName)}` : "";

  if (whatsappConnected === false)
    out.push({ sev: "crit", tipo: "whatsapp", titulo: "Sara está desconectada de WhatsApp", narrativa: "Mientras WhatsApp esté caído, Sara no responde a los clientes y se pueden perder reservas sin que nos enteremos.", decision: "Reconectaría ahora mismo escaneando el QR. Es lo primero del día.", impacto: "Cada hora caída son reservas y clientes perdidos.", go: "whatsapp" });

  if (s.recur && s.recur.length) {
    const r = s.recur[0];
    const rt = esc(r.titulo), rl = esc(r.local);
    out.push({ sev: r.c >= 3 ? "crit" : "imp", tipo: "mantenimiento", titulo: `«${rt}» se repite en ${rl}`, narrativa: `La incidencia «${rt}» de ${rl} se ha repetido <b>${r.c} veces</b> en las últimas semanas. No es mala suerte: es un equipo o un proveedor que no está resolviendo el problema de raíz.`, decision: `No la repararía otra vez. A partir de la 3ª intervención, sustituir sale más a cuenta que seguir pagando reparaciones. Pediría hoy presupuesto de sustitución.`, impacto: "Dejas de pagar reparaciones recurrentes y evitas un corte de servicio en plena hora punta.", go: "mantenimiento" });
  }

  // Dinero que debo: factura antigua sin pagar.
  if (s.masAntigua && s.masAntigua.fecha) {
    const dias = diasEntre(s.hoy, s.masAntigua.fecha);
    if (dias >= 45) {
      const dom = s.domiciliadas && s.domiciliadas.n ? ` Aparte, ${eur(s.domiciliadas.total)} domiciliados que cobra el banco (${s.domiciliadas.n}).` : "";
      const tot = (s.porPagar && s.porPagar.total ? ` En total hay ${eur(s.porPagar.total)} sin pagar (${s.porPagar.n} facturas).` : "") + dom;
      out.push({ sev: dias >= 75 ? "crit" : "imp", tipo: "facturas", titulo: `Factura de ${esc(s.masAntigua.proveedor || "un proveedor")} sin pagar desde hace ${dias} días`, narrativa: `La factura más antigua pendiente (${eur(s.masAntigua.total || 0)}) lleva <b>${dias} días</b> sin pagarse.${tot} Los proveedores que se cansan de esperar suben precios o dejan de servir.`, decision: `Comprueba la fecha, el documento original y si el pago ya está registrado. Después revisa el vencimiento y acuerda el siguiente paso con el proveedor.`, impacto: "Mantienes la relación con proveedores y evitas recargos o cortes de suministro.", go: "facturas" });
    }
  }

  // Gasto de un local disparado mes vs mes.
  if (s.gastoLocal && s.gastoLocal.length) {
    const sube = s.gastoLocal.filter((g) => g.delta != null && g.delta >= 25 && g.actual >= 500).sort((a, b) => b.delta - a.delta)[0];
    if (sube) out.push({ sev: "imp", tipo: "facturas", titulo: `El gasto de ${esc(sube.local)} se ha disparado`, narrativa: `${esc(sube.local)} lleva gastado <b>${eur(sube.actual)}</b> este mes, un <b>${signed(sube.delta)}</b> más que el mes pasado (${eur(sube.prev)}). Sin ventas conectadas no puedo saber si lo justifica más facturación, pero el salto es grande.`, decision: `Miraría qué facturas concretas lo explican. Si no hay más ventas detrás, hay una fuga de coste que cortar.`, impacto: "Cada euro de coste que se dispara sin ventas detrás sale directo del margen.", go: "facturas" });
  }

  if (s.aging && s.aging.length) {
    const a = s.aging[0]; const dias = diasEntre(s.hoy, a.creado_en); const al = esc(a.local);
    out.push({ sev: "imp", tipo: "mantenimiento", titulo: `Incidencia estancada en ${al}`, narrativa: `«${esc(a.titulo)}» lleva <b>${dias} días</b> abierta sin resolver${scope ? "" : ` en ${al}`}. Cuanto más espera, más caro sale y peor imagen da.`, decision: `La cerraría hoy o la escalaría a un técnico externo. Nada debería llevar más de 3 días abierto.`, impacto: "Evitas que una avería menor se convierta en una gorda.", go: "mantenimiento" });
  }

  // Reputación de un local en riesgo.
  if (s.repLocal && s.repLocal.length) {
    const peor = s.repLocal[0];
    if (peor && peor.media > 0 && peor.media <= 3.8 && peor.n >= 5) { const pl = esc(peor.location_name); out.push({ sev: peor.media <= 3.2 ? "crit" : "imp", tipo: "resenas", titulo: `La reputación de ${pl} está en riesgo`, narrativa: `${pl} tiene una media de <b>${peor.media}★</b> (${peor.n} reseñas en los últimos meses), por debajo del resto. En hostelería, media estrella en Google cambia cuántos clientes nuevos entran por la puerta.`, decision: `Leería las últimas reseñas de ese local, respondería a las negativas y hablaría con el encargado de qué está fallando en sala o cocina.`, impacto: "La nota de Google es el escaparate: subirla medio punto llena mesas.", go: "marketing" }); }
  }

  if (s.lowCorr) {
    const lc = s.lowCorr; const lugar = lc.review.location_name ? ` (${esc(lc.review.location_name)})` : "";
    let conexion = "";
    if (lc.incidenciasDia > 0) conexion = ` Y coincide con una incidencia registrada ese mismo día${lugar}. Probablemente están relacionadas.`;
    else if (lc.reservasDia && lc.reservasDia >= 20) conexion = ` Cayó el día de más carga del mes (${lc.reservasDia} reservas): probablemente fue saturación de sala, no mala comida.`;
    out.push({ sev: "imp", tipo: "resenas", titulo: `Reseña de ${lc.review.rating}★ el ${esc(lc.dia)}`, narrativa: `«${esc(String(lc.review.text || "").slice(0, 120))}»${conexion}`, decision: `Respondería públicamente hoy con educación y revisaría qué pasó ese turno para que no se repita.`, impacto: "Una respuesta rápida y honesta recupera reputación; ignorarla la hunde.", go: "marketing" });
  }

  // Equipo: trabajador con incidencias acumuladas.
  if (s.incWorkers && s.incWorkers.length && s.incWorkers[0].c >= 2) {
    const w = s.incWorkers[0]; const wn = esc(w.nombre || "Un trabajador");
    out.push({ sev: "imp", tipo: "rrhh", titulo: `${esc(nombreCorto(w.nombre)) || "Un trabajador"} acumula incidencias`, narrativa: `${wn}${w.local ? ` (${esc(w.local)})` : ""} tiene <b>${w.c} incidencias</b> registradas en las últimas semanas. Cuando se acumulan, no suele ser solo la persona: puede ser sobrecarga, falta de formación o un problema de equipo.`, decision: `Me sentaría a hablar con esa persona esta semana, antes de que la situación derive en una baja o una marcha.`, impacto: "Cuidar a tiempo a quien flojea evita perderlo y tener que formar a otro desde cero.", go: "rrhh" });
  }

  if (s.churn && s.churn.length) {
    const top = s.churn.slice(0, 3).map((c) => esc(nombreCorto(c.nombre))).filter(Boolean);
    out.push({ sev: s.churn.length >= 5 ? "imp" : "info", tipo: "clientes", titulo: `${s.churn.length} clientes habituales se están enfriando${scope}`, narrativa: `${s.churn.length} personas que venían a menudo (3+ reservas) llevan <b>más de 6 semanas</b> sin volver. Perder un habitual es mucho más caro que recuperar uno.`, decision: `Hoy llamaría o mandaría un mensaje personal a los de más valor${top.length ? `: ${top.join(", ")}` : ""}. Un "te echamos de menos" funciona.`, impacto: "Recuperar un habitual cuesta una llamada; captar uno nuevo cuesta una campaña.", go: "clientes" });
  }

  if (s.risers && s.risers.length) {
    const r = s.risers[0]; const rp = esc(r.proveedor);
    out.push({ sev: "info", tipo: "proveedores", titulo: `${rp} está subiendo el gasto`, narrativa: `El gasto con <b>${rp}</b> ha subido un <b>${signed(r.delta)}</b> respecto al mes anterior${scope}. O han subido precios o estamos pidiendo de más.`, decision: `Revisaría la última factura y renegociaría, o pediría una alternativa antes de que se consolide.`, impacto: "Un punto de coste de compras se lo come el margen directamente.", go: "facturas" });
  }

  // Equipo: check-ins del mes sin hacer (solo si vamos avanzados de mes).
  if (s.plantilla && s.checkinsMes && s.plantilla.n > 0) {
    const hechos = s.checkinsMes ? s.checkinsMes.n : 0;
    const faltan = Math.max(0, s.plantilla.n - hechos);
    const diaMes = Number(s.hoy.slice(8, 10));
    if (faltan >= 3 && diaMes >= 18) out.push({ sev: "info", tipo: "rrhh", titulo: `${faltan} conversaciones pendientes con el equipo activo`, narrativa: `Este mes has hablado con ${hechos} de ${s.plantilla.n} personas del equipo. A quien no escuchas, no sabes cómo está.`, decision: `${s.plantilla.sin_telefono ? `Primero completa el contacto de ${s.plantilla.sin_telefono} personas sin teléfono. Después, organiza las conversaciones pendientes.` : `Organiza las ${faltan} conversaciones pendientes con las personas activas de este ámbito.`}`, impacto: "El equipo que se siente escuchado rota menos.", go: "rrhh" });
  }

  if (s.cand && s.cand.n > 0) {
    let age = null; if (s.cand.oldest) age = diasEntre(s.hoy, s.cand.oldest);
    out.push({ sev: "info", tipo: "rrhh", titulo: `${s.cand.n} candidatura${s.cand.n === 1 ? "" : "s"} sin revisar`, narrativa: `Hay ${s.cand.n} candidatura${s.cand.n === 1 ? "" : "s"} esperando${age && age >= 2 ? `, la más antigua de hace ${age} días` : ""}. Los buenos candidatos se enfrían rápido.`, decision: `Las revisaría hoy y contactaría a los que encajen antes de que los pille otro.`, impacto: "El mejor talento dura días disponible, no semanas.", go: "rrhh" });
  }

  const order = { crit: 0, imp: 1, info: 2 };
  return out.sort((a, b) => order[a.sev] - order[b.sev]).slice(0, 7);
}

export function buildAgenda(concerns) {
  return concerns.filter((c) => c.sev !== "info").slice(0, 4).map((c) => ({ t: c.titulo, decision: c.decision, go: c.go }));
}

// El veredicto de Sara: lo primero que se lee. Sintetiza como lo diría una Directora General.
export function buildTitular(concerns, localName) {
  const donde = localName ? ` en ${localName}` : "";
  if (!concerns.length) return `Hoy${donde} no hay nada urgente. Buen día para cuidar el servicio, reconocer al equipo y preparar lo que viene.`;
  const crit = concerns.filter((c) => c.sev === "crit").length;
  const first = concerns[0];
  const resto = concerns.length - 1;
  const cola = resto > 0 ? ` Luego hay ${resto} cosa${resto === 1 ? "" : "s"} más que mirar, pero esto es lo que movería la aguja.` : "";
  if (crit) return `Si hoy solo haces una cosa${donde}, que sea esta: ${first.titulo.charAt(0).toLowerCase() + first.titulo.slice(1)}.${cola}`;
  return `Hoy${donde} no hay fuegos que apagar, pero yo me ocuparía de que ${first.titulo.charAt(0).toLowerCase() + first.titulo.slice(1)}.${cola}`;
}

export async function getDashboard(x, { now, whatsappConnected = null, local = null } = {}) {
  const hoy = (now || new Date().toISOString()).slice(0, 10);
  const s = await gatherSignals(x, { hoy, local });
  const localName = local || null;
  const concerns = buildConcerns(s, { localName, whatsappConnected });
  const agenda = buildAgenda(concerns);

  return {
    fecha: hoy, ayerFecha: s.ayer, scope: { local: localName },
    titular: buildTitular(concerns, localName),
    ayer: ayerNarrativa(s, localName),
    hoy: hoyNarrativa(s, localName),
    preocupaciones: concerns,
    agenda,
    decisionSara: concerns.length ? concerns[0].decision : null,
    radarLocales: local ? [] : (s.radar || []),
    dinero: {
      // Céntimos exactos y misma definición que Compras (src/modules/facturas/por-pagar.js). Si la
      // consulta falla sale `null`, no 0: un error no puede parecer «no debes nada».
      porPagar: s.porPagar ? { total: importe2(s.porPagar.total), n: s.porPagar.n } : null,
      domiciliadas: s.domiciliadas ? { total: importe2(s.domiciliadas.total), n: s.domiciliadas.n } : null,
      acreedores: (s.acreedores || []).map((a) => ({ proveedor: a.proveedor, total: Math.round(a.t), n: a.n })),
      masAntigua: s.masAntigua ? { proveedor: s.masAntigua.proveedor, total: Math.round(s.masAntigua.total || 0), fecha: String(s.masAntigua.fecha).slice(0, 10), dias: diasEntre(hoy, s.masAntigua.fecha) } : null,
      gastoLocal: (s.gastoLocal || []).slice(0, 8).map((g) => ({ local: g.local, actual: Math.round(g.actual), prev: Math.round(g.prev), delta: g.delta == null ? null : Math.round(g.delta) })),
      sinFuente: { disponible: false, fuente: "TPV Ágora", nota: "Registramos lo que gastamos, no lo que ingresamos. Con Ágora, Sara cruzará ventas y margen por local; hasta entonces, aquí solo hay gasto." },
    },
    equipo: {
      incidencias: (s.incWorkers || []).map((w) => ({ nombre: w.nombre, local: w.local, c: w.c })),
      checkins: s.plantilla ? { plantilla: s.plantilla.n, hechos: s.checkinsMes ? s.checkinsMes.n : null, mes: s.mesActual } : null,
      sinFuente: { disponible: false, fuente: "Horarios y fichajes", nota: "Este resumen todavía no incorpora turnos ni fichajes. Consulta esos módulos para comprobar la presencia; aquí solo se muestran incidencias y conversaciones registradas." },
    },
    clientes: {
      enfriando: (s.churn || []).slice(0, 8).map((c) => ({ nombre: c.nombre, telefono: c.telefono, visitas: c.visitas, ultima: String(c.ultima || "").slice(0, 10), local: c.local })),
      mejores: (s.mejores || []).map((c) => ({ nombre: c.nombre, telefono: c.telefono, visitas: c.visitas, ultima: String(c.ultima || "").slice(0, 10), local: c.local })),
    },
    reputacionLocales: (s.repLocal || []).map((r) => ({ local: r.location_name, media: r.media, n: r.n })),
    resenas: { media: s.resAgg ? s.resAgg.media : 0, total: s.resAgg ? s.resAgg.total : 0, sinResponder: s.sinResp ? s.sinResp.n : 0, sinResponderRecientes: s.sinResp ? s.sinResp.recientes : null },
    serieReservas: (s.serieRes || []).map((r) => ({ dia: String(r.dia).slice(0, 10), n: r.n, personas: r.personas })),
    ventas: (s.ventasTot && s.ventasTot.dias > 0)
      ? { disponible: true, total: Math.round(s.ventasTot.total), dias: s.ventasTot.dias, porLocal: (s.ventasLocal || []).map((v) => ({ local: v.local, total: Math.round(v.total) })) }
      : { disponible: false },
    mantenimiento: { abiertas: s.openInc ? s.openInc.n : 0 },
    whatsapp: { connected: whatsappConnected },
  };
}
