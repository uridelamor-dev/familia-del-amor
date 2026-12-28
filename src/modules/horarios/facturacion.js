// Horarios · la capa «€ Facturación» del cuadrante.
//
// La pregunta que contesta: con el personal que he puesto este día, ¿cuánto hay que facturar
// para que el personal no pase del objetivo (p. ej. el 30 % de la venta)? Y, al lado, cuánto se
// suele vender ese día de la semana, para ver de un vistazo si cubre.
//
//   facturar = horas × coste por hora ÷ objetivo × 1,10
//
// El 1,10 es el IVA: la caja lo lleva dentro y el objetivo del 35 % se mide sobre la venta SIN IVA
// (el mismo criterio del informe mensual). Hasta el 28 dic 2026 no se quitaba y salía de menos.
//
// La previsión sale de `ventas_diarias` (lo que el panel ya guarda cada día del TPV): el mismo
// día de la semana en las últimas semanas. Se da como RANGO (cuartil bajo – cuartil alto), no
// como una cifra, porque una cifra exacta prometería algo que nadie puede saber.
//
// Módulo puro: sin base de datos ni red. Lo llama server.js con las filas ya leídas.

export const SEMANAS_HISTORIA = 8;
export const MINIMO_MUESTRAS = 3;
export const OBJETIVO_DEFECTO = 35;
export const IVA = 1.1;

const DIA_MS = 86_400_000;
const dowISO = (iso) => (new Date(iso + "T12:00:00Z").getUTCDay() + 6) % 7;   // 0 = lunes
const sumarDias = (iso, n) => new Date(Date.parse(iso + "T12:00:00Z") + n * DIA_MS).toISOString().slice(0, 10);

function cuantil(ordenados, q) {
  if (!ordenados.length) return null;
  const pos = (ordenados.length - 1) * q, i = Math.floor(pos), f = pos - i;
  return ordenados[i] + (ordenados[i + 1] !== undefined ? (ordenados[i + 1] - ordenados[i]) * f : 0);
}

/** Desde qué día hay que leer ventas para prever la semana que empieza en `lunes`. */
export function rangoHistoria(lunes, semanas = SEMANAS_HISTORIA) {
  return { desde: sumarDias(lunes, -7 * semanas), hasta: sumarDias(lunes, -1) };
}

/**
 * Previsión por día de la semana.
 * @param filas  [{ local, dia: 'YYYY-MM-DD', ventas }] — puede traer varias barras del mismo centro
 * @param dias   los 7 días ISO de la semana a prever (lunes primero)
 * @returns [{ dia, mediana, lo, hi, muestras }] — null en las cifras si no hay historia bastante
 */
export function prevision(filas, dias) {
  // Varias barras del mismo centro (Blanes tiene dos TPV) se suman por día.
  const porDia = new Map();
  for (const f of filas || []) {
    const v = Number(f.ventas);
    if (!f.dia || !Number.isFinite(v)) continue;
    porDia.set(f.dia, (porDia.get(f.dia) || 0) + v);
  }
  const primero = dias[0];
  return dias.map((dia, i) => {
    // Solo días anteriores a la semana prevista, del mismo día de la semana y con venta:
    // un día a cero es un día cerrado, no un día malo, y hundiría la previsión.
    const muestras = [...porDia.entries()]
      .filter(([d, v]) => d < primero && dowISO(d) === i && v > 0)
      .map(([, v]) => v)
      .sort((a, b) => a - b);
    if (muestras.length < MINIMO_MUESTRAS) return { dia, mediana: null, lo: null, hi: null, muestras: muestras.length };
    return {
      dia,
      mediana: Math.round(cuantil(muestras, 0.5)),
      lo: Math.round(cuantil(muestras, 0.25)),
      hi: Math.round(cuantil(muestras, 0.75)),
      muestras: muestras.length,
    };
  });
}

/** Cuánto hay que facturar para que `minutos` de personal queden en el objetivo. */
export function aFacturar(minutos, costeHora, objetivoPct = OBJETIVO_DEFECTO) {
  const c = Number(costeHora), o = Number(objetivoPct);
  if (!(c > 0) || !(o > 0) || !(minutos > 0)) return 0;
  return Math.round((minutos / 60) * c / (o / 100) * IVA);
}

