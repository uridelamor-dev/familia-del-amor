// Layout del cuadrante semanal. PURO: recibe los datos y devuelve posiciones. No escribe
// ni un byte de PDF, y por eso se puede probar de verdad — los tests interesantes van
// contra este objeto, no contra el fichero.
//
// EL PROBLEMA A RESOLVER: el martes hay 3 personas y el sábado 9. Un layout con filas de
// alto fijo deja el martes medio vacío y corta el sábado. Aquí cada fila mide lo que
// necesita el día más cargado, y si el total no cabe se va reduciendo por pasos hasta un
// SUELO DURO de 8 pt. Por debajo de ahí no se baja: es preferible una segunda página a un
// PDF que no se lee. El cuadrante se mira colgado en la pared de la cocina.
//
// CÓMO SE LEE (diciembre de 2026, rediseño):
//   · Cada turno es una PASTILLA del color de su área: quien busca su nombre lo encuentra por
//     la forma, y de lejos se ve qué día carga más la cocina o la sala.
//   · Las áreas sin nadie en toda la semana NO se dibujan. Siete filas vacías («Terraza»,
//     «Puesto 4») eran la mitad de la hoja y obligaban a buscar entre huecos.
//   · Sábado y domingo llevan el fondo un poco más cálido: es donde se mira primero.
//   · La fila de quien libra (bloque de descanso) va en gris y sin pastilla: informa, pero no
//     compite con los turnos.

import { anchoTexto, recortar, A4_APAISADO } from "./pdf-doc.js";
import { tonoDeArea } from "../colores.js";

export const SUELO_PT = 8;

export const MARGEN = { arriba: 0, abajo: 26, izq: 24, der: 24 };
export const ALTO_BANDA = 54;       // banda de marca con el local y la semana (la pinta el servicio)
const ALTO_CABECERA = ALTO_BANDA + 10;
const ALTO_DIAS = 33;               // fila con LUNES 14 · n personas
const ALTO_TRAMO = 18;              // banda con MAÑANA 10-16 / TARDE
const ALTO_AREA_MIN = 20;
const ANCHO_ETIQUETA = 84;          // columna de SALA / COCINA

const ESCALAS = [
  { nombre: 11, franja: 8,   interlineado: 1.5,  padding: 5 },
  { nombre: 10, franja: 7.5, interlineado: 1.4,  padding: 4 },
  { nombre: 9.5, franja: 7,  interlineado: 1.3,  padding: 3.5 },
  { nombre: 9,  franja: 7,   interlineado: 1.2,  padding: 3 },
  { nombre: SUELO_PT, franja: 6.5, interlineado: 1.18, padding: 2.5 },
];

// ── Color ─────────────────────────────────────────────────────────────────────
const hsl = (h, s, l) => {
  const k = (n) => (n + h / 30) % 12, a = s * Math.min(l, 1 - l);
  const f = (n) => l - a * Math.max(-1, Math.min(k(n) - 3, Math.min(9 - k(n), 1)));
  return [f(0), f(8), f(4)].map((v) => Math.round(v * 1000) / 1000);
};
/** Los colores de un área para el papel: fondo de la pastilla, filete y texto. */
export function coloresArea(area) {
  const tono = tonoDeArea(area);
  if (tono == null) return { fondo: [0.94, 0.93, 0.9], filete: [0.6, 0.6, 0.58], tinta: [0.3, 0.3, 0.3] };
  return { fondo: hsl(tono, 0.6, 0.91), filete: hsl(tono, 0.5, 0.5), tinta: hsl(tono, 0.45, 0.3) };
}
const DESCANSO = { tinta: [0.42, 0.42, 0.42] };
const FONDO_FINDE = [0.985, 0.965, 0.93];
const FONDO_TRAMO = [0.93, 0.95, 0.93];
const FONDO_TRAMO_DESCANSO = [0.94, 0.94, 0.94];
const REGLA = [0.86, 0.84, 0.8];

