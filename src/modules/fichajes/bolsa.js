// Fichajes — bolsa de horas y periodos. PURO.
//
// ┌──────────────────────────────────────────────────────────────────────────────┐
// │  LA BOLSA ES UN LIBRO DE MOVIMIENTOS, NO UN CAMPO `saldo`.                   │
// │                                                                              │
// │  Un `saldo` que se suma y se resta se descuadra el primer día que dos cosas   │
// │  pasan a la vez, y cuando se descuadra no hay forma de saber cuándo ni por    │
// │  qué: solo queda un número que alguien tiene que creerse. Con un libro, el    │
// │  saldo es `SUM(minutos)` y siempre se puede señalar de dónde sale cada        │
// │  minuto. Corregir no modifica nada: se escribe un CONTRA-ASIENTO que anula    │
// │  el movimiento viejo, y luego el nuevo. Los dos se quedan.                    │
// └──────────────────────────────────────────────────────────────────────────────┘
//
// La idempotencia es lo que permite recalcular un mes entero sin miedo: cada movimiento
// lleva una clave que incluye la firma de los eventos que lo generaron. Recalcular tres
// veces con los mismos datos produce UN movimiento; si los datos cambian, la clave cambia
// y hace falta contra-asentar el anterior.

export const CONCEPTOS = {
  jornada:      "Diferencia entre lo validado y lo que tocaba",
  ajuste:       "Ajuste manual",
  contra:       "Anulación de un movimiento anterior",
  liquidacion:  "Horas pagadas o disfrutadas",
  arrastre:     "Saldo que viene del periodo anterior",
  pago:         "Horas pendientes liquidadas mediante pago",
  compensacion: "Horas pendientes devueltas con descanso",
  reversion:    "Deshace una liquidación registrada por error",
  semana:       "Semana: cuadrante frente a contrato",
};

// Los que consumen saldo a favor. `liquidacion` es el nombre antiguo y genérico: no lo
// escribe nadie, pero puede haber filas suyas y se quedan donde están.
export const CONCEPTOS_LIQUIDACION = ["pago", "compensacion"];

// Lo que se puede deshacer desde la pantalla. NO están `jornada` ni `contra`: esos los
// mueve el registro horario, y deshacerlos a mano por encima sería decidir las horas de
// alguien desde un botón en vez de desde sus fichajes.
export const CONCEPTOS_REVERSIBLES = ["pago", "compensacion", "ajuste"];

// ── La franquicia de la bolsa ────────────────────────────────────────────────
// NO es un umbral. Un umbral diría «a partir de 11 minutos cuenta todo», y entonces salir
// once minutos tarde valdría once y salir diez valdría cero: un salto de once minutos por
// un minuto de diferencia, y la tentación de quedarse siempre en el diez.
//
// Es una FRANQUICIA: los diez primeros minutos no se cuentan NUNCA, ni a favor ni en
// contra. Salir 25 tarde apunta 15. Salir 11 tarde apunta 1. La curva es continua.
//
// Y lo más importante: esto NO toca el tiempo trabajado. Quien hizo 8 h 11 min hizo
// 8 h 11 min en los eventos, en la jornada y en el registro legal. Lo único que decide
// esta función es cuántos minutos de esa diferencia se le deben o debe.
export const TOLERANCIA_BOLSA_MIN = 10;

export function movimientoBolsa(minValidado, minPlanificado, toleranciaMin) {
  const dif = Math.round(Number(minValidado) || 0) - Math.round(Number(minPlanificado) || 0);
  const t = Math.max(0, Math.round(Number(toleranciaMin ?? TOLERANCIA_BOLSA_MIN) || 0));
  if (Math.abs(dif) <= t) return 0;
  return dif > 0 ? dif - t : dif + t;
}

