// Genera el PDF semanal del cuadrante. Une el layout (puro) con el escritor de PDF.
//
// Recibe SIEMPRE una versión concreta —el borrador que se está editando o el snapshot
// congelado de una publicación— nunca "lo que hay ahora mismo". Un horario publicado tiene
// que producir el mismo documento dentro de dos años, aunque para entonces se haya
// renombrado un área o dado de baja a alguien.

import { crearDoc, nuevaPagina, texto, linea, rect, rectRedondo, serializar, anchoTexto, A4_APAISADO, A3_APAISADO } from "./pdf-doc.js";
import { calcularLayout, MARGEN, ALTO_BANDA } from "./layout-semana.js";

const DIAS_NOMBRE = ["LUNES", "MARTES", "MIÉRCOLES", "JUEVES", "VIERNES", "SÁBADO", "DOMINGO"];
const MESES = ["ene", "feb", "mar", "abr", "may", "jun", "jul", "ago", "sep", "oct", "nov", "dic"];

const fechaLegible = (iso) => {
  const p = String(iso || "").split("-");
  return p.length === 3 ? `${Number(p[2])} ${MESES[Number(p[1]) - 1]} ${p[0]}` : String(iso || "");
};

// Layout de una semana: A4, y A3 si en A4 se iría a tres hojas o más.
function layoutDe(datos, { pagina = A4_APAISADO, permitirA3 = true } = {}) {
  const conNombres = { ...datos, nombresDia: DIAS_NOMBRE };
  let layout = calcularLayout(conNombres, { pagina });
  // Si con A4 se van tres o más páginas, es que hay tanta gente que el documento deja de
  // leerse de un vistazo. Antes de romperlo en trozos, se prueba con A3: sigue siendo una
  // hoja que se cuelga en la pared, y es lo que hace un cuadrante grande.
  if (permitirA3 && layout.paginas.length > 2) {
    const enA3 = calcularLayout(conNombres, { pagina: A3_APAISADO });
    if (enA3.paginas.length < layout.paginas.length) {
      layout = enA3;
      layout.avisos.push("Había demasiada gente para A4: se ha usado A3 para que siga siendo legible.");
    }
  }
  return layout;
}

// datos: { local, lunes, dias, bloques, estado, version, publicadoEn }
export function construirPdfSemana(datos, opciones = {}) {
  const layout = layoutDe(datos, opciones);
  const doc = crearDoc({
    ancho: layout.pagina.ancho, alto: layout.pagina.alto, ahora: opciones.ahora,
    titulo: `Horario ${datos.local || ""} ${datos.lunes || ""}`,
    autor: "Familia del Amor",
  });
  dibujarSemana(doc, datos, layout, opciones.ahora);
  return { buffer: serializar(doc), layout, perdidos: doc.perdidos };
}

/**
 * Varias semanas en un solo PDF, una detrás de otra y cada una con sus hojas. Sirve para mandar
 * al grupo «la 3.ª, la 4.ª y la 1.ª del mes que viene» de una vez. Todas las hojas van al mismo
 * tamaño: si alguna semana necesita A3, el documento entero va en A3.
 */
export function construirPdfSemanas(lista, { ahora } = {}) {
  if (!lista.length) throw new Error("Elige al menos una semana");
  let layouts = lista.map((d) => layoutDe(d));
  if (layouts.some((l) => l.pagina === A3_APAISADO)) layouts = lista.map((d) => layoutDe(d, { pagina: A3_APAISADO, permitirA3: false }));
  const pagina = layouts[0].pagina;
  const doc = crearDoc({
    ancho: pagina.ancho, alto: pagina.alto, ahora,
    titulo: `Horarios ${lista[0].local || ""} ${lista[0].lunes || ""} – ${lista[lista.length - 1].lunes || ""}`,
    autor: "Familia del Amor",
  });
  lista.forEach((d, i) => dibujarSemana(doc, d, layouts[i], ahora));
  return { buffer: serializar(doc), layouts, perdidos: doc.perdidos };
}

