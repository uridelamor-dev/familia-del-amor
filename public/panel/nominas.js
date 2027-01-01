/* Nóminas de un vistazo (1 ene 2027, Uriel). Arriba, lo que hay que hacer; después, el mes con su hilo
 * (HORARIO → FICHADO → NÓMINA → ENVIADA → COBRADA) y el año entero. Aquí no salen importes: están en «Ver cuentas» (nominasDetalle).
 * Qué falta y en qué estado está cada mes lo decide el servidor (src/modules/rrhh/nominas-cuadro.js). */
const NOMC = { d: null, mes: null, vista: "inicio" };
const NOMC_CORTO = { "Del Amor Uriel SLU": "SLU", "Uriel Del Amor Ayllón": "Uriel", "Pilar Ayllón Torres": "Pilar", "Mateu Del Amor Salinas": "Mateu", "Viva la Pepa Costa Brava, S.L.": "La Pepa" };
const nomCorto = (e) => NOMC_CORTO[e] || e;
const nomMes = (p) => fechaMesLargo(p).toLowerCase();
const nomSoloMes = (p) => nomMes(p).split(" ")[0];
const nomCuantos = (n, uno, varios) => `${num(n)} ${n === 1 ? uno : varios}`;
const nomLista = (l) => l.length < 2 ? l.join("") : l.slice(0, -1).join(", ") + " y " + l.at(-1);
// Cada estado, con su color y la palabra que se lee en el año.
const NOMC_ESTADO = { falta: ["bad", "Falta"], leer: ["bad", "Sin leer"], pocas: ["bad", "Incompleta"], confirmar: ["warn", "Confirmar"], enviar: ["warn", "Por enviar"], sin_enviar: ["warn", "Sin enviar"], hecho: ["ok", "Enviada"], nada: ["", "—"] };

function loadNominas() {
  if (location.hash.startsWith("#nominas/mes?") && USER.nominas !== "visto_bueno") { const q = new URLSearchParams(location.hash.split("?")[1]); return nominasDetalle(q.get("mes"), q.get("empresa")); }
  NOMC.vista = "inicio"; return nomCargar();
}
async function nomCargar() {
  const root = document.getElementById("view"); if (!NOMC.d) root.innerHTML = `<div class="ph"><h1>Nóminas</h1></div>${skeleton()}`;
  try { const r = await apiRaw("/api/rrhh/nominas/cuadro"); if (CURRENT !== "nominas") return; NOMC.d = r.data; }
  catch (e) { if (CURRENT === "nominas" && e.message !== "noauth") root.innerHTML = `<div class="ph"><h1>Nóminas</h1></div>${errorCard(e.message)}`; return; }
  const meses = NOMC.d.meses.map((m) => m.periodo); if (!meses.includes(NOMC.mes)) NOMC.mes = meses.includes(NOMC.d.ultimo) ? NOMC.d.ultimo : meses[0];
  nomPintar();
}
function nomPintar() {
  const root = document.getElementById("view"), V = { inicio: nomInicio, enviar: nomEnviar, confirmar: nomConfirmar, leer: nomSinLeer, faltan: nomFaltan };
  root.innerHTML = `<div class="nomc">${(V[NOMC.vista] || nomInicio)()}</div>`;
  root.firstElementChild.onclick = nomPulsar;
  if (document.getElementById("nominasReparto")) nominasRepartoPintar();
  if (document.getElementById("nominasRecordatorio")) nominasRecordatorioPintar();
}
const nomIr = (v) => { NOMC.vista = v; nomPintar(); window.scrollTo(0, 0); };
const nomCab = (t, nota = "") => `<button type="button" class="linkbtn nomc-volver" data-nomc="inicio">‹ Nóminas</button><div class="ph"><h1>${t}</h1></div>${nota ? `<p class="mut nomc-nota">${nota}</p>` : ""}`;