// ── Periodos de nómina ───────────────────────────────────────────────────────
// `diaInicio = 1` es el mes natural. `diaInicio = 21` es el otro caso habitual en
// hostelería (del 21 al 20), y entonces el periodo se ETIQUETA con el mes en que TERMINA:
// el que va del 21 de julio al 20 de agosto es la nómina de agosto, que es como lo llama
// todo el mundo. Es un ajuste de configuración, no una decisión que haya que tomar ahora.
export function periodoDe(dia, { diaInicio = 1 } = {}) {
  const [a, m, d] = String(dia).split("-").map(Number);
  if (!a || !m || !d) return null;
  const ini = Math.min(Math.max(Number(diaInicio) || 1, 1), 31);

  // El día de arranque se recorta al último día que EXISTE en cada mes: con `ini = 31`,
  // en febrero el periodo arranca el 28. Recortar solo el final —o no recortarlo— dejaba
  // el 28 de febrero fuera de todos los periodos y generaba un "2026-02-31" imposible.
  const arranque = (ya, ym) => Math.min(ini, diasDelMes(ya, ym));

  let ya = a, ym = m;
  if (d < arranque(a, m)) { ym -= 1; if (ym === 0) { ym = 12; ya -= 1; } }
  const desde = fecha(ya, ym, arranque(ya, ym));

  let sa = ya, sm = ym + 1;
  if (sm === 13) { sm = 1; sa += 1; }
  const hasta = restaUnDia(fecha(sa, sm, arranque(sa, sm)));

  return { desde, hasta, etiqueta: hasta.slice(0, 7), diaInicio: ini };
}

const dosD = (n) => String(n).padStart(2, "0");
const fecha = (a, m, d) => `${a}-${dosD(m)}-${dosD(d)}`;
function restaUnDia(f) {
  let [a, m, d] = f.split("-").map(Number);
  d -= 1;
  if (d === 0) { m -= 1; if (m === 0) { m = 12; a -= 1; } d = diasDelMes(a, m); }
  return fecha(a, m, d);
}
const bisiesto = (a) => (a % 4 === 0 && a % 100 !== 0) || a % 400 === 0;
const diasDelMes = (a, m) => [31, bisiesto(a) ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][m - 1];

export function periodosEntre(desde, hasta, { diaInicio = 1 } = {}) {
  const salida = [];
  let p = periodoDe(desde, { diaInicio });
  while (p && p.desde <= hasta) {
    salida.push(p);
    const siguiente = periodoDe(sumaDia(p.hasta), { diaInicio });
    if (!siguiente || siguiente.desde === p.desde) break;
    p = siguiente;
  }
  return salida;
}
function sumaDia(f) {
  let [a, m, d] = f.split("-").map(Number);
  d += 1;
  if (d > diasDelMes(a, m)) { d = 1; m += 1; if (m === 13) { m = 1; a += 1; } }
  return fecha(a, m, d);
}

// ── El libro ─────────────────────────────────────────────────────────────────
// La clave lleva dentro la firma de los eventos: si cambia el registro del día, cambia la
// clave y el movimiento viejo deja de valer.
export const claveJornada = (workerId, dia, firma) => `jornada:${workerId}:${dia}:${hash32(String(firma || ""))}`;

// Hash corto y estable. No es criptográfico y no tiene por qué serlo: solo distingue
// versiones del mismo día. (FNV-1a de 32 bits.)
export function hash32(s) {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0; }
  return h.toString(36);
}

// El saldo es la suma de TODO. Sin filtros y sin excepciones: si un movimiento ya no debe
// contar, es porque hay un contra-asiento que lo compensa, y los dos suman cero.
//
// Hubo una versión de esto que además marcaba el movimiento viejo como anulado Y escribía
// el contra-asiento: la corrección se descontaba dos veces. Un solo mecanismo, no dos.
export const saldoDe = (movimientos = []) =>
  movimientos.reduce((s, m) => s + Number(m.minutos || 0), 0);

// Cuál es el movimiento vigente de un día: el de concepto `jornada` que NADIE ha
// contra-asentado. No hace falta ninguna columna de estado para saberlo.
export function vigentesDeJornada(movimientos = []) {
  const contrarrestados = new Set(
    movimientos.filter((m) => m.concepto === "contra" && m.referencia_id != null).map((m) => Number(m.referencia_id)));
  return movimientos.filter((m) => m.concepto === "jornada" && !contrarrestados.has(Number(m.id)));
}

