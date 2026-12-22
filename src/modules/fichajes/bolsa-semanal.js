// Fichajes — la bolsa medida contra el CONTRATO, por semanas. PURO.
//
// Decisión de Uriel (dic 2026): en hostelería se cobra un fijo y se mide la jornada por
// semanas. La bolsa debe decir «lo fichado menos lo que dice su contrato», no «menos el
// cuadrante»: si el cuadrante le pone 46 h una semana de verano, esas 6 h son suyas.
//
// NO se toca el libro diario. Cada jornada validada sigue apuntando (validado − planificado),
// que es la señal de puntualidad. Esto añade UN movimiento por persona y semana:
//
//     semana = Σ planificado de sus jornadas validadas − lo que tocaba por contrato
//
// y la suma de los dos da exactamente  Σ validado − contrato.  Un día que tenía turno y no
// vino no tiene jornada validada: no suma planificado, y la semana lo cuenta como hora debida.
//
// Lo que tocaba por contrato se rebaja con lo que no se puede trabajar:
//   · Días fuera de alta (o antes de que empiece la bolsa semanal): parte proporcional, 1/7.
//   · Cada día con una ausencia aprobada (vacaciones, baja, permiso, asuntos propios o un
//     DÍA LIBRE de la bolsa) descuenta una JORNADA MEDIA (horas ÷ días que trabaja), y nunca
//     más que la semana entera. Tres días de vacaciones de lunes a miércoles con 40 h en 5
//     días: tocan 16 h. Una semana entera de vacaciones: 0. (Con 1/7 por día natural, esos
//     tres días dejaban 22,9 h y la persona «debía» 7 h por irse de vacaciones.)
//   · El día libre descuenta lo mismo que se le resta de la bolsa al aprobarlo: sale a cero.

const DIA = 86400000;
export const masDias = (iso, n) => new Date(Date.parse(iso + "T00:00:00Z") + n * DIA).toISOString().slice(0, 10);
export const lunesDeIso = (iso) => {
  const d = new Date(iso + "T00:00:00Z");
  return masDias(iso, -((d.getUTCDay() + 6) % 7));
};

export const TIPO_DIA_LIBRE = "compensacion";

/** El contrato vigente un día (el más reciente que haya empezado y no haya acabado). */
export function contratoEn(contratos, dia) {
  let mejor = null;
  for (const c of contratos || []) {
    if (c.desde > dia || (c.hasta && c.hasta < dia)) continue;
    if (!mejor || c.desde > mejor.desde || (c.desde === mejor.desde && Number(c.id) > Number(mejor.id))) mejor = c;
  }
  return mejor;
}

/** Minutos de una jornada media: horas de contrato ÷ días que trabaja. */
export function jornadaMediaMin(contrato) {
  if (!contrato) return 0;
  const dias = Number(contrato.dias_semana) > 0 ? Number(contrato.dias_semana) : 5;
  return Math.round((Number(contrato.horas_semana) || 0) * 60 / dias);
}

/**
 * Minutos que tocaban por contrato en la semana que empieza en `lunes`.
 * @param {{ lunes, contratos, alta, baja, desde, ausencias }} o
 *   `desde`: primer día que cuenta la bolsa semanal (antes, como si no estuviera de alta).
 *   `ausencias`: solo las APROBADAS, con { tipo, desde, hasta }.
 */
// Festivos (dic 2026, decisión de Uriel): SOLO en la oficina, y de momento solo los generales.
// Un festivo que cae en un día que esa persona trabaja (sus días del contrato; si no los dice,
// de lunes a viernes) es descanso pagado: descuenta una jornada media, como una ausencia. Si ese
// día ya tenía una ausencia, no descuenta dos veces. En los locales los festivos no tocan nada.
const diasDelContrato = (c) => {
  const n = String(c?.dias_trabajo ?? "").split(/[,\s]+/).filter(Boolean).map(Number).filter((x) => Number.isInteger(x) && x >= 0 && x <= 6);
  return n.length ? n : [1, 2, 3, 4, 5];
};
export const diaSemanaIso = (iso) => new Date(iso + "T00:00:00Z").getUTCDay();
/** Lo que descuenta un festivo a quien tiene este contrato: una jornada media si ese día trabaja. */
export const descuentoFestivo = (c, dia) => (c && diasDelContrato(c).includes(diaSemanaIso(dia)) ? jornadaMediaMin(c) : 0);

