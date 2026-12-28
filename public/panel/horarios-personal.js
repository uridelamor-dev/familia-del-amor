/* Horarios · el personal según lo que se vende (28 dic 2026, auditoría, trabajo 3).
   Se ve mientras se hace el cuadrante: qué parte de la venta se va en personal, día a día y hora a
   hora. Todo sobre la venta SIN IVA. Aquí solo se calcula y se dibuja: los datos los trae
   horarios-cuadrante.js de /api/horarios/facturacion, y con ellos no se guarda nada. */
const HP_IVA = 1.1;
const hpNum = (n) => String(Math.round(n * 10) / 10).replace(".", ",");
const hpEur = (n) => Math.round(n).toLocaleString("es-ES", { useGrouping: "always" }) + "\u00a0€";
/** «4 h», «1,5 h»: a medias horas, que un cuadrante no se corrige al minuto. */
const hpHorasTxt = (min) => hpNum(Math.max(0.5, Math.round(min / 30) / 2)) + " h";

/** Un día: tanto por ciento de personal y horas de más. null si falta gente puesta o saber la venta. */
function hpDia({ min, coste, objetivo, prev, vendido }) {
  const venta = vendido ?? prev?.mediana;
  if (!(min > 0) || !(coste > 0) || !(venta > 0)) return null;
  const gasto = (min / 60) * coste, neta = venta / HP_IVA, pct = (gasto / neta) * 100;
  const sobran = Math.round(((gasto - (neta * objetivo) / 100) / coste) * 60);
  // Con lo ya vendido no hay duda. Con la previsión, si un día flojo se pasa, va justo.
  const flojo = vendido == null && prev?.lo > 0 && Math.round((gasto / (prev.lo / HP_IVA)) * 100) > objetivo;
  // Lo que tendría que marcar la caja (con IVA) para que esa gente quede en el objetivo.
  const falta = Math.round((gasto / (objetivo / 100)) * HP_IVA);
  return { pct: Math.round(pct), falta, sobran: Math.max(0, sobran), gasto, venta, real: vendido != null,
    estado: Math.round(pct) > objetivo ? "no" : flojo ? "justo" : "ok" };
}
/** La semana: solo los días que se pueden medir, y se dice cuántos son. */
function hpSemana(dias, objetivo, coste) {
  const d = dias.filter(Boolean);
  if (!d.length) return null;
  const gasto = d.reduce((s, x) => s + x.gasto, 0), neta = d.reduce((s, x) => s + x.venta, 0) / HP_IVA;
  const pct = Math.round((gasto / neta) * 100);
  return { pct, dias: d.length, gasto, sobran: Math.max(0, Math.round(((gasto - (neta * objetivo) / 100) / coste) * 60)), estado: pct > objetivo ? "no" : "ok" };
}
/** Hora a hora: cuánta gente hay y cuánto se suele vender. `horas`: [{ hora, parte }] del servidor. */
function hpHoras({ turnos, venta, horas, coste, objetivo }) {
  if (!horas?.length || !(venta > 0) || !turnos.length) return [];
  const parte = new Map(horas.map((h) => [h.hora, h.parte])), con = horas.filter((h) => h.parte > 0.002).map((h) => h.hora);
  const de = Math.min(...con, ...turnos.map((t) => Math.floor(t[0] / 60))), a = Math.max(...con, ...turnos.map((t) => Math.ceil(t[1] / 60) - 1));
  const out = [];
  for (let h = de; h <= a; h++) {
    const min = turnos.reduce((s, [f, e]) => s + Math.max(0, Math.min(e, (h + 1) * 60) - Math.max(f, h * 60)), 0);
    const v = venta * (parte.get(h) || 0), personas = min / 60;
    // De más: dos o más personas y el personal pasa de vez y media el objetivo. Una sola persona siempre hace falta.
    out.push({ hora: h, personas, venta: v, floja: personas >= 2 && personas * coste > (v / HP_IVA) * (objetivo / 100) * 1.5 });
  }
  return out;
}
/** Los ratos seguidos con gente de más; primero el que más se pasa. Como mucho, dos. */
function hpRatos(horas, coste, objetivo) {
  const ratos = [];
  for (const h of horas) {
    if (!h.floja) continue;
    const u = ratos.at(-1), exceso = h.personas * coste - (h.venta / HP_IVA) * (objetivo / 100);
    if (u && u.a === h.hora) { u.a = h.hora + 1; u.exceso += exceso; u.personas = Math.max(u.personas, h.personas); u.venta += h.venta; }
    else ratos.push({ de: h.hora, a: h.hora + 1, exceso, personas: h.personas, venta: h.venta });
  }
  return ratos.sort((x, y) => y.exceso - x.exceso).slice(0, 2).sort((x, y) => x.de - y.de).map((r) => ({ ...r, venta: r.venta / (r.a - r.de) }));
}

/* En pantalla, UNA respuesta por día: «bien» o «sobran X h» (Uriel, 28 dic 2026: «demasiada información»). El tanto por
   ciento y lo que hace falta facturar, solo al tocar el día. Menos de una hora no es para tocar un cuadrante. */
const hpMal = (d) => !!d && d.estado === "no" && d.sobran >= 60;
const hpEstado = (d) => (!d ? "" : hpMal(d) ? `sobran ${hpHorasTxt(d.sobran)}` : "bien");
const hpH = (h) => String(h % 24);
/** Un día por dentro: una frase, las horas dibujadas y, en pequeño, los números. */
function hpDetalleHtml({ dia, horas, coste, objetivo, verGasto }) {
  const r = hpRatos(horas, coste, objetivo).sort((a, b) => b.exceso - a.exceso)[0], max = Math.max(1, ...horas.map((h) => h.venta));
  const frase = !horas.length ? "Aún no tengo las ventas por horas de ese día."
    : !hpMal(dia) ? "La gente que has puesto cuadra con lo que se vende."
    : r ? `Donde más sobra es <b>de ${hpH(r.de)} a ${hpH(r.a)} h</b>: hay ${hpNum(r.personas)} personas y se venden unos ${hpEur(r.venta)} a la hora.`
    : "Sobra un poco a lo largo de todo el día.";
  const rojo = (h) => hpMal(dia) && r && h.hora >= r.de && h.hora < r.a;
  const barras = horas.map((h) => `<div class="hc-ph ${rojo(h) ? "no" : ""}" title="${hpH(h.hora)} h: ${hpNum(h.personas)} personas · ${hpEur(h.venta)}">
      <i style="height:${Math.max(2, Math.round((h.venta / max) * 44))}px"></i><span>${hpH(h.hora)}</span></div>`).join("");
  return `<section class="hc-pd ${hpMal(dia) ? "no" : ""}"><h3>${hpMal(dia) ? `Sobran ${hpHorasTxt(dia.sobran)}` : "Va bien"}</h3>
    <p>${frase}</p>${horas.length ? `<div class="hc-pd-horas" aria-label="Lo que se suele vender a cada hora">${barras}</div>` : ""}
    <small>Personal: ${dia.pct} % de la venta (objetivo ${objetivo} %) · Harían falta ${hpEur(dia.falta)}${verGasto ? ` · Cuesta ${hpEur(dia.gasto)}` : ""}</small></section>`;
}
