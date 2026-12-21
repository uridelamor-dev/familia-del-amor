// CONTADORES DE VACACIONES Y ASUNTOS PROPIOS. PURO (sin base de datos).
//
// Reglas de Dirección (Uriel, dic 2026), que es lo único que este módulo da por cierto:
//   · Locales: 30 días NATURALES de vacaciones y 2 de asuntos propios al año.
//   · Oficina: 22 días LABORABLES de vacaciones y 1 de asuntos propios al año.
//   · Los días que sobran pasan al año siguiente (arrastre).
//   · Oficina a tiempo parcial (dic 2026): lo que cuenta son los DÍAS que trabaja a la semana,
//     no las horas. 22 × días ÷ 5, redondeado a medio día hacia arriba: 4 días → 17,6 → 18;
//     6 h de lunes a viernes → 22. Y una solicitud solo gasta SUS días de trabajo: si no viene
//     los miércoles, pedir de lunes a viernes cuesta 4. Los días salen del contrato
//     (`hor_contratos.dias_trabajo`, p. ej. "1,2,4,5" = L-M-J-V); sin ellos, de lunes a viernes.
//   · Locales: 30 naturales para todos, hagan las horas o los días que hagan.
//   · Lo aprueba Dirección. El trabajador ve sus contadores.
//   · El control empieza en 2027: antes no hay arrastre calculado (si alguien trae días de
//     2026, Dirección los apunta como ajuste).
//
// LO QUE ESTE MÓDULO NO DECIDE (pendiente de validar con la gestoría, ver docs/rrhh/REGISTRO.md):
//   · El prorrateo de quien entra o sale a mitad de año: se aplica la parte proporcional de los
//     días del año en alta, redondeada a medio día hacia arriba. Es la práctica habitual, pero
//     el convenio puede decir otra cosa.
//   · Los festivos de la oficina: desde dic 2026 los GENERALES (hor_festivos sin municipio) no
//     gastan día de vacaciones en la oficina. Los locales todavía no: si una solicitud cae en
//     uno, Dirección lo corrige con un ajuste.
//   · Si los asuntos propios se cuentan en naturales o laborables: se cuentan los días de la
//     solicitud tal cual (lo normal es pedir un día suelto).
//
// LIBRO, NO SALDO: no hay ninguna columna «días que le quedan». Se calcula cada vez a partir de
// las ausencias APROBADAS y de los ajustes de Dirección (append-only), igual que la bolsa de horas.

export const PRIMER_ANIO = 2027;
export const REGLAS = {
  local: { vacaciones: 30, asuntos_propios: 2, unidad: "naturales" },
  oficina: { vacaciones: 22, asuntos_propios: 1, unidad: "laborables" },
};
export const TIPOS_CONTADOS = ["vacaciones", "asuntos_propios"];

const iso = (d) => d.toISOString().slice(0, 10);
const dia = (s) => new Date(String(s).slice(0, 10) + "T12:00:00Z");

// Días de la semana con el número de getUTCDay(): 0 domingo, 1 lunes … 6 sábado.
export const LUNES_A_VIERNES = [1, 2, 3, 4, 5];
export const NOMBRES_DIA = ["domingo", "lunes", "martes", "miércoles", "jueves", "viernes", "sábado"];

/** "1,2,4,5" o [1,2,4,5] → [1,2,4,5] ordenado (lunes primero); null si no dice nada válido. */
export function leerDiasTrabajo(v) {
  const lista = Array.isArray(v) ? v : String(v ?? "").split(/[,\s]+/);
  const n = [...new Set(lista.filter((x) => x !== "" && x !== null && x !== undefined && x !== true && x !== false).map(Number).filter((x) => Number.isInteger(x) && x >= 0 && x <= 6))];
  if (!n.length) return null;
  return n.sort((a, b) => ((a + 6) % 7) - ((b + 6) % 7));
}

/**
 * Qué días trabaja la persona en una fecha, según el contrato que la cubre. Sin contrato que la
 * cubra o sin días apuntados: de lunes a viernes (lo de siempre).
 */
