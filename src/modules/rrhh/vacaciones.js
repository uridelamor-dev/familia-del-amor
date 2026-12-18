// CONTADORES DE VACACIONES Y ASUNTOS PROPIOS. PURO (sin base de datos).
//
// Reglas de Dirección (Uriel, dic 2026), que es lo único que este módulo da por cierto:
//   · Locales: 30 días NATURALES de vacaciones y 2 de asuntos propios al año.
//   · Oficina: 22 días LABORABLES de vacaciones y 1 de asuntos propios al año.
//   · Los días que sobran pasan al año siguiente (arrastre).
//   · Lo aprueba Dirección. El trabajador ve sus contadores.
//   · El control empieza en 2027: antes no hay arrastre calculado (si alguien trae días de
//     2026, Dirección los apunta como ajuste).
//
// LO QUE ESTE MÓDULO NO DECIDE (pendiente de validar con la gestoría, ver docs/rrhh/REGISTRO.md):
//   · El prorrateo de quien entra o sale a mitad de año: se aplica la parte proporcional de los
//     días del año en alta, redondeada a medio día hacia arriba. Es la práctica habitual, pero
//     el convenio puede decir otra cosa.
//   · Los festivos de la oficina: «laborables» aquí es de lunes a viernes. Los festivos no se
//     descuentan porque el panel no tiene el calendario laboral; si una solicitud de la oficina
//     cae en festivo, Dirección lo corrige con un ajuste.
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

/** Modalidad por defecto según el centro: la oficina (o sin local) cuenta laborables. */
export function modalidadDe({ local = "", modalidad = null } = {}) {
  if (modalidad === "oficina" || modalidad === "local") return modalidad;
  return !String(local || "").trim() || /oficina/i.test(local) ? "oficina" : "local";
}

/** Días de [desde, hasta] dentro del año, en naturales o laborables (lunes a viernes). */
export function diasEnAnio(desde, hasta, anio, unidad = "naturales") {
  const ini = String(desde) > `${anio}-01-01` ? String(desde) : `${anio}-01-01`;
  const fin = String(hasta) < `${anio}-12-31` ? String(hasta) : `${anio}-12-31`;
  if (fin < ini) return 0;
  let n = 0;
  for (let d = dia(ini); iso(d) <= fin; d.setUTCDate(d.getUTCDate() + 1)) {
    const dow = d.getUTCDay();
    if (unidad === "laborables" && (dow === 0 || dow === 6)) continue;
    n++;
  }
  return n;
}

const diasDelAnio = (anio) => ((anio % 4 === 0 && anio % 100 !== 0) || anio % 400 === 0 ? 366 : 365);
const medioArriba = (x) => Math.ceil(x * 2) / 2;

/** Derecho del año, prorrateado si entra o sale ese año. */
export function derechoAnual({ anio, modalidad, fechaAlta = null, fechaBaja = null }) {
  const r = REGLAS[modalidad] || REGLAS.local;
  const ini = fechaAlta && String(fechaAlta) > `${anio}-01-01` ? String(fechaAlta).slice(0, 10) : `${anio}-01-01`;
  const fin = fechaBaja && String(fechaBaja) < `${anio}-12-31` ? String(fechaBaja).slice(0, 10) : `${anio}-12-31`;
  if (fin < ini) return { vacaciones: 0, asuntos_propios: 0, proporcional: true, diasAlta: 0 };
  const diasAlta = diasEnAnio(ini, fin, anio, "naturales");
  const total = diasDelAnio(anio);
  const proporcional = diasAlta < total;
  const f = diasAlta / total;
  return {
    vacaciones: proporcional ? medioArriba(r.vacaciones * f) : r.vacaciones,
    asuntos_propios: proporcional ? medioArriba(r.asuntos_propios * f) : r.asuntos_propios,
    proporcional, diasAlta,
  };
}

/**
 * Contador de un año para una persona.
 * @param ausencias filas de hor_ausencias de la persona (cualquier año, cualquier estado)
 * @param ajustes filas de rrhh_vacaciones_ajustes de la persona
 * Devuelve, por tipo: derecho, arrastre (del año anterior), ajustes, disfrutados, pendientes y quedan.
 */
export function contador({ anio, modalidad, fechaAlta = null, fechaBaja = null, ausencias = [], ajustes = [] }) {
  const unidad = (REGLAS[modalidad] || REGLAS.local).unidad;
  const uno = (a) => {
    const der = derechoAnual({ anio: a, modalidad, fechaAlta, fechaBaja });
    const r = {};
    for (const t of TIPOS_CONTADOS) {
      const contar = (estado) => ausencias.filter((x) => x.tipo === t && x.estado === estado)
        .reduce((s, x) => s + diasEnAnio(x.desde, x.hasta, a, t === "vacaciones" ? unidad : "naturales"), 0);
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
    if (a === anio) Object.assign(salida, r, { proporcional: der.proporcional, unidad, modalidad, anio });
    // Lo que sobra (o falta) pasa al año siguiente: decisión de Dirección, sin tope.
    arrastre = { vacaciones: r.vacaciones.quedan, asuntos_propios: r.asuntos_propios.quedan };
  }
  if (anio < PRIMER_ANIO) return { anio, modalidad, unidad, antesDelControl: true };
  return salida;
}

/** Lo que cuesta una solicitud en el contador de su año (para avisar antes de aprobar). */
export function costeSolicitud({ tipo, desde, hasta, modalidad }) {
  const unidad = tipo === "vacaciones" ? (REGLAS[modalidad] || REGLAS.local).unidad : "naturales";
  const a1 = Number(String(desde).slice(0, 4)), a2 = Number(String(hasta).slice(0, 4));
  const porAnio = {};
  for (let a = a1; a <= a2; a++) porAnio[a] = diasEnAnio(desde, hasta, a, unidad);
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