/**
 * ¿La venta prevista cubre lo que hay que facturar?
 *  - «cubre»: incluso un día flojo (cuartil bajo) llega.
 *  - «justo»: un día normal (mediana) llega, uno flojo no.
 *  - «faltan»: ni un día normal llega; `faltan` es cuánto.
 *  - «sin_dato»: no hay personal puesto o no hay historia.
 */
export function cubre(necesario, prev) {
  if (!(necesario > 0) || !prev || prev.mediana == null) return { estado: "sin_dato", faltan: 0 };
  if (prev.lo >= necesario) return { estado: "cubre", faltan: 0 };
  if (prev.mediana >= necesario) return { estado: "justo", faltan: 0 };
  return { estado: "faltan", faltan: Math.round(necesario - prev.mediana) };
}

/** Valida lo que se guarda: coste por hora (€/h, empresa) y objetivo (%). */
export function validarAjustes({ coste_hora, objetivo_pct } = {}) {
  const c = coste_hora === null || coste_hora === "" ? null : Number(coste_hora);
  const o = Number(objetivo_pct ?? OBJETIVO_DEFECTO);
  if (c !== null && !(Number.isFinite(c) && c > 0 && c < 200)) return { error: "El coste por hora tiene que estar entre 0 y 200 €." };
  if (!(Number.isFinite(o) && o >= 5 && o <= 80)) return { error: "El objetivo tiene que estar entre el 5 % y el 80 %." };
  return { coste_hora: c === null ? null : Math.round(c * 100) / 100, objetivo_pct: Math.round(o) };
}

/**
 * Lo que cuesta de verdad una hora de trabajo, sacado de las nóminas (28 dic 2026).
 * De cada persona solo vale un mes COMPLETO: aquel cuyo coste de empresa se repite igual en otro mes
 * de los últimos cuatro. Así quedan fuera, sin tener que adivinar nada, altas, bajas, finiquitos y pagas.
 * Las horas son las del contrato quitando los 30 días de vacaciones: esos días se pagan y no se trabajan.
 * @param personas [{ horas_semana, costes: [{ periodo: 'AAAA-MM', coste }] }]  (coste en céntimos)
 * @returns {{ coste_hora, personas, hasta } | null}  null si no hay al menos tres personas
 */
export const MINIMO_PERSONAS = 3;
const HORAS_MES = (365 - 30) / 7 / 12;
export function costeDeNominas(personas) {
  const meses = [...new Set((personas || []).flatMap((p) => p.costes.map((c) => c.periodo)))].sort().slice(-4);
  let coste = 0, horas = 0, n = 0;
  for (const p of personas || []) {
    const h = Number(p.horas_semana);
    if (!(h > 0)) continue;
    const suyos = p.costes.filter((c) => meses.includes(c.periodo) && c.coste > 0).sort((a, b) => b.periodo.localeCompare(a.periodo));
    const bueno = suyos.find((c) => suyos.some((x) => x.periodo !== c.periodo && x.coste === c.coste));
    if (!bueno) continue;
    coste += bueno.coste; horas += h * HORAS_MES; n++;
  }
  return n >= MINIMO_PERSONAS ? { coste_hora: Math.round(coste / horas) / 100, personas: n, hasta: meses.at(-1) } : null;
}

/**
 * Cómo se reparte la venta de cada día de la semana entre sus horas: [{ hora, parte }] por día, sumando 1.
 * Las 00:00 y la 01:00 son de la noche anterior (24 y 25). Con menos de tres jornadas leídas, ese día va vacío.
 * @param filas [{ dia, hora, centimos }]
 */
export function repartoHoras(filas, dias) {
  return dias.map((_, i) => {
    const jornadas = new Set(), por = new Map();
    let total = 0;
    for (const f of filas || []) {
      const c = Number(f.centimos), h = Number(f.hora);
      if (h < 0 || !Number.isFinite(c) || dowISO(f.dia) !== i) continue;
      const hora = h < 6 ? h + 24 : h;
      jornadas.add(f.dia); por.set(hora, (por.get(hora) || 0) + c); total += c;
    }
    if (jornadas.size < MINIMO_MUESTRAS || !(total > 0)) return [];
    return [...por].sort((a, b) => a[0] - b[0]).map(([hora, c]) => ({ hora, parte: Math.round(Math.max(0, c) / total * 1e4) / 1e4 }));
  });
}