export function diasTrabajoEn(contratos, fecha) {
  const f = String(fecha).slice(0, 10);
  const c = (contratos || []).filter((x) => String(x.desde) <= f && (!x.hasta || String(x.hasta) >= f))
    .sort((a, b) => String(b.desde).localeCompare(String(a.desde)))[0];
  return (c && leerDiasTrabajo(c.dias_trabajo)) || LUNES_A_VIERNES;
}

/** Modalidad por defecto según el centro: la oficina (o sin local) cuenta laborables. */
export function modalidadDe({ local = "", modalidad = null } = {}) {
  if (modalidad === "oficina" || modalidad === "local") return modalidad;
  return !String(local || "").trim() || /oficina/i.test(local) ? "oficina" : "local";
}

/**
 * Días de [desde, hasta] dentro del año, en naturales o laborables. «Laborables» son los días
 * que esa persona trabaja según su contrato de cada fecha (sin contratos: de lunes a viernes).
 */
// `festivos` (días ISO): en la oficina («laborables») un festivo no gasta día de vacaciones
// (dic 2026; de momento solo los generales). En los locales («naturales») no cambia nada.
export function diasEnAnio(desde, hasta, anio, unidad = "naturales", contratos = null, festivos = null) {
  const ini = String(desde) > `${anio}-01-01` ? String(desde) : `${anio}-01-01`;
  const fin = String(hasta) < `${anio}-12-31` ? String(hasta) : `${anio}-12-31`;
  if (fin < ini) return 0;
  let n = 0;
  for (let d = dia(ini); iso(d) <= fin; d.setUTCDate(d.getUTCDate() + 1)) {
    if (unidad === "laborables" && !(contratos ? diasTrabajoEn(contratos, iso(d)) : LUNES_A_VIERNES).includes(d.getUTCDay())) continue;
    if (unidad === "laborables" && festivos && festivos.has(iso(d))) continue;
    n++;
  }
  return n;
}

const diasDelAnio = (anio) => ((anio % 4 === 0 && anio % 100 !== 0) || anio % 400 === 0 ? 366 : 365);
const medioArriba = (x) => Math.ceil(x * 2) / 2;

/**
 * Derecho del año, prorrateado si entra o sale ese año. En la oficina, además, en proporción a
 * los días que trabaja a la semana, tramo a tramo si le cambian el contrato a mitad de año
 * (cada día del año aporta 22 × sus días de esa semana ÷ 5, partido por los días del año).
 */
export function derechoAnual({ anio, modalidad, fechaAlta = null, fechaBaja = null, contratos = null }) {
  const r = REGLAS[modalidad] || REGLAS.local;
  const ini = fechaAlta && String(fechaAlta) > `${anio}-01-01` ? String(fechaAlta).slice(0, 10) : `${anio}-01-01`;
  const fin = fechaBaja && String(fechaBaja) < `${anio}-12-31` ? String(fechaBaja).slice(0, 10) : `${anio}-12-31`;
  if (fin < ini) return { vacaciones: 0, asuntos_propios: 0, proporcional: true, diasAlta: 0 };
  const diasAlta = diasEnAnio(ini, fin, anio, "naturales");
  const total = diasDelAnio(anio);
  const f = diasAlta / total;
  let vac = r.vacaciones * f, porDias = false;
  if (r.unidad === "laborables" && contratos && contratos.length) {
    let suma = 0;
    for (let d = dia(ini); iso(d) <= fin; d.setUTCDate(d.getUTCDate() + 1)) suma += diasTrabajoEn(contratos, iso(d)).length;
    const media = suma / diasAlta;                    // días por semana, de media en el año
    porDias = Math.abs(media - 5) > 1e-9;
    vac = r.vacaciones * f * (media / 5);
  }
  const proporcional = diasAlta < total || porDias;
  return {
    vacaciones: proporcional ? medioArriba(vac) : r.vacaciones,
    asuntos_propios: diasAlta < total ? medioArriba(r.asuntos_propios * f) : r.asuntos_propios,
    proporcional, diasAlta,
  };
}

/**
 * Contador de un año para una persona.
 * @param ausencias filas de hor_ausencias de la persona (cualquier año, cualquier estado)
 * @param ajustes filas de rrhh_vacaciones_ajustes de la persona
 * Devuelve, por tipo: derecho, arrastre (del año anterior), ajustes, disfrutados, pendientes y quedan.
 */
