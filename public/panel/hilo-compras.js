/* Compras → «De un vistazo» (1 ene 2027, Uriel). El mismo dibujo que Nóminas: una frase, el hilo (INVENTARIO → PEDIDO → ALBARÁN →
 * FACTURA → PAGADA), qué hacer y cada local. Al tocar salen los proveedores y dónde se ha parado cada uno. Solo lee; lo decide el
 * servidor (src/modules/facturas/hilo-compras.js). Los estilos son los de nominas.css. */
const HCO = { d: null, mes: null, vista: "inicio", tarea: "", local: "", paso: -1, todos: false, q: "", ver: 40 };
const HCO_PASOS = ["Inventario", "Pedido", "Albarán", "Factura", "Pagada"];
const hcoMes = () => HCO.d.meses.find((m) => m.periodo === HCO.mes) || HCO.d.meses[0];
const hcoDineros = (c) => eur((c || 0) / 100);

async function loadHiloCompras() {
  const view = document.getElementById("view"), vigente = () => CURRENT === "facturas" && FACTAB === "vistazo";
  HCO.vista = "inicio"; view.innerHTML = facHeader() + skeleton();
  try {
    const l = viendoVarios() ? "locales=" + encodeURIComponent(localesDelAmbito().join(",")) : localActualFE() ? "local=" + encodeURIComponent(localActualFE()) : "";
    const r = await apiRaw("/api/facturas/hilo" + (l ? "?" + l : "")); if (!vigente()) return;
    HCO.d = r.data; if (!r.data.meses.some((m) => m.periodo === HCO.mes)) HCO.mes = r.data.ultimo;
  } catch (e) { if (vigente() && e.message !== "noauth") view.innerHTML = facHeader() + errorCard(e.message); return; }
  hcoPintar();
}
function hcoPintar() {
  const view = document.getElementById("view");
  view.innerHTML = `${facHeader()}<div class="nomc" id="hco">${HCO.vista === "lista" ? hcoLista() : hcoInicio()}</div>`;
  const root = document.getElementById("hco"); root.onclick = hcoPulsar;
  const q = root.querySelector("#hcoQ"); if (q) q.oninput = () => { HCO.q = q.value; HCO.ver = 40; root.querySelector(".nomc-gente").innerHTML = hcoFilas(); };
}