// ── Inicio ──────────────────────────────────────────────────────────────────
function nomInicio() {
  const d = NOMC.d;
  return `<div class="ph"><h1>Nóminas</h1><div class="acts"><button type="button" class="btn primary" data-nomc="subir">Subir documentos</button></div></div>
    ${nomTareas(d)}${nomHilo(d.meses.find((m) => m.periodo === NOMC.mes))}${nomAnyo(d)}
    <div class="nomc-mas"><button type="button" class="linkbtn" data-nomc="enviar">Ver las ya enviadas</button>${USER.nominas === "direccion" ? '<details><summary>Aviso a Nerea</summary><div id="nominasRecordatorio"></div></details>' : ""}</div>`;
}
function nomTareas(d) {
  const dir = USER.nominas === "direccion", porMes = new Map(); for (const x of d.documentos) porMes.set(x.periodo, [...new Set([...(porMes.get(x.periodo) || []), nomCorto(x.empresa)])]);
  const u = d.meses.find((m) => m.periodo === d.ultimo), sin = (u?.empresas || []).flatMap((c) => c.hilo?.sinNomina || []);
  const T = {
    confirmar: (t) => [`${nomCuantos(t.n, "PDF nuevo", "PDF nuevos")} por confirmar`, nomLista([...new Set(d.pendientes.filter((p) => p.confirmar).flatMap((p) => p.partes.map((x) => `${nomSoloMes(x.periodo)} de ${nomCorto(x.empresa)}`)))].slice(0, 5)) + (dir ? "" : ". Lo confirma Dirección"), dir ? ["confirmar", "Mirar"] : null],
    enviar: (t) => [`${nomCuantos(t.n, "nómina lista", "nóminas listas")} para enviar`, "Nadie ve la suya hasta que la envíes.", USER.nominas === "administracion" ? null : ["enviar", "Mirar y enviar"]],
    faltan: (t) => [`${t.n === 1 ? "Falta" : "Faltan"} ${nomCuantos(t.n, "documento", "documentos")}`, [...porMes].sort((a, b) => b[0].localeCompare(a[0])).map(([p, e]) => `${cap(nomSoloMes(p))}: ${nomLista(e)}`).join(" · "), ["faltan", "Ver"]],
    leer: (t) => [`${nomCuantos(t.n, "PDF que no se ha sabido", "PDF que no se han sabido")} leer`, dir ? "Puede que no sean nóminas." : "Lo mira Dirección.", dir ? ["leer", "Ver"] : null],
    sin_nomina: (t) => [`${nomCuantos(t.n, "persona ha fichado", "personas han fichado")} en ${nomSoloMes(d.ultimo)} y no ${t.n === 1 ? "tiene" : "tienen"} nómina`, d.nombres ? nomLista(sin) : "", null],
  };
  const filas = d.tareas.map((t) => T[t.tipo](t));
  return `<section class="card nomc-hacer"><h2>${filas.length ? "Por hacer" : "Todo al día"}</h2>${filas.map(([t, n, b]) => `<div class="nomc-fila"><div><b>${esc(t)}</b>${n ? `<small>${esc(n)}</small>` : ""}</div>${b ? `<button type="button" class="btn sm" data-nomc="${b[0]}">${b[1]}</button>` : ""}</div>`).join("") || '<p class="mut">No hay nada pendiente.</p>'}</section>`;
}
/** Los pasos de una empresa en un mes. `s`: ok hecho, no se ha parado aquí, "" aún no toca o no hay datos. */
function nomPasos(c) {
  const h = c.hilo, sinNom = ["falta", "leer", "nada"].includes(c.estado), P = [];
  P.push(["Horario", h?.conHorario ? "ok" : "", h?.conHorario ? nomCuantos(h.conHorario, "persona", "personas") : "Sin datos"]);
  P.push(["Fichado", !h?.fichan ? "" : h.porValidar ? "no" : "ok", !h?.fichan ? "Sin datos" : h.porValidar ? `${nomCuantos(h.porValidar, "día", "días")} por validar` : nomCuantos(h.fichan, "persona", "personas")]);
  P.push(["Nómina", sinNom ? (c.estado === "nada" ? "" : "no") : ["pocas", "confirmar"].includes(c.estado) ? "no" : "ok",
    c.estado === "falta" ? "Falta subirla" : c.estado === "leer" ? "No se ha sabido leer" : c.estado === "nada" ? "—" : c.estado === "pocas" ? `Solo ${num(c.personas)} de unas ${num(c.normal)}` : c.estado === "confirmar" ? `${num(c.recibos)} por confirmar` : nomCuantos(c.recibos, "recibo", "recibos")]);
  P.push(["Enviada", sinNom || c.estado === "confirmar" ? "" : c.nuevas || !c.enviadas ? "no" : "ok", sinNom || (c.estado === "confirmar" && !c.enviadas) ? "—" : `${num(c.enviadas)} de ${num(c.recibos)}`]);
  if (USER.nominas !== "visto_bueno") P.push(["Cobrada", !c.cobradas ? "" : c.cobradas.vistas >= c.cobradas.de ? "ok" : "", c.cobradas ? `${num(c.cobradas.vistas)} de ${num(c.cobradas.de)} en el banco` : "—"]);
  return P;
}
function nomHilo(m) {
  if (!m) return "";
  const P = NOMC.d.meses.map((x) => x.periodo), i = P.indexOf(m.periodo), cuentas = USER.nominas !== "visto_bueno";
  const nombres = (t, l) => l?.length ? `<p class="nomc-ojo"><b>${t}:</b> ${NOMC.d.nombres ? esc(nomLista(l)) : num(l.length)}</p>` : "";
  const quien = (t, l) => l?.length ? `<details class="nomc-quien"><summary>${t}: ${num(l.length)}</summary>${NOMC.d.nombres ? `<p>${esc(nomLista(l))}</p>` : ""}</details>` : "";
  return `<section class="nomc-mes"><div class="nomc-cab"><button type="button" class="btn sm" data-nomc-mes="${P[i + 1] || ""}" ${P[i + 1] ? "" : "disabled"} aria-label="Mes anterior">‹</button><h2>${esc(fechaMesLargo(m.periodo))}</h2><button type="button" class="btn sm" data-nomc-mes="${P[i - 1] || ""}" ${P[i - 1] ? "" : "disabled"} aria-label="Mes siguiente">›</button></div>
    ${m.empresas.map((c) => `<article class="card nomc-emp"><header><div><h3>${esc(c.empresa)}</h3>${c.locales.length ? `<small>${esc(c.locales.join(", "))}</small>` : ""}</div>${c.cerrado ? '<span class="pill ok">Mes cerrado</span>' : ""}${cuentas && c.recibos ? `<button type="button" class="linkbtn" data-nomc-cuentas="${esc(c.empresa)}">Ver cuentas</button>` : ""}</header>
      <ol class="nomc-hilo">${nomPasos(c).map(([t, s, v]) => `<li class="${s}"><i aria-hidden="true">${s === "ok" ? "✓" : s === "no" ? "!" : ""}</i><span>${t}</span><b>${esc(v)}</b></li>`).join("")}</ol>
      ${nombres("Han fichado y no tienen nómina", c.hilo?.sinNomina)}${quien("Tienen nómina y no han fichado", c.hilo?.sinFichar)}${quien("Fichan y su ficha no tiene DNI", c.hilo?.sinDni)}</article>`).join("")}</section>`;
}
function nomAnyo(d) {
  const todas = [...new Set(d.meses.flatMap((m) => m.empresas.map((c) => c.empresa)))];
  return `<section class="card nomc-anyo"><h2>Mes a mes</h2><table><thead><tr><th></th>${todas.map((e) => `<th scope="col" title="${esc(e)}">${esc(nomCorto(e))}</th>`).join("")}</tr></thead><tbody>
    ${d.meses.filter((m, i) => d.meses.slice(i).some((x) => x.empresas.some((c) => c.estado !== "nada"))).map((m) => `<tr class="${m.periodo === NOMC.mes ? "sel" : ""}"><th scope="row"><button type="button" class="linkbtn" data-nomc-mes="${m.periodo}" data-subir="1"><span class="largo">${esc(cap(nomSoloMes(m.periodo)))}</span><span class="corto">${esc(cap(nomSoloMes(m.periodo).slice(0, 3)))}</span></button></th>${todas.map((e) => { const c = m.empresas.find((x) => x.empresa === e), [k, t] = NOMC_ESTADO[c?.estado || "nada"]; return `<td><span class="nomc-e ${k}">${t}</span></td>`; }).join("")}</tr>`).join("")}</tbody></table></section>`;
}

