/* Analítica → «Qué se vende». Unidades y euros de lo que el panel guarda cada noche del TPV.
   Una cifra arriba, una lista de diez debajo y el resto a un toque. Usa los ayudantes de app.js. */
const QSV = { periodo: "mes", desde: "", hasta: "", modo: "anterior", ver: "mas", medida: "c", q: "", max: 10, data: null, turno: 0 };
const QSV_VER = [["mas", "Más vendido"], ["suben", "Suben"], ["bajan", "Bajan"], ["poco", "Casi nada"], ["horas", "Por horas"], ["familias", "Familias"]];
const QSV_POCO_SEMANA = 2;      // menos de dos a la semana es «casi nada»
const qsvE = (c) => eur(c / 100);
const qsvU = (n) => new Intl.NumberFormat("es-ES", { maximumFractionDigits: 1, useGrouping: "always" }).format(n) + " u";
const qsvPrecio = (c, u) => (u > 0 ? new Intl.NumberFormat("es-ES", { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(c / 100 / u) + " €" : "");
const qsvLlano = (s) => String(s || "").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");
const qsvFecha = (d) => new Intl.DateTimeFormat("es-ES", { day: "numeric", month: "short", year: d.slice(0, 4) === todayStr().slice(0, 4) ? undefined : "numeric" }).format(new Date(d + "T12:00:00"));
const qsvEntre = (a, b) => (a === b ? qsvFecha(a) : `${qsvFecha(a)} – ${qsvFecha(b)}`);
const qsvLocal = (l) => nombreCortoLocal(l).replace(/ - .*$/, "");

function qsvRango(hoy = todayStr()) {
  const ayer = addDaysStr(hoy, -1);
  if (QSV.periodo === "otro") return { desde: QSV.desde, hasta: QSV.hasta };
  if (QSV.periodo === "7") return { desde: addDaysStr(ayer, -6), hasta: ayer };
  const m1 = hoy.slice(0, 8) + "01";
  if (QSV.periodo === "pasado") { const fin = addDaysStr(m1, -1); return { desde: fin.slice(0, 8) + "01", hasta: fin }; }
  return { desde: m1, hasta: ayer < m1 ? hoy : ayer };      // el día 1 aún no hay nada cerrado
}
/** Sube, baja o igual. Sin nada con que comparar no se inventa un «+100 %». */
function qsvCambio(ahora, antes) {
  if (!antes) return ahora ? `<span class="qsv-n">Nuevo</span>` : "";
  const p = Math.round(((ahora - antes) / Math.abs(antes)) * 100);
  return p ? `<span class="${p > 0 ? "qsv-s" : "qsv-b"}">${p > 0 ? "▲" : "▼"} ${num(Math.abs(p))} %</span>` : `<span class="qsv-n">Igual</span>`;
}
const qsvSemanas = (d) => d.dias / 7;

function qsvLista(d, ver = QSV.ver) {
  const u = QSV.medida === "u", q = qsvLlano(QSV.q).trim();
  let l = d.productos.filter((p) => !q || qsvLlano(p.nombre + " " + p.familia).includes(q));
  const dif = (p) => (u ? p.udsC - p.udsA : p.cC - p.cA);
  // Lo que sale dentro de un menú cobra 0 €: cuenta en unidades, no es que «no se venda».
  if (ver === "mas") return l.filter((p) => (u ? p.uds > 0 : p.c > 0)).sort((a, b) => (u ? b.uds - a.uds : b.c - a.c));
  if (ver === "suben") return l.filter((p) => dif(p) > 0).sort((a, b) => dif(b) - dif(a));
  if (ver === "bajan") return l.filter((p) => dif(p) < 0).sort((a, b) => dif(a) - dif(b));
  return l.filter((p) => p.uds > 0 && p.uds / qsvSemanas(d) < QSV_POCO_SEMANA).sort((a, b) => a.uds - b.uds || a.c - b.c);
}
function qsvFila(p, ver) {
  const u = QSV.medida === "u", mueve = ver === "suben" || ver === "bajan";
  const dif = u ? p.udsC - p.udsA : p.cC - p.cA, signo = dif > 0 ? "+" : "−";
  const dcha = mueve ? `<b class="${dif > 0 ? "qsv-s" : "qsv-b"}">${signo}${u ? qsvU(Math.abs(dif)) : qsvE(Math.abs(dif))}</b><small>${qsvU(p.udsA)} → ${qsvU(p.udsC)}</small>`
    : `<b>${u ? qsvU(p.uds) : qsvE(p.c)}</b><small>${p.udsA || p.cA ? qsvCambio(u ? p.udsC : p.cC, u ? p.udsA : p.cA) : ""}</small>`;
  const precio = qsvPrecio(p.c, p.uds);
  const izq = mueve ? p.familia : [u ? qsvE(p.c) : qsvU(p.uds), precio && `a ${precio}`].filter(Boolean).join(" · ");
  return `<button class="qsv-f" data-qsv="abrir" data-v="${esc(p.clave)}"><span><strong>${esc(p.nombre)}</strong><small>${esc(izq || "")}</small></span><span class="qsv-d">${dcha}</span></button>`;
}
function qsvBarras(items) {
  const max = Math.max(1, ...items.map((x) => x.v));
  return `<div class="qsv-barras">${items.map((x) => `<div class="qsv-barra"><span>${esc(x.n)}</span><i><u style="width:${Math.max(1, Math.round((Math.max(0, x.v) / max) * 100))}%"></u></i><b>${esc(x.t)}</b>${x.extra ? `<em>${x.extra}</em>` : ""}</div>`).join("")}</div>`;
}
const qsvHoras = (l) => l.filter((h) => h.hora >= 0).sort((a, b) => (a.hora + 18) % 24 - (b.hora + 18) % 24);   // el día empieza a las 6

function qsvCuerpo() {
  const d = QSV.data, caja = (t) => `<div class="card qsv-vacio">${t}</div>`;
  if (!d) return caja("Leyendo las ventas…");
  if (d.error) return caja(`${esc(d.error)} <button class="btn sm" data-qsv="otra">Volver a intentar</button>`);
  if (d.vacio) return caja("El día de hoy se guarda al cerrar. Elige otras fechas.");
  if (QSV.ver === "horas") {
    const l = qsvHoras(d.horas);
    return l.length ? `<div class="card">${qsvBarras(l.map((h) => ({ n: `${h.hora} h`, v: h.c, t: qsvE(h.c), extra: d.comparables.length ? qsvCambio(h.cC, h.cA) : "" })))}</div>` : caja("Sin ventas guardadas en estas fechas.");
  }
  if (QSV.ver === "familias") {
    const l = d.familias.filter((f) => f.c > 0);
    return l.length ? `<div class="card">${qsvBarras(l.slice(0, QSV.max).map((f) => ({ n: f.nombre, v: f.c, t: qsvE(f.c), extra: f.cA || d.comparables.length ? qsvCambio(f.cC, f.cA) : "" })))}</div>${qsvMas(l.length)}` : caja("Sin ventas guardadas en estas fechas.");
  }
  if ((QSV.ver === "suben" || QSV.ver === "bajan") && !d.comparables.length) return caja("Todavía no hay con qué comparar: faltan días guardados de una de las dos fechas.");
  if (QSV.ver === "poco" && d.dias < 14) return caja("Para saber qué casi no se vende, elige al menos dos semanas.");
  const l = qsvLista(d);
  if (!l.length) return caja(QSV.q ? `Nada con «${esc(QSV.q)}».` : QSV.ver === "mas" ? "Sin ventas guardadas en estas fechas." : "Nada que enseñar aquí. Buena señal.");
  const nota = QSV.ver === "poco" ? `<p class="qsv-nota">${l.length === 1 ? "1 producto" : num(l.length) + " productos"} con menos de ${QSV_POCO_SEMANA} a la semana.</p>` : "";
  return `${nota}<div class="card p0 qsv-lista">${l.slice(0, QSV.max).map((p) => qsvFila(p, QSV.ver)).join("")}</div>${qsvMas(l.length)}`;
}
const qsvMas = (n) => (n > QSV.max ? `<button class="btn qsv-mas" data-qsv="mas">Ver más (${num(n - QSV.max)})</button>` : "");

function qsvResumen() {
  const d = QSV.data;
  if (!d || d.error || d.vacio) return "";
  const faltan = d.locales.filter((l) => l.leidos < l.dias), fuera = d.locales.filter((l) => l.total > 0 && !l.comparable && l.leidos >= l.dias);
  const nombres = (l) => l.map((x) => qsvLocal(x.local)).join(", ");
  const comp = d.comparables.length ? `<div class="qsv-cmp">${qsvCambio(d.totalC, d.totalA)} <span>${qsvE(d.totalA)} · ${esc(qsvEntre(d.antes.desde, d.antes.hasta))}</span></div>` : `<div class="qsv-cmp"><span>Aún no se puede comparar</span></div>`;
  const avisos = [];
  for (const l of faltan) avisos.push(`<b>${esc(qsvLocal(l.local))}</b>: ${l.conectado ? `${num(l.leidos)} de ${num(l.dias)} días guardados` : "falta la clave de su TPV"}`);
  if (d.comparables.length && fuera.length) avisos.push(`La comparación va sin ${esc(nombres(fuera))}: no tiene los dos periodos`);
  if (Math.abs(d.sinDetalle) >= 100) avisos.push(`${qsvE(d.sinDetalle)} de descuentos y ajustes sin producto`);
  return `<div class="card hero qsv-res"><div><small>${esc(qsvEntre(d.desde, d.hasta))} · con IVA</small><strong>${qsvE(d.total)}</strong></div>${comp}</div>
    ${avisos.length ? `<details class="qsv-av"><summary>${faltan.length ? `Faltan ventas de ${esc(nombres(faltan))}` : "Qué incluye"}</summary>${avisos.map((a) => `<p>${a}.</p>`).join("")}</details>` : ""}`;
}
function qsvPintar(solo) {
  const c = document.getElementById("qsvCuerpo");
  if (!c) return;
  c.innerHTML = qsvCuerpo();
  if (solo === "lista") return;
  document.getElementById("qsvRes").innerHTML = qsvResumen();
  document.querySelectorAll("[data-qsv-g]").forEach((b) => { const on = QSV[b.dataset.qsvG] === b.dataset.v; b.classList.toggle("on", on); b.setAttribute("aria-pressed", on); });
  document.getElementById("qsvBusca").hidden = QSV.ver === "horas" || QSV.ver === "familias";
  document.getElementById("qsvMedida").hidden = QSV.ver === "horas" || QSV.ver === "familias" || QSV.ver === "poco";
  const o = document.querySelector('[data-qsv="fechas"]'); if (o) o.textContent = QSV.periodo === "otro" ? qsvEntre(QSV.desde, QSV.hasta) : "Otras fechas";
}
/** El hueco de la pantalla. Lo llama renderAnalitica() con la cabecera ya puesta. */
function qsvRender() {
  const seg = (g, l) => l.map(([v, t]) => `<button data-qsv="elegir" data-qsv-g="${g}" data-v="${v}" class="${QSV[g] === v ? "on" : ""}" aria-pressed="${QSV[g] === v}">${t}</button>`).join("");
  return `<div class="qsv"><div class="qsv-filtros"><div class="seg">${seg("periodo", [["7", "7 días"], ["mes", "Este mes"], ["pasado", "Mes pasado"]])}<button data-qsv="fechas" data-qsv-g="periodo" data-v="otro" class="${QSV.periodo === "otro" ? "on" : ""}">Otras fechas</button></div>
    <div class="seg" aria-label="Comparar con">${seg("modo", [["anterior", "Periodo anterior"], ["ano", "Hace un año"]])}</div></div>
    <div id="qsvRes">${qsvResumen()}</div>
    <div class="qsv-tabs" role="group" aria-label="Qué ver">${seg("ver", QSV_VER)}</div>
    <div class="qsv-linea"><input class="inp" id="qsvBusca" type="search" value="${esc(QSV.q)}" placeholder="Buscar: croquetas, vermut…" aria-label="Buscar un producto"><div class="seg" id="qsvMedida">${seg("medida", [["c", "Euros"], ["u", "Unidades"]])}</div></div>
    <div id="qsvCuerpo">${qsvCuerpo()}</div></div>`;
}
async function qsvCargar() {
  const t = ++QSV.turno, r = qsvRango(), qs = contAmbitoQS();
  qs.set("from", r.desde); qs.set("to", r.hasta); qs.set("modo", QSV.modo);
  QSV.data = null; QSV.max = 10; qsvPintar();
  let d;
  try { const j = await apiRaw("/api/ventas/productos?" + qs); d = j?.data || { error: "No se han podido leer las ventas." }; }
  catch (e) { if (e.message === "noauth") return; d = { error: "No se han podido leer las ventas." }; }
  if (t !== QSV.turno) return;       // ya se ha pedido otra cosa
  QSV.data = d; qsvPintar();
}
async function qsvAbrir(clave) {
  const p = QSV.data?.productos?.find((x) => x.clave === clave);
  if (!p) return;
  const ov = modal(p.nombre, `<div id="qsvDet" class="qsv-det"><p class="mut">Leyendo…</p></div>`), en = ov.querySelector("#qsvDet"), qs = contAmbitoQS();
  qs.set("from", QSV.data.desde); qs.set("to", QSV.data.hasta); qs.set("clave", clave);
  let d = null;
  try { d = (await apiRaw("/api/ventas/productos/detalle?" + qs))?.data; } catch { /* se dice abajo */ }
  if (!d) { en.innerHTML = `<p>No se ha podido leer este producto.</p>`; return; }
  const horas = qsvHoras(d.horas), max = Math.max(1, ...d.semanas.map((s) => s.uds));
  en.innerHTML = `<div class="qsv-tres"><div><small>Unidades</small><b>${qsvU(p.uds)}</b></div><div><small>Euros</small><b>${qsvE(p.c)}</b></div><div><small>Precio medio</small><b>${qsvPrecio(p.c, p.uds) || "–"}</b></div></div>
    <h4>Últimas 12 semanas</h4><div class="qsv-sem">${d.semanas.map((s) => `<i title="Semana del ${esc(qsvFecha(s.desde))}: ${esc(qsvU(s.uds))}" style="height:${Math.max(2, Math.round((Math.max(0, s.uds) / max) * 100))}%"></i>`).join("")}</div><p class="qsv-pie"><span>${esc(qsvFecha(d.semanas[0].desde))}</span><span>Máximo: ${qsvU(max)}</span><span>${esc(qsvFecha(QSV.data.hasta))}</span></p>
    ${horas.length ? `<h4>A qué horas sale</h4>${qsvBarras(horas.map((h) => ({ n: `${h.hora} h`, v: h.uds, t: qsvU(h.uds) })))}` : ""}
    ${d.locales.length > 1 ? `<h4>En cada local</h4><div class="qsv-loc">${d.locales.map((l) => `<div><span>${esc(qsvLocal(l.local))}</span><span>${qsvU(l.uds)}</span><b>${qsvPrecio(l.c, l.uds) || "–"}</b></div>`).join("")}</div>` : ""}`;
}
function qsvFechas() {
  const r = qsvRango(), ayer = addDaysStr(todayStr(), -1);
  const ov = modal("Otras fechas", `<div class="form-grid"><div class="field"><label for="qsvD">Desde</label><input class="inp" type="date" id="qsvD" value="${esc(r.desde)}" max="${ayer}"></div><div class="field"><label for="qsvH">Hasta</label><input class="inp" type="date" id="qsvH" value="${esc(r.hasta)}" max="${ayer}"></div></div><div style="margin-top:14px;display:flex;justify-content:flex-end"><button class="btn primary" id="qsvOk">Ver</button></div>`);
  ov.querySelector("#qsvOk").addEventListener("click", () => {
    const a = ov.querySelector("#qsvD").value, b = ov.querySelector("#qsvH").value;
    if (!a || !b || a > b) { toast("La primera fecha tiene que ir antes que la segunda."); return; }
    Object.assign(QSV, { periodo: "otro", desde: a, hasta: b }); ov.remove(); qsvCargar();
  });
}
document.addEventListener("click", (e) => {
  const b = e.target.closest?.("[data-qsv]");
  if (!b) return;
  const a = b.dataset.qsv;
  if (a === "elegir") {
    const g = b.dataset.qsvG;
    if (QSV[g] === b.dataset.v) return;
    QSV[g] = b.dataset.v;
    if (g === "periodo" || g === "modo") qsvCargar(); else { QSV.max = 10; qsvPintar(); }
  } else if (a === "fechas") qsvFechas();
  else if (a === "mas") { QSV.max += 20; qsvPintar("lista"); }
  else if (a === "abrir") qsvAbrir(b.dataset.v);
  else if (a === "otra") qsvCargar();
});
document.addEventListener("input", (e) => { if (e.target?.id === "qsvBusca") { QSV.q = e.target.value; QSV.max = 10; qsvPintar("lista"); } });