function hcoInicio() {
  const d = HCO.d, m = hcoMes(), P = d.meses.map((x) => x.periodo), i = P.indexOf(m.periodo), [s, t, n] = hcoTitular(m);
  const flecha = (p, a, f) => `<button type="button" class="btn sm" data-hco-mes="${p || ""}" ${p ? "" : "disabled"} aria-label="${a}">${f}</button>`;
  return `<section class="card nomc-hoy"><div class="nomc-cab">${flecha(P[i + 1], "Mes anterior", "‹")}<span>${esc(fechaMesLargo(m.periodo))}</span>${flecha(P[i - 1], "Mes siguiente", "›")}</div>
      <h2 class="${s}">${esc(t)}</h2>${n ? `<p class="mut">${esc(n)}</p>` : ""}${hcoHilo(m.pasos, m)}</section>
    ${hcoTareas()}
    ${m.locales.length > 1 ? `<section class="card nomc-locales"><h2>Por local</h2>${m.locales.map(hcoLocal).join("")}</section>` : ""}`;
}
/** Cómo va el mes, en una frase: lo primero que falta en el hilo. */
function hcoTitular(m) {
  const p = m.pasos, mes = nomSoloMes(m.periodo);
  if (!p.albaran && !p.factura) return ["", `Aún no hay compras de ${mes}`, ""];
  if (p.pedidosTarde) return ["bad", p.pedidosTarde === 1 ? "Hay un pedido que no ha llegado" : `Hay ${num(p.pedidosTarde)} pedidos que no han llegado`, ""];
  if (m.proveedoresPedir) return ["bad", m.proveedoresPedir === 1 ? "Falta la factura de un proveedor" : `Faltan las facturas de ${num(m.proveedoresPedir)} proveedores`, "Han entregado y su factura no ha llegado."];
  if (p.falta) return ["bad", p.falta === 1 ? "Hay una factura vencida sin pago a la vista" : `Hay ${num(p.falta)} facturas vencidas sin pago a la vista`, ""];
  if (p.revisar) return ["warn", "Hay facturas por revisar", "Han llegado, pero aún no cuentan en Compras."];
  if (p.unir) return ["warn", p.unir === 1 ? "Falta unir un albarán con su factura" : `Falta unir ${num(p.unir)} albaranes con su factura`, ""];
  if (p.extracto) return ["warn", "Falta el extracto del banco", p.extracto === 1 ? "Sin él no se sabe si se ha pagado 1 factura." : `Sin él no se sabe si se han pagado ${num(p.extracto)} facturas.`];
  if (p.espera) return ["", "Va bien. Se esperan las facturas del mes", `Hay ${nomCuantos(p.espera, "albarán", "albaranes")} sin factura todavía: suelen llegar antes del día 10.`];
  if (p.toca || p.sinFecha) return ["ok", "Todo recibido. Quedan pagos por vencer", ""];
  return ["ok", "Todo recibido y pagado", ""];
}
function hcoHilo(p, m, local = "") {
  const P = [[p.inventario, p.inventario ? "ok" : ""], [p.pedido, !p.pedido ? "" : p.pedidosTarde ? "no" : "ok"], [p.albaran, p.albaran ? "ok" : ""],
    [p.factura, p.pedir || p.unir || p.revisar ? "no" : p.factura ? "ok" : ""], [p.pagada, p.falta ? "no" : p.factura && p.pagada >= p.factura ? "ok" : ""]];
  // Inventario y pedidos empiezan ahora: si no hay, se dice una vez y en gris, no como un fallo.
  const vacio = !p.inventario && !p.pedido ? "Todavía no hay inventario ni pedidos hechos en el panel." : !p.inventario ? "Todavía no hay ningún inventario de este mes." : "";
  return `<ol class="nomc-hilo">${P.map(([v, s], i) => `<li class="${s}"><${i ? `button type="button" data-hco-paso="${i}"` : 'button type="button" data-hco-inv="1"'}><b>${v ? num(v) : "—"}</b><span>${HCO_PASOS[i]}</span></button></li>`).join("")}</ol>${vacio && !local ? `<p class="nomc-banco">${vacio}</p>` : ""}`;
}
const HCO_TAREA = {
  revision: (t) => [`Revisar ${nomCuantos(t.n, "documento recibido", "documentos recibidos")}`, "Hasta que se revisan no cuentan: puede que ahí estén facturas de las que faltan"],
  pedido: (t) => [`Reclamar ${nomCuantos(t.docs, "pedido", "pedidos")}`, "Tenían que haber llegado y no hay albarán.", "Pedidos sin llegar"],
  pedir: (t) => [`Pedir la factura a ${nomCuantos(t.n, "proveedor", "proveedores")}`, `${nomCuantos(t.docs, "albarán", "albaranes")}${t.importe ? ` por ${hcoDineros(t.importe)}` : ""}`, "Facturas que no han llegado"],
  falta: (t) => [`Mirar ${nomCuantos(t.docs, "factura vencida", "facturas vencidas")}`, `No se ve el pago. Suman ${hcoDineros(t.importe)}`, "Facturas vencidas sin pago a la vista"],
  unir: (t) => [`Unir ${nomCuantos(t.docs, "albarán", "albaranes")} con su factura`, `De ${nomCuantos(t.n, "proveedor", "proveedores")}: la factura ya está`, "Albaranes por unir"],
  extracto: (t) => ["Subir los extractos del banco", t.docs === 1 ? "Para saber si se ha pagado 1 factura" : `Para saber si se han pagado ${num(t.docs)} facturas`, "A la espera del extracto"],
  fecha: (t) => [`Poner fecha de pago a ${nomCuantos(t.docs, "factura", "facturas")}`, `De ${nomCuantos(t.n, "proveedor", "proveedores")}`, "Facturas sin fecha de pago"],
};
const HCO_CAMPO = { pedido: "pedidosTarde", pedir: "pedir", falta: "falta", unir: "unir", extracto: "extracto", fecha: "sin_fecha" };
function hcoTareas() {
  const T = HCO.d.tareas, meses = (t) => nomLista(t.meses.map((p) => nomSoloMes(p)));
  return `<section class="card nomc-hacer"><h2>${T.length ? "Qué hacer" : "No hay nada que hacer"}</h2>${T.map((t) => { const [a, b] = HCO_TAREA[t.tipo](t); return `<button type="button" class="nomc-fila" data-hco-tarea="${t.tipo}"><div><b>${esc(a)}</b><small>${esc([b, meses(t)].filter(Boolean).join(" · "))}</small></div><i aria-hidden="true">›</i></button>`; }).join("")}</section>`;
}
function hcoLocal({ local, pasos: p }) {
  const [s, t] = p.pedidosTarde ? ["bad", "Pedido sin llegar"] : p.pedir ? ["bad", "Faltan facturas"] : p.falta ? ["bad", "Hay vencidas"] : p.revisar ? ["warn", "Por revisar"] : p.unir ? ["warn", `${num(p.unir)} por unir`] : p.extracto ? ["warn", "Falta extracto"] : p.espera ? ["", "Esperando facturas"] : p.toca || p.sinFecha ? ["ok", "Recibido"] : ["ok", "Pagado"];
  return `<button type="button" class="nomc-fila" data-hco-local="${esc(local)}"><div><b>${esc(nombreCortoLocal(local))}</b><small>${[p.albaran && nomCuantos(p.albaran, "albarán", "albaranes"), p.factura && nomCuantos(p.factura, "factura", "facturas")].filter(Boolean).join(" · ")}</small></div><span class="nomc-e ${s}">${t}</span><i aria-hidden="true">›</i></button>`;
}