// Qué hay que escribir para que el día quede reflejado. Devuelve SIEMPRE lo que hay que
// INSERTAR: nunca lo que hay que modificar, porque no se modifica nada.
//
//   · Si ya existe un movimiento vigente con esta misma clave → no hay nada que hacer.
//   · Si existen movimientos de este día con OTRA clave → están obsoletos: se contra-asientan
//     y se escribe el nuevo. Los tres se quedan en el libro.
//   · Si tras la franquicia el resultado es 0, no se escribe fila: los contra-asientos de
//     lo que hubiera sí se escriben, así que el saldo del día vuelve a cero igual.
export function movimientosParaJornada({
  workerId, local, dia, minValidado, minPlanificado, toleranciaMin,
  firma, periodo, existentes = [], autor = "sistema", nota = null, ...resto
} = {}) {
  // La franquicia se aplica AQUÍ DENTRO y no se puede sortear: quien pase `minutos` hechos
  // por su cuenta se lleva un error, no una jornada sin tolerancia colada en el libro. Es
  // la única defensa real contra que dentro de un año un endpoint nuevo apunte en crudo.
  if ("minutos" in resto) {
    throw new Error("movimientosParaJornada calcula los minutos: pásale minValidado y minPlanificado");
  }
  const dif = Math.round(Number(minValidado) || 0) - Math.round(Number(minPlanificado) || 0);
  const tol = Math.max(0, Math.round(Number(toleranciaMin ?? TOLERANCIA_BOLSA_MIN) || 0));
  const minutos = movimientoBolsa(minValidado, minPlanificado, tol);

  const base = claveJornada(workerId, dia, firma);
  // Solo los movimientos DE ESTE DÍA. Quien le pase el libro entero por descuido
  // contra-asentaría el lunes al apuntar el martes y borraría horas de días que nadie ha
  // tocado. Las filas que no traen `dia` se aceptan por compatibilidad con lo ya escrito.
  const delDia = existentes.filter((m) => m.dia == null || String(m.dia) === String(dia));
  const vigentes = vigentesDeJornada(delDia);
  // «Sin cambios» = mismo registro (firma) Y misma diferencia validada − planificada. Antes
  // bastaba la firma: volver a validar el mismo día con otros minutos (505 → 600) no tocaba la
  // bolsa y la dejaba descuadrada con la jornada (auditoría RR.HH., 18 dic 2026).
  // Lo que NO cuenta como cambio es la REGLA (la franquicia): por eso se compara `dif_min`, no
  // los minutos apuntados, y un movimiento viejo sin `dif_min` se respeta tal cual (el pasado
  // no se recalcula por cambiar la norma).
  const mismaFirma = (m) => m.clave_idem === base || String(m.clave_idem || "").startsWith(base + ":");
  const mismaDecision = (m) => m.dif_min == null || Number(m.dif_min) === dif;
  if (vigentes.some((m) => mismaFirma(m) && mismaDecision(m))) return { insertar: [], sinCambios: true, minutos, diferencia: dif, tolerancia: tol };
  // Clave nueva por versión: la base de siempre la primera vez (lo ya escrito no cambia) y
  // con el número de filas del día detrás en las siguientes, para que nunca choque con una
  // fila anterior (la columna es UNIQUE).
  const clave = delDia.length ? `${base}:v${delDia.length}` : base;

  const insertar = vigentes.map((m) => ({
    worker_id: workerId, local, dia, periodo, concepto: "contra", minutos: -Number(m.minutos || 0),
    clave_idem: `contra:${m.id}`, referencia_id: m.id, autor,
    nota: "Anula el movimiento anterior de este día porque el registro cambió",
  }));
  // Sin fila de cero. Con franquicia, la inmensa mayoría de los días caen dentro y el libro
  // se llenaría de miles de líneas que no dicen nada y esconderían las que sí. Que no haya
  // movimiento ES la información: ese día no desvió nada. La prueba de lo trabajado está en
  // los eventos y en la jornada validada, que es donde tiene que estar.
  //
  // Revalidar a la baja sigue funcionando: los vigentes se contra-asientan igual, así que
  // un +15 que pasa a caer dentro de la franquicia deja su −15 y el saldo vuelve a cero.
  if (minutos !== 0) {
    insertar.push({
      worker_id: workerId, local, dia, periodo, concepto: "jornada", minutos, clave_idem: clave, autor, nota,
      dif_min: dif, tolerancia_min: tol,
    });
  }
  return { insertar, sinCambios: false, minutos, diferencia: dif, tolerancia: tol };
}

// Minutos en horas y minutos. Vive aquí y no en el navegador porque los mensajes del
// servidor («7 h 35 min pagadas») y los de la pantalla tienen que decir lo mismo: dos
// formateadores distintos acaban enseñando 455 min en un sitio y 7:35 en el de al lado.
export function enHoras(min) {
  const n = Math.abs(Math.round(Number(min) || 0));
  const h = Math.floor(n / 60), m = n % 60;
  return h ? `${h} h ${String(m).padStart(2, "0")} min` : `${m} min`;
}
export const conSigno = (min) => {
  const n = Math.round(Number(min) || 0);
  return n === 0 ? "0" : (n > 0 ? "+" : "\u2212") + enHoras(n);
};