function dibujarSemana(doc, datos, layout, ahora) {
  const publicado = datos.estado === "publicado";
  const VERDE = [0.184, 0.29, 0.235], CREMA = [0.96, 0.94, 0.89];
  const W = layout.pagina.ancho, H = layout.pagina.alto;
  layout.paginas.forEach((pl, i) => {
    const pg = nuevaPagina(doc);

    // ── Banda de marca: quién, qué semana y en qué estado ──────────────────────────────
    rect(doc, pg, 0, 0, W, ALTO_BANDA, { relleno: VERDE });
    texto(doc, pg, MARGEN.izq, 19, "FAMILIA DEL AMOR  ·  HORARIO SEMANAL", { tam: 7.5, fuente: "negrita", color: [0.7, 0.8, 0.74] });
    texto(doc, pg, MARGEN.izq, 41, nombreLocal(datos.local), { tam: 18, fuente: "negrita", color: [1, 1, 1] });
    const der = W - MARGEN.der;
    const rango = rangoLegible(datos.dias?.[0], datos.dias?.[6]);
    texto(doc, pg, der - anchoAprox(rango, 12.5, "negrita"), 24, rango, { tam: 12.5, fuente: "negrita", color: [1, 1, 1] });
    // Que se vea de lejos si esto es un borrador: colgar un borrador en la cocina y que la
    // gente lo dé por bueno es el error más caro de todo el módulo.
    const sello = publicado ? `PUBLICADO · v${datos.version ?? 1}` : "BORRADOR — NO PUBLICADO";
    const ws = anchoAprox(sello, 7.5, "negrita") + 14;
    rectRedondo(doc, pg, der - ws, 31, ws, 15, 7.5, { relleno: publicado ? [0.83, 0.92, 0.86] : [0.98, 0.84, 0.8] });
    texto(doc, pg, der - ws + 7, 41.3, sello, { tam: 7.5, fuente: "negrita", color: publicado ? VERDE : [0.7, 0.2, 0.15] });
    if (layout.paginas.length > 1) {
      const hoja = `Hoja ${i + 1} de ${layout.paginas.length}`;
      texto(doc, pg, der - ws - 10 - anchoAprox(hoja, 8), 41.3, hoja, { tam: 8, color: [0.8, 0.86, 0.82] });
    }

    // ── Rejilla ────────────────────────────────────────────────────────────────────────
    for (const f of pl.fondos) {
      if (f.redondo) rectRedondo(doc, pg, f.x, f.y, f.w, f.h, f.redondo, { relleno: f.relleno });
      else rect(doc, pg, f.x, f.y, f.w, f.h, { relleno: f.relleno });
    }
    for (const r of pl.reglas) linea(doc, pg, r.x1, r.y1, r.x2, r.y2, { grosor: r.grosor || 0.5, color: r.color || [0.82, 0.80, 0.76] });
    // Las bandas de MAÑANA / TARDE van encima de las líneas de los días: son un titular.
    for (const b of pl.bandas) rectRedondo(doc, pg, b.x, b.y, b.w, b.h, b.redondo, { relleno: b.relleno });
    for (const p of pl.pastillas) rectRedondo(doc, pg, p.x, p.y, p.w, p.h, p.r, { relleno: p.relleno });
    for (const t of pl.textos) {
      const x = t.centrado ? t.x - anchoAprox(t.txt, t.tam, t.fuente) / 2 : t.x;
      texto(doc, pg, x, t.y, t.txt, { tam: t.tam, fuente: t.fuente, color: t.color });
    }

    // ── Pie: leyenda de colores, dónde verlo y cuándo se generó ────────────────────────
    const yPie = H - 10;
    let x = MARGEN.izq;
    for (const a of layout.leyenda) {
      const n = a.nombre.toUpperCase(), w = anchoAprox(n, 6.5, "negrita") + 12;
      if (x + w > W * 0.55) break;
      rectRedondo(doc, pg, x, yPie - 7.5, w, 10.5, 5, { relleno: a.fondo });
      texto(doc, pg, x + 6, yPie, n, { tam: 6.5, fuente: "negrita", color: a.tinta });
      x += w + 5;
    }
    const pie = `Tu horario también está en familiadelamor.org  ·  Generado ${fechaHora(ahora)}`;
    texto(doc, pg, der - anchoAprox(pie, 7), yPie, pie, { tam: 7, color: [0.55, 0.55, 0.52] });
  });

}

const anchoAprox = (txt, tam, fuente) => anchoTexto(txt, tam, fuente);
const MESES_LARGOS = ["enero", "febrero", "marzo", "abril", "mayo", "junio", "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre"];
// «Del 14 al 20 de diciembre de 2026» (o «Del 28 de diciembre al 3 de enero de 2027»).
function rangoLegible(a, b) {
  const pa = String(a || "").split("-"), pb = String(b || "").split("-");
  if (pa.length !== 3 || pb.length !== 3) return `${fechaLegible(a)} – ${fechaLegible(b)}`;
  const da = Number(pa[2]), db = Number(pb[2]), ma = MESES_LARGOS[Number(pa[1]) - 1], mb = MESES_LARGOS[Number(pb[1]) - 1];
  if (pa[0] !== pb[0]) return `Del ${da} de ${ma} de ${pa[0]} al ${db} de ${mb} de ${pb[0]}`;
  if (pa[1] !== pb[1]) return `Del ${da} de ${ma} al ${db} de ${mb} de ${pb[0]}`;
  return `Del ${da} al ${db} de ${mb} de ${pb[0]}`;
}
// «La Tapeta - Lloret» se lee mejor como «La Tapeta · Lloret».
const nombreLocal = (l) => String(l || "").replace(/\s+-\s+/g, "  ·  ");
const fechaHora = (iso) => {
  const s = String(iso || "");
  return /^\d{4}-\d{2}-\d{2}/.test(s) ? `${fechaLegible(s.slice(0, 10))} ${s.slice(11, 16)}` : s.slice(0, 16);
};

// Nombre de fichero útil y saneado.
export function nombreFichero({ local, lunes, domingo, version, estado }) {
  const limpio = String(local || "horario").toLowerCase()
    .normalize("NFD").replace(/[̀-ͯ]/g, "")
    .replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
  return `horario-${limpio}-${lunes}_${domingo}-v${version ?? 1}${estado === "publicado" ? "" : "-borrador"}.pdf`;
}