/**
 * @param festivos  días festivos (ISO) que cuentan para ESTA persona. Vacío fuera de la oficina.
 */
export function esperadoSemana({ lunes, contratos, alta, baja, desde, ausencias = [], festivos = [] }) {
  let base = 0, descuento = 0;
  const fest = new Set(festivos);
  for (let i = 0; i < 7; i++) {
    const dia = masDias(lunes, i);
    const c = contratoEn(contratos, dia);
    if (!c) continue;
    if ((alta && dia < alta) || (baja && dia > baja) || (desde && dia < desde)) continue;
    base += (Number(c.horas_semana) || 0) * 60 / 7;
    if (ausencias.some((a) => a.desde <= dia && a.hasta >= dia)) descuento += jornadaMediaMin(c);
    else if (fest.has(dia)) descuento += descuentoFestivo(c, dia);
  }
  return Math.max(0, Math.round(base - descuento));
}

/**
 * Qué escribir en el libro para una semana. Idempotente: si ya hay un movimiento vigente con
 * los mismos minutos, nada; si cambió (se validó otro día, se aprobó una baja…), contra-asiento
 * del anterior y uno nuevo. Nunca se modifica ni se borra nada.
 * @param existentes movimientos `semana` y `contra` de esa persona y semana.
 */
export function movimientosSemana({ workerId, local, lunes, periodo, planMin, esperadoMin, existentes = [], autor = "sistema" }) {
  const minutos = Math.round(planMin) - Math.round(esperadoMin);
  const contrarrestados = new Set(existentes.filter((m) => m.concepto === "contra" && m.referencia_id != null).map((m) => Number(m.referencia_id)));
  const vigentes = existentes.filter((m) => m.concepto === "semana" && !contrarrestados.has(Number(m.id)));
  const domingo = masDias(lunes, 6);
  if (vigentes.length === 1 && Number(vigentes[0].minutos) === minutos) return { insertar: [], minutos };
  if (!vigentes.length && minutos === 0) return { insertar: [], minutos };
  const insertar = vigentes.map((v) => ({
    worker_id: workerId, local, dia: domingo, periodo, concepto: "contra", minutos: -Number(v.minutos),
    clave_idem: `semcontra-${v.id}`, referencia_id: v.id, autor,
    nota: `Se recalcula la semana del ${fmt(lunes)}`,
  }));
  if (minutos !== 0) {
    insertar.push({
      worker_id: workerId, local, dia: domingo, periodo, concepto: "semana", minutos,
      clave_idem: `sem-${workerId}-${lunes}-${minutos}-${existentes.length}`, autor,
      nota: `Semana del ${fmt(lunes)}: cuadrante ${horas(planMin)} frente a contrato ${horas(esperadoMin)}`,
    });
  }
  return { insertar, minutos };
}

/** Avisos de una persona para la pantalla. Umbrales acordados con Uriel. */
export const AVISO_SALDO_ALTO_MIN = 30 * 60;
export const AVISO_SALDO_NEGATIVO_MIN = -15 * 60;
export const TOPE_EXTRA_PAGADAS_MIN = 80 * 60;
export function avisosPersona({ saldo, pagadasAnio }) {
  const out = [];
  if (saldo >= AVISO_SALDO_ALTO_MIN) out.push({ tipo: "alto", texto: `Lleva ${horas(saldo)} a favor: buen momento para darle días libres.` });
  if (saldo <= AVISO_SALDO_NEGATIVO_MIN) out.push({ tipo: "negativo", texto: `Debe ${horas(-saldo)}: conviene recuperarlas con turnos.` });
  if (pagadasAnio >= TOPE_EXTRA_PAGADAS_MIN * 0.8) out.push({ tipo: "tope", texto: `Lleva ${horas(pagadasAnio)} extra pagadas este año (tope legal 80 h).` });
  return out;
}

/** Horas → días de vacaciones con su jornada media, a una décima. */
export function diasDeMinutos(minutos, jornadaMin) {
  if (!(jornadaMin > 0)) return 0;
  return Math.floor((minutos / jornadaMin) * 10) / 10;
}

const fmt = (iso) => iso.split("-").reverse().join("/");
export const horas = (min) => {
  const m = Math.round(Math.abs(min)), s = min < 0 ? "−" : "";
  return `${s}${Math.floor(m / 60)} h${m % 60 ? ` ${m % 60} min` : ""}`;
};