// ── Liquidaciones ────────────────────────────────────────────────────────────
// Qué movimientos han sido deshechos. Igual que con las jornadas, NO hace falta ninguna
// columna de estado: la reversión es una fila más que apunta a la que anula. Preguntar
// «¿está revertido?» es mirar si alguien le apunta, no leer una marca que habría que
// mantener al día — y mantenerla al día significa un UPDATE, que aquí no existe.
export function revertidos(movimientos = []) {
  return new Set(movimientos
    .filter((m) => m.concepto === "reversion" && m.referencia_id != null)
    .map((m) => Number(m.referencia_id)));
}

export const estaRevertido = (mov, movimientos = []) => revertidos(movimientos).has(Number(mov?.id));

/**
 * ¿Se puede liquidar esta cantidad? Devuelve el motivo por el que NO, o null si sí.
 *
 * El saldo que entra aquí tiene que venir de sumar el libro entero en el servidor, nunca
 * del número que enseñaba la pantalla: entre que se abre el modal y se pulsa el botón
 * cabe una validación de otra persona.
 */
export function motivoNoLiquidar(saldo, minutos) {
  const s = Math.round(Number(saldo) || 0);
  const m = Math.round(Number(minutos) || 0);
  if (s <= 0) {
    return s === 0
      ? "No hay horas pendientes: el saldo está a cero."
      : "El saldo es negativo. Lo que hace la empresa con las horas que se deben no se decide desde aquí.";
  }
  if (!Number.isFinite(m) || m <= 0) return "Pon cuántos minutos se liquidan.";
  if (m > s) return `No se pueden liquidar ${m} min: el saldo pendiente es de ${s}.`;
  return null;
}

/** Se puede deshacer un pago o una compensación; una jornada NO. */
export function motivoNoRevertir(mov, movimientos = []) {
  if (!mov) return "Ese movimiento no existe.";
  if (!CONCEPTOS_REVERSIBLES.includes(mov.concepto)) {
    return mov.concepto === "jornada" || mov.concepto === "contra"
      ? "Las horas de una jornada no se deshacen desde aquí: se corrigen sus fichajes y se vuelve a validar."
      : "Ese movimiento no se puede deshacer.";
  }
  if (estaRevertido(mov, movimientos)) return "Ese movimiento ya estaba deshecho.";
  return null;
}

// ── Cierre ───────────────────────────────────────────────────────────────────
// Un periodo cerrado no admite fichajes nuevos ni correcciones: lo que entra después va
// al periodo siguiente, con su nota. Sin esto, corregir un día de marzo en noviembre
// cambiaría una nómina ya pagada y nadie se enteraría.
export function estaCerrado(cierres = [], local, dia) {
  return cierres.some((c) => c.local === local && c.desde <= dia && dia <= c.hasta && !c.reabierto_en);
}

export function motivoBloqueo(cierres, local, dia) {
  const c = cierres.find((x) => x.local === local && x.desde <= dia && dia <= x.hasta && !x.reabierto_en);
  if (!c) return null;
  return `El periodo ${c.etiqueta} (del ${c.desde} al ${c.hasta}) está cerrado desde el ${String(c.cerrado_en || "").slice(0, 10)}. ` +
         "Para tocar ese día hay que reabrirlo, y queda constancia de quién lo hizo.";
}

// ── Navegar por la revisión ──────────────────────────────────────────────────
// TODA la aritmética de calendario de la pantalla de Revisión vive aquí, y es a propósito.
// El panel no tiene bundler —no puede importar esto— así que la alternativa era escribir un
// espejo en el navegador, y un espejo de fechas acaba diciendo un mes distinto en febrero,
// o el día que se cambie `dia_inicio_periodo`. El servidor manda los rangos ya calculados y
// el panel solo pinta lo que le llega.

const MESES = ["enero", "febrero", "marzo", "abril", "mayo", "junio",
  "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre"];

const nombreMes = (iso) => MESES[Number(String(iso).slice(5, 7)) - 1] || "";
const anyoDe = (iso) => String(iso).slice(0, 4);

/** Cuántos días hay de una fecha a otra, contando las dos. */
const largo = (desde, hasta) => {
  let n = 1, d = desde;
  while (d < hasta && n < 400) { d = sumaDia(d); n++; }
  return n;
};
const restaDias = (f, n) => { let d = f; for (let i = 0; i < n; i++) d = restaUnDia(d); return d; };
const sumaDiasLocal = (f, n) => { let d = f; for (let i = 0; i < n; i++) d = sumaDia(d); return d; };