// ── Las demás vistas ────────────────────────────────────────────────────────
const nomEnviar = () => `${nomCab("Enviar las nóminas")}<div id="nominasReparto"><p class="mut">Cargando…</p></div>`;
const nomParte = (x) => `${esc(x.empresa)} · ${esc(nomMes(x.periodo))}: ${[x.recibos && nomCuantos(x.recibos, "nómina", "nóminas"), x.resumen && "resumen de costes"].filter(Boolean).join(" y ")}`;
const nomLlegada = (p) => `Llegó el ${fechaCorta(String(p.creadoEn).slice(0, 10))}${p.canal === "email" ? " por correo" : p.canal === "whatsapp" ? " por WhatsApp" : ""}`;
const nomPdf = (p, cuerpo, botones) => `<div class="nomc-pdf"><div>${cuerpo}<small>${esc(nomLlegada(p))}</small></div><div class="acts"><button type="button" class="btn sm" data-nomc-ver="${p.id}">Ver PDF</button>${botones}</div></div>`;
function nomConfirmar() {
  const l = NOMC.d.pendientes.filter((p) => p.confirmar), POR = { nombre: "El nombre del archivo dice otro mes.", antiguo: "Es de hace más de tres meses.", cerrado: "Ese mes está cerrado: reábrelo antes en sus cuentas." };
  return `${nomCab("PDF por confirmar", "Mira que sean de la empresa y del mes que dice. Hasta que los confirmes no se pueden enviar.")}<section class="card">${l.map((p) => nomPdf(p, `<b>${p.partes.map(nomParte).join("<br>")}</b>${POR[p.tipo] ? `<span class="nomc-pq">${POR[p.tipo]}</span>` : ""}`,
    `<button type="button" class="btn sm" data-nomc-apartar="${p.id}">No sirve</button>${p.tipo === "cerrado" ? "" : `<button type="button" class="btn sm primary" data-nomc-si="${p.id}">Es correcto</button>`}`)).join("") || '<p class="mut">No queda ninguno.</p>'}</section>
    ${l.filter((p) => p.tipo !== "cerrado").length > 1 ? '<button type="button" class="btn nomc-todos" data-nomc="todos">Todos son correctos</button>' : ""}`;
}
function nomSinLeer() {
  const l = NOMC.d.pendientes.filter((p) => !p.confirmar), ap = NOMC.d.apartados || [];
  const por = (p) => { const m = [...new Set(p.detalle.map((x) => x.motivo))], n = [...new Set(p.detalle.map((x) => x.pagina).filter(Boolean))]; return p.partes.length ? `${m[0] || "Algo no cuadra"}${n.length ? ` (${n.length === 1 ? "página" : "páginas"} ${nomLista(n.slice(0, 6).map(String))}${n.length > 6 ? "…" : ""})` : ""}.` : "No parece una nómina ni un resumen de la gestoría."; };
  return `${nomCab("PDF que no se han sabido leer", "Si no es una nómina (un finiquito, una carta…), apártalo y dejará de salir. No se borra.")}<section class="card">${l.map((p) => nomPdf(p, `<b>${p.partes.length ? p.partes.map(nomParte).join("<br>") : "Documento sin identificar"}</b><span class="nomc-pq">${esc(por(p))}</span>`,
    `<button type="button" class="btn sm" data-nomc-apartar="${p.id}">No es una nómina</button>`)).join("") || '<p class="mut">No queda ninguno.</p>'}</section>
    ${ap.length ? `<details class="nomc-ap"><summary>Apartados <span class="mut">${num(ap.length)}</span></summary>${ap.map((p) => nomPdf(p, "<b>Apartado</b>", `<button type="button" class="btn sm" data-nomc-devolver="${p.id}">Devolver</button>`)).join("")}</details>` : ""}`;
}
function nomFaltan() {
  const por = new Map(); for (const x of NOMC.d.documentos) por.set(x.periodo, [...(por.get(x.periodo) || []), x]);
  const meses = [...por].sort((a, b) => b[0].localeCompare(a[0]));
  return `${nomCab("Documentos que faltan", "Los manda la gestoría. Nerea los tiene también en su enlace de pendientes.")}${meses.map(([p, l]) => `<section class="card nomc-grupo"><h2>${esc(fechaMesLargo(p))}</h2>${l.map((x) => `<div class="nomc-fila"><div><b>${esc(x.empresa)}</b><small>${esc(x.texto)}${x.nota ? `. ${esc(x.nota)}` : ""}</small></div></div>`).join("")}</section>`).join("") || '<section class="card"><p class="mut">No falta ninguno.</p></section>'}
    <button type="button" class="btn primary nomc-todos" data-nomc="subir">Subir documentos</button>`;
}