// ── Proveedor a proveedor ───────────────────────────────────────────────────
/** pedido, albarán, factura y pago de un proveedor: ok, no, o "" (no hay o aún no toca). */
function hcoPuntos(g) {
  return [!g.pedidos ? "" : g.pedidosTarde ? "no" : "ok", g.albaranes ? "ok" : g.sinAlbaran ? "no" : "", g.pedir || g.unir || g.revisar ? "no" : g.facturas ? "ok" : "", g.falta || g.sin_fecha ? "no" : g.facturas && g.pagadas >= g.facturas ? "ok" : ""];
}
const hcoSinPaso = [null, (g) => g.pedidos, (g) => g.albaranes || g.sinAlbaran, (g) => g.pedir || g.unir || g.revisar || g.espera, (g) => g.facturas && g.pagadas < g.facturas];
function hcoElegidas() {
  const plano = (t) => String(t || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase(), q = plano(HCO.q).trim();
  let l = HCO.tarea ? HCO.d.filas.filter((g) => g[HCO_CAMPO[HCO.tarea]] > 0) : HCO.d.filas.filter((g) => g.periodo === HCO.mes && (!HCO.local || g.local === HCO.local));
  if (HCO.paso > 0) l = l.filter(hcoSinPaso[HCO.paso]);
  return q ? l.filter((g) => plano(g.proveedor).includes(q)) : HCO.tarea || HCO.paso > 0 || HCO.todos ? l : l.filter((g) => ["mal", "aviso"].includes(g.estado));
}
function hcoLista() {
  const m = hcoMes(), c = HCO.local && m.locales.find((x) => x.local === HCO.local), FALTA = ["", "Pedidos", "Albaranes", "Sin factura", "Por pagar"];
  const t = HCO.tarea ? HCO_TAREA[HCO.tarea](HCO.d.tareas.find((x) => x.tipo === HCO.tarea))[2] : c ? nombreCortoLocal(HCO.local) : "Proveedores";
  const chip = (on, a, x) => `<button type="button" class="btn sm ${on ? "primary" : ""}" ${a} aria-pressed="${!!on}">${x}</button>`;
  const todas = HCO.d.filas.filter((g) => g.periodo === HCO.mes && (!HCO.local || g.local === HCO.local));
  return `<button type="button" class="linkbtn nomc-volver" data-hco="inicio">‹ De un vistazo</button><div class="ph"><h1>${esc(t)}</h1></div>${HCO.tarea ? "" : `<p class="mut nomc-nota">${esc(fechaMesLargo(m.periodo))}</p>`}
    ${c ? `<section class="card nomc-hoy">${hcoHilo(c.pasos, m, HCO.local)}</section>` : ""}
    <div class="nomc-filtros">${HCO.tarea ? "" : `${chip(HCO.paso < 0 && !HCO.todos, 'data-hco-todos="0"', `Por mirar ${num(todas.filter((g) => ["mal", "aviso"].includes(g.estado)).length)}`)}${HCO.paso > 0 ? chip(true, `data-hco-paso="${HCO.paso}"`, FALTA[HCO.paso]) : ""}${chip(HCO.paso < 0 && HCO.todos, 'data-hco-todos="1"', `Todos ${num(todas.length)}`)}`}<input id="hcoQ" type="search" placeholder="Buscar proveedor" aria-label="Buscar proveedor" value="${esc(HCO.q)}"></div>
    <section class="card nomc-gente">${hcoFilas()}</section>`;
}
function hcoDice(g) {
  // En una tarea se dice lo de esa tarea, aunque el proveedor tenga además otra cosa.
  const n = HCO.tarea && g[HCO_CAMPO[HCO.tarea]], F = { pedido: () => nomCuantos(n, "pedido sin llegar", "pedidos sin llegar"), pedir: () => `${nomCuantos(n, "albarán", "albaranes")}${g.importes.pedir ? ` · ${hcoDineros(g.importes.pedir)}` : ""}`, falta: () => `${nomCuantos(n, "factura vencida", "facturas vencidas")} · ${hcoDineros(g.importes.falta)}`,
    unir: () => `${nomCuantos(n, "albarán", "albaranes")} por unir`, extracto: () => nomCuantos(n, "factura por ver en el banco", "facturas por ver en el banco"), fecha: () => nomCuantos(n, "factura sin fecha", "facturas sin fecha") };
  return n ? F[HCO.tarea]() : g.dice;
}
function hcoFilas() {
  const l = hcoElegidas(), uno = !!HCO.local || HCO.d.meses.every((m) => m.locales.length < 2);
  return (l.slice(0, HCO.ver).map((g) => `<button type="button" class="nomc-per" data-hco-prov="${HCO.d.filas.indexOf(g)}"><div><b>${esc(g.proveedor)}</b><small class="${HCO.tarea ? "" : g.estado}">${esc(hcoDice(g))}</small>${uno && !HCO.tarea ? "" : `<small>${[!uno && nombreCortoLocal(g.local), HCO.tarea && nomMes(g.periodo)].filter(Boolean).map(esc).join(" · ")}</small>`}</div><span class="nomc-pts" aria-hidden="true">${hcoPuntos(g).map((s) => `<i class="${s}"></i>`).join("")}</span></button>`).join("") || `<p class="mut">${HCO.q ? "Ningún proveedor con ese nombre." : "Nada por mirar. Está todo bien."}</p>`)
    + (l.length > HCO.ver ? `<button type="button" class="btn sm nomc-todos" data-hco-mas="1">Ver más (${num(l.length - HCO.ver)})</button>` : "");
}
/** El hilo de un proveedor en un local y un mes, paso a paso. */
function hcoProveedor(g) {
  const y = (l) => nomLista(l.filter(Boolean)), s = hcoPuntos(g), P = [
    ["Pedido", g.pedidos ? `${nomCuantos(g.pedidos, "pedido", "pedidos")}${g.pedidosTarde ? `, ${num(g.pedidosTarde)} sin llegar` : ""}` : "No se ha pedido desde el panel"],
    ["Albarán", g.albaranes ? nomCuantos(g.albaranes, "albarán", "albaranes") : g.sinAlbaran ? "No hay, y suele entregar con albarán" : "Sin albaranes"],
    ["Factura", y([g.facturas && nomCuantos(g.facturas, "recibida", "recibidas"), g.pedir && `falta la de ${nomCuantos(g.pedir, "albarán", "albaranes")}${g.importes.pedir ? ` (${hcoDineros(g.importes.pedir)})` : ""}`, g.revisar && "hay una por revisar", g.unir && `${nomCuantos(g.unir, "albarán", "albaranes")} por unir`, g.espera && `se espera la de ${nomCuantos(g.espera, "albarán", "albaranes")}`]) || "Ninguna"],
    ["Pagada", g.facturas ? y([g.pagadas && nomCuantos(g.pagadas, "pagada", "pagadas"), g.falta && `${nomCuantos(g.falta, "vencida", "vencidas")} (${hcoDineros(g.importes.falta)})`, g.extracto && `${num(g.extracto)} a falta del extracto`, g.toca && `${nomCuantos(g.toca, "por vencer", "por vencer")}`, g.sin_fecha && `${num(g.sin_fecha)} sin fecha`]) : "—"]];
  const ov = modal(g.proveedor, `<div class="nomc-una"><p class="mut">${esc(nombreCortoLocal(g.local))} · ${esc(nomMes(g.periodo))}</p><p class="${g.estado}">${esc(g.dice)}</p><ol>${P.map(([t, v], i) => `<li class="${s[i]}"><i aria-hidden="true">${s[i] === "ok" ? "✓" : s[i] === "no" ? "!" : ""}</i><span>${t}</span><b>${esc(cap(v))}</b></li>`).join("")}</ol>
    <div class="acts">${g.albaranes ? '<button type="button" class="btn" data-una="albaranes">Ver albaranes</button>' : ""}${g.facturas ? '<button type="button" class="btn" data-una="facturas">Ver facturas</button>' : ""}${g.unir ? '<button type="button" class="btn primary" data-una="conciliar">Unirlos</button>' : ""}</div></div>`);
  ov.querySelector(".nomc-una").onclick = (e) => { const a = e.target.closest("[data-una]")?.dataset.una; if (a) { ov.remove(); hcoIrA(a, g); } };
}
/** A la pantalla de siempre, con ese proveedor y ese mes ya puestos. */
function hcoIrA(tab, g) {
  const [a, m] = g.periodo.split("-").map(Number), from = g.periodo + "-01", to = `${g.periodo}-${new Date(a, m, 0).getDate()}`;
  if (tab === "conciliar") Object.assign(CONC, { antes: null });
  else FACF = { categoria: "", subcategoria: "", local: "", empresa: "", estado: "", tipo: "", vinculo: "", q: g.proveedor, from, to };
  facTab(tab);
}
function hcoPulsar(e) {
  const b = e.target.closest("button"); if (!b) return; const x = b.dataset;
  const lista = (o) => { Object.assign(HCO, { vista: "lista", tarea: "", local: "", paso: -1, todos: false, q: "", ver: 40 }, o); hcoPintar(); window.scrollTo(0, 0); };
  if (x.hcoMes) { HCO.mes = x.hcoMes; return hcoPintar(); }
  if (x.hcoProv) return hcoProveedor(HCO.d.filas[x.hcoProv]);
  if (x.hcoMas) { HCO.ver += 60; document.querySelector("#hco .nomc-gente").innerHTML = hcoFilas(); return; }
  if (x.hcoInv) return puedeVer("inventarios") ? go("inventarios") : null;
  if (x.hcoTarea === "revision") { location.hash = "#facturas/facturas?pendientes=1"; return; }
  if (x.hcoTarea) return x.hcoTarea === "extracto" && puedeVer("bancos") ? go("bancos") : lista({ tarea: x.hcoTarea });
  if (x.hcoLocal) return lista({ local: x.hcoLocal, todos: !hcoMes().locales.find((l) => l.local === x.hcoLocal).pasos.porMirar });
  if (x.hcoPaso) return lista({ paso: Number(x.hcoPaso), local: HCO.vista === "lista" ? HCO.local : "" });
  if (x.hcoTodos) { Object.assign(HCO, { todos: x.hcoTodos === "1", paso: -1, q: "" }); return hcoPintar(); }
  if (x.hco === "inicio") { HCO.vista = "inicio"; hcoPintar(); window.scrollTo(0, 0); }
}