/** El lunes de esa semana. `dow` local: 0 = lunes, como en todo el módulo de horarios. */
function lunesDeIso(iso) {
  const [a, m, d] = String(iso).split("-").map(Number);
  const dow = (new Date(Date.UTC(a, m - 1, d)).getUTCDay() + 6) % 7;
  return restaDias(iso, dow);
}

/** El título de un rango, según lo que sea. Lo escribe el servidor para que sea uno solo. */
function tituloDe(desde, hasta, modo, hoy) {
  const mismoAnyo = anyoDe(hasta) === anyoDe(hoy);
  if (modo === "periodo") {
    // La nómina se llama por el mes en que TERMINA: la del 21 de julio al 20 de agosto es
    // «la de agosto» y así la llama todo el mundo en la casa.
    return `Nómina de ${nombreMes(hasta)}${mismoAnyo ? "" : " de " + anyoDe(hasta)}`;
  }
  if (modo === "semana") {
    return `Semana del ${Number(String(desde).slice(8, 10))} de ${nombreMes(desde)}${mismoAnyo ? "" : " de " + anyoDe(desde)}`;
  }
  return `${largo(desde, hasta)} días`;
}

const rango = (desde, hasta, modo, hoy) => ({ desde, hasta, modo, titulo: tituloDe(desde, hasta, modo, hoy) });

/**
 * Qué rango se está mirando y a cuáles se puede saltar.
 *
 * El modo se INFIERE de las fechas comparándolas con el periodo y con la semana que las
 * contienen. Sin modo guardado en ningún sitio: así el deep-link de un aviso —que solo trae
 * un día— y el botón de la bolsa —que trae un periodo— caen los dos donde tienen que caer,
 * sin un tercer parámetro que sincronizar.
 *
 * `siguiente` es `null` cuando el rango de ahora ya alcanza hoy: hacia delante solo hay
 * jornadas abiertas, y una flecha que lleva a una pantalla vacía es una promesa incumplida.
 */
export function navegarRevision({ desde, hasta, hoy, diaInicio = 1 } = {}) {
  const p = periodoDe(hasta, { diaInicio });
  const lun = lunesDeIso(hasta);
  const dom = sumaDiasLocal(lun, 6);

  const modo = (p && desde === p.desde && hasta === p.hasta) ? "periodo"
    : (desde === lun && hasta === dom) ? "semana"
    : "custom";

  // El ancla de los atajos: el día que se está mirando, o hoy si el rango ya lo alcanza. Así
  // «Semana» desde el periodo en curso lleva a la semana de hoy, y desde junio a la última
  // semana de junio — que es lo que espera quien lo pulsa.
  const ancla = hasta >= hoy ? hoy : hasta;
  const pAncla = periodoDe(ancla, { diaInicio });
  const lunAncla = lunesDeIso(ancla);

  let anterior, siguiente;
  if (modo === "periodo") {
    const a = periodoDe(restaUnDia(desde), { diaInicio });
    const s = periodoDe(sumaDia(hasta), { diaInicio });
    anterior = a ? rango(a.desde, a.hasta, "periodo", hoy) : null;
    siguiente = s ? rango(s.desde, s.hasta, "periodo", hoy) : null;
  } else if (modo === "semana") {
    anterior = rango(restaDias(desde, 7), restaDias(hasta, 7), "semana", hoy);
    siguiente = rango(sumaDiasLocal(desde, 7), sumaDiasLocal(hasta, 7), "semana", hoy);
  } else {
    const n = largo(desde, hasta);
    anterior = rango(restaDias(desde, n), restaDias(hasta, n), "custom", hoy);
    siguiente = rango(sumaDiasLocal(desde, n), sumaDiasLocal(hasta, n), "custom", hoy);
  }
  // Hacia delante no hay nada que revisar todavía.
  if (hasta >= hoy || (siguiente && siguiente.desde > hoy)) siguiente = null;

  return {
    modo,
    titulo: tituloDe(desde, hasta, modo, hoy),
    actual: { desde, hasta },
    anterior, siguiente,
    periodo: pAncla ? rango(pAncla.desde, pAncla.hasta, "periodo", hoy) : null,
    semana: rango(lunAncla, sumaDiasLocal(lunAncla, 6), "semana", hoy),
  };
}

/** El rango con el que abrir la revisión: el periodo de nómina que contiene ese día. */
export function rangoPorDefecto(dia, { diaInicio = 1 } = {}) {
  const p = periodoDe(dia, { diaInicio });
  return p ? { desde: p.desde, hasta: p.hasta } : { desde: dia, hasta: dia };
}