export function contador({ anio, modalidad, fechaAlta = null, fechaBaja = null, ausencias = [], ajustes = [], contratos = null, festivos = null }) {
  const fest = festivos ? new Set(festivos) : null;
  const unidad = (REGLAS[modalidad] || REGLAS.local).unidad;
  const uno = (a) => {
    const der = derechoAnual({ anio: a, modalidad, fechaAlta, fechaBaja, contratos });
    const r = {};
    for (const t of TIPOS_CONTADOS) {
      const contar = (estado) => ausencias.filter((x) => x.tipo === t && x.estado === estado)
        .reduce((s, x) => s + diasEnAnio(x.desde, x.hasta, a, t === "vacaciones" ? unidad : "naturales", contratos, fest), 0);
      const aj = ajustes.filter((x) => Number(x.anio) === a && x.tipo === t).reduce((s, x) => s + Number(x.dias || 0), 0);
      r[t] = { derecho: der[t], ajustes: aj, disfrutados: contar("aprobada"), pendientes: contar("pendiente") };
    }
    return { r, der };
  };
  // El arrastre se calcula hacia atrás hasta PRIMER_ANIO (antes no hay control).
  const salida = {};
  let arrastre = { vacaciones: 0, asuntos_propios: 0 };
  for (let a = PRIMER_ANIO; a <= anio; a++) {
    const { r, der } = uno(a);
    for (const t of TIPOS_CONTADOS) {
      const x = r[t];
      x.arrastre = arrastre[t];
      x.quedan = x.derecho + x.arrastre + x.ajustes - x.disfrutados;
      x.quedanSiSeAprueba = x.quedan - x.pendientes;
    }
    if (a === anio) {
      // Para explicárselo a la persona: los días que trabaja ahora (o al final del año, si el
      // año ya pasó) y la base de 22. Solo tiene sentido en laborables.
      const ref = `${anio}-12-31` < new Date().toISOString().slice(0, 10) ? `${anio}-12-31`
        : (new Date().toISOString().slice(0, 4) === String(anio) ? new Date().toISOString().slice(0, 10) : `${anio}-01-01`);
      const diasTrabajo = unidad === "laborables" ? diasTrabajoEn(contratos, ref) : null;
      Object.assign(salida, r, { proporcional: der.proporcional, unidad, modalidad, anio,
        base: (REGLAS[modalidad] || REGLAS.local).vacaciones, diasTrabajo });
    }
    // Lo que sobra (o falta) pasa al año siguiente: decisión de Dirección, sin tope.
    arrastre = { vacaciones: r.vacaciones.quedan, asuntos_propios: r.asuntos_propios.quedan };
  }
  if (anio < PRIMER_ANIO) return { anio, modalidad, unidad, antesDelControl: true };
  return salida;
}

/** Lo que cuesta una solicitud en el contador de su año (para avisar antes de aprobar). */
export function costeSolicitud({ tipo, desde, hasta, modalidad, contratos = null, festivos = null }) {
  const fest = festivos ? new Set(festivos) : null;
  const unidad = tipo === "vacaciones" ? (REGLAS[modalidad] || REGLAS.local).unidad : "naturales";
  const a1 = Number(String(desde).slice(0, 4)), a2 = Number(String(hasta).slice(0, 4));
  const porAnio = {};
  for (let a = a1; a <= a2; a++) porAnio[a] = diasEnAnio(desde, hasta, a, unidad, contratos, fest);
  return { unidad, porAnio, total: Object.values(porAnio).reduce((s, n) => s + n, 0) };
}

export const VACACIONES_SCHEMA = `
CREATE TABLE IF NOT EXISTS rrhh_vacaciones_ajustes (
  id SERIAL PRIMARY KEY,
  worker_id INTEGER NOT NULL,
  anio INTEGER NOT NULL,
  tipo TEXT NOT NULL CHECK (tipo IN ('vacaciones','asuntos_propios')),
  dias NUMERIC(5,1) NOT NULL,
  motivo TEXT NOT NULL,
  autor TEXT NOT NULL,
  creado_en TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_vac_ajustes_worker ON rrhh_vacaciones_ajustes (worker_id, anio);
ALTER TABLE rrhh_datos_alta ADD COLUMN IF NOT EXISTS vacaciones_modalidad TEXT;
`;