const esDescanso = (bloque) => !!bloque.calculado || String(bloque.tramo?.tipo || "") === "descanso";
const hhmm = (m) => {
  const n = ((Math.round(Number(m)) % 1440) + 1440) % 1440;
  return `${Math.floor(n / 60)}:${String(n % 60).padStart(2, "0")}`;
};
function horarioTramo(t) {
  if (!t || t.inicio_min == null || t.fin_min == null || esDescanso({ tramo: t })) return "";
  const fin = Number(t.fin_min) % 1440 === 0 && Number(t.fin_min) > 0 ? "24:00" : hhmm(t.fin_min);
  return `${hhmm(t.inicio_min)} – ${fin}`;
}

// Cuántas personas hay como máximo en una fila (área) mirando los 7 días.
function maxPorFila(area) {
  return Math.max(0, ...area.dias.map((d) => d.length));
}
// La fila de quien libra va a 80 %: informa, pero no debe ocupar lo que ocupan los turnos.
const FACTOR_DESCANSO = 0.8;
const tamDe = (esc, descanso) => (descanso ? esc.nombre * FACTOR_DESCANSO : esc.nombre);
const altoArea = (area, esc, descanso = false) => Math.max(descanso ? 14 : ALTO_AREA_MIN,
  Math.max(1, maxPorFila(area)) * tamDe(esc, descanso) * esc.interlineado + esc.padding * 2);

// Alto que necesita un bloque entero (tramo) con una escala dada.
function altoBloque(bloque, esc) {
  return bloque.areas.reduce((h, a) => h + altoArea(a, esc, esDescanso(bloque)), ALTO_TRAMO);
}

// Reparte los bloques en páginas SIN CORTAR NUNCA POR DENTRO DE UN ÁREA: si un bloque no
// cabe entero, se va a la página siguiente. Partir "SALA del sábado" a la mitad haría el
// documento inservible justo el día que más gente hay.
function repartirPaginas(bloques, esc, altoUtil) {
  const paginas = [[]];
  let usado = 0;
  for (const b of bloques) {
    const h = altoBloque(b, esc);
    if (usado > 0 && usado + h > altoUtil) { paginas.push([]); usado = 0; }
    paginas[paginas.length - 1].push(b);
    usado += h;
  }
  return paginas;
}

/** Personas distintas que trabajan cada día (sin contar la fila de quien libra). */
function personasPorDia(bloques, nDias) {
  return Array.from({ length: nDias }, (_, i) => {
    const s = new Set();
    for (const b of bloques) {
      if (esDescanso(b)) continue;
      for (const a of b.areas) for (const p of a.dias[i] || []) s.add(p.worker_id != null ? "w" + p.worker_id : "n" + p.nombre);
    }
    return s.size;
  });
}