// ── Botones ─────────────────────────────────────────────────────────────────
async function nomPulsar(e) {
  const b = e.target.closest("button"); if (!b) return; const x = b.dataset;
  if (x.nomcMes) { NOMC.mes = x.nomcMes; nomPintar(); if (x.subir) document.querySelector(".nomc-mes").scrollIntoView({ block: "start", behavior: "smooth" }); return; }
  if (x.nomcCuentas) { nominasDetalle(NOMC.mes, x.nomcCuentas); return window.scrollTo(0, 0); }
  if (x.nomcVer) return nomVerPdf(x.nomcVer);
  const hacer = async (url, cuerpo, dicho) => { b.disabled = true; try { const r = await apiSend("POST", url, cuerpo); toast(typeof dicho === "function" ? dicho(r) : dicho); await nomCargar(); } catch (er) { b.disabled = false; toast(er.message); } };
  if (x.nomcSi) return hacer("/api/rrhh/nominas/periodo", { id: x.nomcSi }, "Confirmado");
  if (x.nomcApartar) { if (await confirmModal("Dejará de salir aquí. No se borra: lo tendrás en «Apartados».", { ok: "Apartar" })) return hacer("/api/rrhh/nominas/apartar", { id: x.nomcApartar }, "Apartado"); return; }
  if (x.nomcDevolver) return hacer("/api/rrhh/nominas/apartar", { id: x.nomcDevolver, devolver: true }, "Devuelto");
  if (x.nomc === "todos") {
    const ids = NOMC.d.pendientes.filter((p) => p.confirmar && p.tipo !== "cerrado").map((p) => p.id);
    if (!await confirmModal(`¿Has mirado que los ${num(ids.length)} PDF son de la empresa y del mes que dicen?`, { ok: "Sí, son correctos" })) return;
    return hacer("/api/rrhh/nominas/periodo/todos", { ids }, (r) => `${nomCuantos(r.aceptados, "confirmado", "confirmados")}${r.fallos?.length ? ` · ${nomCuantos(r.fallos.length, "no se ha podido", "no se han podido")}` : ""}`);
  }
  if (x.nomc === "subir") return nomSubir(nomCargar);
  if (x.nomc === "inicio") { NOMC.vista = "inicio"; return nomCargar(); }   // lo enviado en la otra pantalla cambia las cuentas
  if (x.nomc) return nomIr(x.nomc);
}
// «‹ Nóminas» del detalle de una empresa, que vive en app.js.
document.addEventListener("click", (e) => { const b = e.target.closest(".nomc-volver"); if (b && !b.closest(".nomc") && CURRENT === "nominas") { if (location.hash.startsWith("#nominas/")) history.replaceState(null, "", "#nominas"); loadNominas(); } });
async function nomVerPdf(id) {
  const ov = modal("Documento", '<div class="nominas-pdf" aria-live="polite">Cargando…</div>'), hueco = ov.querySelector(".nominas-pdf");
  try {
    const r = await fetch("/api/rrhh/nominas/archivo/" + Number(id), { headers: { Authorization: "Bearer " + token() }, cache: "no-store" });
    if (!r.ok) throw Error("No se ha podido abrir el documento.");
    const blob = await r.blob(); if (hueco.isConnected) facVistaDocumento(hueco, URL.createObjectURL(blob), "application/pdf");
  } catch (e) { if (hueco.isConnected) hueco.textContent = e.message; }
}
/** Subir: se elige, se lee y se dice qué era cada uno. Es lo mismo que hace Nerea en su enlace. */
function nomSubir(alAcabar) {
  const ov = modal("Subir documentos", `<form class="nomc-subir"><p class="mut">Los PDF de la gestoría: nóminas y resúmenes. Puedes elegir varios; cada uno se coloca solo en su empresa y su mes.</p>
    <input type="file" name="archivos" accept="application/pdf,.pdf" multiple required aria-label="Archivos PDF"><p role="status"></p><button class="btn primary">Subir</button></form>`);
  const f = ov.querySelector("form"), dice = f.querySelector("[role=status]");
  f.onsubmit = async (e) => {
    e.preventDefault(); const b = f.querySelector("button"), datos = new FormData(f); b.disabled = true; dice.textContent = "Leyendo los PDF…";
    try {
      const r = await fetch("/api/rrhh/nominas/subir", { method: "POST", headers: { Authorization: "Bearer " + token() }, body: datos }), j = await r.json();
      if (!r.ok || !j.ok) throw Error(j.error || "No se ha podido subir.");
      const Q = { dentro: "Guardado", por_confirmar: "Guardado. Falta confirmarlo", repetido: "Ya lo teníamos", no_leido: "Guardado, pero no se ha sabido leer" };
      f.innerHTML = `${j.archivos.map((x) => `<div class="nomc-fila"><div><b>${esc(x.nombre)}</b><small>${esc(Q[x.estado] || "")}</small>${x.partes.map((p) => `<small>${nomParte(p)}</small>`).join("")}</div></div>`).join("")}<button type="button" class="btn primary" data-close>Listo</button>`;
      f.querySelector("[data-close]").onclick = () => ov.remove(); alAcabar?.();
    } catch (er) { dice.textContent = er.message; b.disabled = false; }
  };
}