export function calcularLayout(datos, { pagina = A4_APAISADO, forzarEscala = null } = {}) {
  // Solo las áreas con alguien en la semana, y solo los bloques que conservan alguna.
  // En la fila de quien libra el puesto no aporta nada: se junta todo en una sola fila, con
  // los que libran primero y las vacaciones detrás.
  const juntarDescanso = (b) => {
    if (!esDescanso(b)) return b;
    const n = Math.max(0, ...b.areas.map((a) => a.dias.length));
    const dias = Array.from({ length: n }, (_, i) => {
      const todos = b.areas.flatMap((a) => a.dias[i] || []);
      return [...todos.filter((p) => !p.franja), ...todos.filter((p) => p.franja)];
    });
    return { ...b, areas: [{ area: { id: null, nombre: "" }, dias }] };
  };
  const bloques = (datos.bloques || [])
    .map(juntarDescanso)
    .map((b) => ({ ...b, areas: b.areas.filter((a) => a.dias.some((d) => d.length)) }))
    .filter((b) => b.areas.length);
  const anchoUtil = pagina.ancho - MARGEN.izq - MARGEN.der;
  const anchoDia = (anchoUtil - ANCHO_ETIQUETA) / 7;
  const altoUtil = pagina.alto - MARGEN.arriba - MARGEN.abajo - ALTO_CABECERA - ALTO_DIAS;
  const nDias = (datos.dias || []).length || 7;
  const cuantos = personasPorDia(bloques, nDias);

  // Se prueba de mayor a menor y se para en cuanto todo cabe en UNA página.
  let esc = ESCALAS[ESCALAS.length - 1];
  let paginas = null;
  for (const cand of (forzarEscala ? [forzarEscala] : ESCALAS)) {
    const rep = repartirPaginas(bloques, cand, altoUtil);
    esc = cand; paginas = rep;
    if (rep.length === 1) break;                              // si ninguna cabe, queda la más pequeña
  }
  if (!paginas) paginas = repartirPaginas(bloques, esc, altoUtil);

  const avisos = [];
  if (paginas.length > 1) {
    avisos.push(`La semana no cabe en una hoja: se reparte en ${paginas.length} páginas, cortando por bloques enteros.`);
  }

  const xDia = (i) => MARGEN.izq + ANCHO_ETIQUETA + i * anchoDia;
  const salida = paginas.map((bloquesPag, idxPag) => {
    const fondos = [], bandas = [], celdas = [], reglas = [], textos = [], pastillas = [];
    let y = MARGEN.arriba + ALTO_CABECERA;
    const yInicio = y;

    // Cabecera de días, repetida en cada página para que la segunda se entienda sola.
    (datos.dias || []).forEach((dia, i) => {
      const x = xDia(i), cx = x + anchoDia / 2;
      textos.push({ x: cx, y: y + 9, txt: (datos.nombresDia || [])[i] || "", tam: 7.5, fuente: "negrita", centrado: true, color: [0.45, 0.45, 0.43] });
      textos.push({ x: cx, y: y + 23, txt: String(Number(String(dia).slice(-2))), tam: 14, fuente: "negrita", centrado: true, color: [0.12, 0.14, 0.12] });
      const n = cuantos[i] || 0;
      textos.push({ x: cx, y: y + 30.5, txt: n ? `${n} ${n === 1 ? "persona" : "personas"}` : "—", tam: 6.5, centrado: true, color: [0.55, 0.55, 0.52] });
    });
    y += ALTO_DIAS;

    let yFin = y;
    // Primero se calcula todo el alto de la página, para poder poner el fondo del fin de
    // semana DETRÁS de la rejilla de una vez.
    for (const bloque of bloquesPag) yFin += altoBloque(bloque, esc);
    [5, 6].forEach((i) => { if (i < nDias) fondos.push({ x: xDia(i), y: yInicio, w: anchoDia, h: yFin - yInicio, relleno: FONDO_FINDE }); });

    for (const bloque of bloquesPag) {
      const descanso = esDescanso(bloque);
      bandas.push({ x: MARGEN.izq, y: y + 1, w: anchoUtil, h: ALTO_TRAMO - 2, relleno: descanso ? FONDO_TRAMO_DESCANSO : FONDO_TRAMO, redondo: 4 });
      const nombreTramo = (bloque.tramo && bloque.tramo.nombre) || "";
      const wNombre = anchoTexto(nombreTramo.toUpperCase(), 8.5, "negrita");
      textos.push({ x: MARGEN.izq + 8, y: y + 12.5, txt: nombreTramo.toUpperCase(), tam: 8.5, fuente: "negrita", color: descanso ? [0.4, 0.4, 0.4] : [0.16, 0.29, 0.23] });
      const horas = descanso ? "quien no trabaja ese día" : horarioTramo(bloque.tramo);
      if (horas) textos.push({ x: MARGEN.izq + 8 + wNombre + 8, y: y + 12.5, txt: horas, tam: 7.5, color: [0.45, 0.45, 0.43] });
      y += ALTO_TRAMO;

      bloque.areas.forEach((area, ai) => {
        const alto = altoArea(area, esc, descanso);
        const tam = tamDe(esc, descanso);
        const col = coloresArea(area.area);
        const nombreArea = (area.area && area.area.nombre) || "";
        if (!descanso && nombreArea && nombreArea !== "—") {
          fondos.push({ x: MARGEN.izq + 2, y: y + 4, w: 3, h: alto - 8, relleno: col.filete, redondo: 1.5 });
        }
        textos.push({
          x: MARGEN.izq + 11, y: y + esc.padding + tam * 0.95,
          txt: recortar(nombreArea === "—" ? "" : nombreArea.toUpperCase(), ANCHO_ETIQUETA - 14, 7.5, "negrita"),
          tam: 7.5, fuente: "negrita", color: descanso ? DESCANSO.tinta : col.tinta,
        });

        area.dias.forEach((gente, i) => {
          const x = xDia(i);
          celdas.push({ x, y, w: anchoDia, h: alto, dia: (datos.dias || [])[i], area: area.area, tramo: bloque.tramo, personas: gente.length });
          gente.forEach((p, j) => {
            const linea = tam * esc.interlineado;
            const top = y + esc.padding + j * linea;
            const ty = top + (linea - tam) / 2 + tam * 0.78;
            const x0 = x + 4, x1 = x + anchoDia - 4;
            if (!descanso) {
              pastillas.push({ x: x0, y: top + 0.6, w: x1 - x0, h: linea - 1.2, r: Math.min(4, (linea - 1.2) / 2), relleno: col.fondo });
            }
            // La franja va delante y en gris: la mirada busca el nombre, la hora se lee después.
            let tx = x0 + (descanso ? 1 : 5);
            if (p.franja) {
              const wf = anchoTexto(p.franja, esc.franja, "normal");
              const cabe = wf + 4 + anchoTexto(p.nombre, tam, descanso ? "normal" : "negrita") <= x1 - tx - 3;
              if (cabe) {
                textos.push({ x: tx, y: ty, txt: p.franja, tam: esc.franja, color: descanso ? [0.5, 0.5, 0.5] : col.tinta });
                tx += wf + 4;
              } else {
                // No cabe al lado: se escribe pequeña al final, alineada a la derecha.
                textos.push({ x: x1 - 3 - anchoTexto(p.franja, esc.franja - 1, "normal"), y: ty, txt: p.franja, tam: esc.franja - 1, color: descanso ? [0.5, 0.5, 0.5] : col.tinta, derecha: true });
              }
            }
            textos.push({
              x: tx, y: ty, tam, fuente: descanso ? "normal" : "negrita", tipo: "nombre",
              color: descanso ? DESCANSO.tinta : [0.1, 0.1, 0.1],
              txt: recortar(p.nombre, Math.max(10, x1 - 3 - tx), tam, descanso ? "normal" : "negrita"),
            });
          });
        });
        // Separación entre áreas: una línea fina, no una rejilla entera.
        if (ai < bloque.areas.length - 1) reglas.push({ tipo: "linea", x1: MARGEN.izq + ANCHO_ETIQUETA, y1: y + alto, x2: pagina.ancho - MARGEN.der, y2: y + alto, color: REGLA, grosor: 0.4 });
        y += alto;
      });
    }
    // Separadores verticales de los días, suaves, de arriba abajo.
    for (let i = 0; i <= nDias; i++) {
      reglas.push({ tipo: "linea", x1: xDia(i), y1: yInicio + 4, x2: xDia(i), y2: yFin, color: [0.9, 0.88, 0.85], grosor: 0.5 });
    }
    reglas.push({ tipo: "linea", x1: MARGEN.izq, y1: yInicio + ALTO_DIAS - 0.5, x2: pagina.ancho - MARGEN.der, y2: yInicio + ALTO_DIAS - 0.5, color: [0.75, 0.73, 0.68], grosor: 0.8 });

    return {
      indice: idxPag, fondos, bandas, celdas, reglas, textos, pastillas,
      limites: { x: MARGEN.izq, y: MARGEN.arriba, w: anchoUtil, h: y - MARGEN.arriba },
    };
  });

  // Leyenda de colores: las áreas que salen esta semana, en el orden del cuadrante.
  const leyenda = [];
  for (const b of bloques) if (!esDescanso(b)) for (const a of b.areas) {
    const n = (a.area && a.area.nombre) || "";
    if (n && n !== "—" && !leyenda.some((l) => l.nombre === n)) leyenda.push({ nombre: n, ...coloresArea(a.area) });
  }

  return { escala: esc, paginas: salida, avisos, anchoDia, pagina, leyenda };
}
