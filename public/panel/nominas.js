/* Nóminas de un vistazo (1 ene 2027, Uriel). Una frase que dice cómo va el mes, el hilo (HORARIO → FICHADO → NÓMINA → ENVIADA → COBRADA),
 * lo que hay que hacer y cada local. Al tocar un paso o un local sale su gente, y de cada persona, dónde se ha parado y por qué.
 * Aquí no salen importes de nadie: están en «Ver cuentas» (nominasDetalle). Lo decide todo el servidor (nominas-cuadro.js, nominas-cobro.js). */
const NOMC = { d: null, mes: null, vista: "inicio", empresa: "", paso: -1, todos: false, q: "", ver: 40, anyo: false };
const NOMC_CORTO = { "Del Amor Uriel SLU": "La Tapeta", "Uriel Del Amor Ayllón": "Oficina", "Pilar Ayllón Torres": "Can Mateu", "Mateu Del Amor Salinas": "Tapa Ibérica", "Viva la Pepa Costa Brava, S.L.": "La Pepa" };
const NOMC_PASOS = ["Horario", "Fichado", "Nómina", "Enviada", "Cobrada"];
const nomCorto = (e) => NOMC_CORTO[e] || e;
const nomMes = (p) => fechaMesLargo(p).toLowerCase();
const nomSoloMes = (p) => nomMes(p).split(" ")[0];
const nomCuantos = (n, uno, varios) => `${num(n)} ${n === 1 ? uno : varios}`;
const nomLista = (l) => l.length < 2 ? l.join("") : l.slice(0, -1).join(", ") + " y " + l.at(-1);
// Los locales, que es como se habla; la sociedad va debajo, en pequeño.
const nomLocales = (e) => nomLista(NOMC.d.locales[e] || [nomCorto(e)]);
// Nerea no ve el banco: su hilo acaba en «Enviada».
const nomVePagos = () => USER.nominas !== "visto_bueno";
const nomDelMes = () => NOMC.d.meses.find((m) => m.periodo === NOMC.mes);
// Cada estado, con su color, la palabra del año y la frase del local.
const NOMC_ESTADO = { falta: ["bad", "Falta", () => "Falta la nómina"], leer: ["bad", "Sin leer", () => "No se ha sabido leer"], pocas: ["bad", "Incompleta", (c) => `Solo hay ${num(c.personas)} de unas ${num(c.normal)}`],
  confirmar: ["warn", "Confirmar", () => "Por confirmar"], enviar: ["warn", "Por enviar", (c) => `${num(c.nuevas)} por enviar`], sin_enviar: ["warn", "Sin enviar", () => "Sin enviar"], hecho: ["ok", "Enviada", () => "Enviadas"], nada: ["", "—", () => "—"] };

function loadNominas() {
  if (location.hash.startsWith("#nominas/mes?") && USER.nominas !== "visto_bueno") { const q = new URLSearchParams(location.hash.split("?")[1]); return nominasDetalle(q.get("mes"), q.get("empresa")); }
  NOMC.vista = "inicio"; return nomCargar();
}
async function nomCargar() {
  const root = document.getElementById("view"); if (!NOMC.d) root.innerHTML = `<div class="ph"><h1>Nóminas</h1></div>${skeleton()}`;
  try { const r = await apiRaw("/api/rrhh/nominas/cuadro" + (NOMC.mes ? "?mes=" + NOMC.mes : "")); if (CURRENT !== "nominas") return; NOMC.d = r.data; NOMC.mes = r.data.mes; }
  catch (e) { if (CURRENT === "nominas" && e.message !== "noauth") root.innerHTML = `<div class="ph"><h1>Nóminas</h1></div>${errorCard(e.message)}`; return; }
  nomPintar();
}
function nomPintar() {
  const root = document.getElementById("view"), V = { inicio: nomInicio, personas: nomPersonas, enviar: nomEnviar, confirmar: nomConfirmar, leer: nomSinLeer, faltan: nomFaltan };
  root.innerHTML = `<div class="nomc">${(V[NOMC.vista] || nomInicio)()}</div>`;
  root.firstElementChild.onclick = nomPulsar;
  const q = root.querySelector("#nomcQ"); if (q) q.oninput = () => { NOMC.q = q.value; NOMC.ver = 40; root.querySelector(".nomc-gente").innerHTML = nomGente(); };
  if (document.getElementById("nominasReparto")) nominasRepartoPintar();
  if (document.getElementById("nominasRecordatorio")) nominasRecordatorioPintar();
}
const nomIr = (v) => { NOMC.vista = v; nomPintar(); window.scrollTo(0, 0); };
const nomCab = (t, nota = "") => `<button type="button" class="linkbtn nomc-volver" data-nomc="inicio">‹ Nóminas</button><div class="ph"><h1>${t}</h1></div>${nota ? `<p class="mut nomc-nota">${nota}</p>` : ""}`;

// ── Inicio ──────────────────────────────────────────────────────────────────
function nomInicio() {
  const d = NOMC.d, m = nomDelMes(), P = d.meses.map((x) => x.periodo), i = P.indexOf(m.periodo), flecha = (p, t, s) => `<button type="button" class="btn sm" data-nomc-mes="${p || ""}" ${p ? "" : "disabled"} aria-label="${t}">${s}</button>`, [s, titulo, nota] = nomTitular(m);
  return `<div class="ph"><h1>Nóminas</h1><div class="acts"><button type="button" class="btn primary" data-nomc="subir">Subir documentos</button></div></div>
    <section class="card nomc-hoy"><div class="nomc-cab">${flecha(P[i + 1], "Mes anterior", "‹")}<span>${esc(fechaMesLargo(m.periodo))}</span>${flecha(P[i - 1], "Mes siguiente", "›")}</div>
      <h2 class="${s}">${esc(titulo)}</h2>${nota ? `<p class="mut">${esc(nota)}</p>` : ""}${nomHilo(m.pasos, m)}</section>
    ${nomTareas(d)}
    <section class="card nomc-locales"><h2>Por local</h2>${m.empresas.filter((c) => c.estado !== "nada" || d.locales[c.empresa]).map(nomLocal).join("")}</section>
    <details class="nomc-anyo" ${NOMC.anyo ? "open" : ""}><summary>Ver el año entero</summary>${nomAnyo(d)}</details>
    <div class="nomc-mas"><button type="button" class="linkbtn" data-nomc="enviar">Nóminas ya enviadas</button>${USER.nominas === "direccion" ? '<details><summary>Aviso a Nerea</summary><div id="nominasRecordatorio"></div></details>' : ""}</div>`;
}
/** Cómo va el mes, en una frase. */
function nomTitular(m) {
  const de = (...e) => m.empresas.filter((c) => e.includes(c.estado)), sitios = (l) => nomLista(l.map((c) => nomLocales(c.empresa))), falta = de("falta", "leer", "pocas"), mes = nomSoloMes(m.periodo);
  if (!m.empresas.some((c) => c.recibos)) return falta.length ? ["bad", `Aún no hay ninguna nómina de ${mes}`, ""] : ["", `Sin nóminas de ${mes}`, ""];
  if (falta.length) return ["bad", `Faltan las nóminas de ${sitios(falta)}`, `Ya están las de ${sitios(m.empresas.filter((c) => c.recibos && !falta.includes(c)))}.`];
  if (de("confirmar").length) return ["warn", "Han llegado todas. Falta confirmarlas", ""];
  const n = m.empresas.reduce((s, c) => s + c.nuevas, 0); if (n) return ["warn", n === 1 ? "Falta enviar 1 nómina" : `Faltan por enviar ${num(n)} nóminas`, ""];
  return m.pasos.pendientes ? ["ok", "Todas enviadas", `Quedan ${nomCuantos(m.pasos.pendientes, "persona", "personas")} por mirar.`] : ["ok", "Todo hecho", ""];
}
/** El hilo: cinco números, los mismos para el mes y para un local. Tocar uno enseña a quién le falta ese paso. */
function nomHilo(t, m, empresa = "") {
  const cob = m.empresas.filter((c) => (!empresa || c.empresa === empresa) && c.cobro).map((c) => c.cobro), todo = (...e) => cob.length && cob.every((c) => e.includes(c.estado));
  const hay = t.nomina, P = [[t.horario || "—", t.horario ? "ok" : ""], [t.fichado || "—", !t.fichado ? "" : t.porValidar ? "no" : "ok"], [hay || "—", !hay ? "no" : m.empresas.some((c) => (!empresa || c.empresa === empresa) && ["falta", "leer", "pocas", "confirmar"].includes(c.estado)) ? "no" : "ok"],
    [hay ? t.enviada : "—", !hay ? "" : t.enviada >= hay ? "ok" : "no"]];
  if (nomVePagos()) P.push([todo("cobrada", "cuadra") ? "✓" : t.cobrada || "—", todo("cobrada", "cuadra") ? "ok" : ""]);
  const toca = NOMC.d.nombres;
  return `<ol class="nomc-hilo">${P.map(([v, s], i) => `<li class="${s}"><${toca ? `button type="button" data-nomc-paso="${i}"` : "div"}><b>${typeof v === "number" ? num(v) : v}</b><span>${NOMC_PASOS[i]}</span></${toca ? "button" : "div"}></li>`).join("")}</ol>`;
}
function nomTareas(d) {
  const dir = USER.nominas === "direccion", porMes = new Map(); for (const x of d.documentos) porMes.set(x.periodo, [...new Set([...(porMes.get(x.periodo) || []), nomCorto(x.empresa)])]);
  const T = {
    confirmar: (t) => [`Confirmar ${nomCuantos(t.n, "PDF nuevo", "PDF nuevos")}`, "Mirar que sean del mes y la empresa que dicen.", dir && "confirmar"],
    enviar: (t) => [`Enviar ${nomCuantos(t.n, "nómina", "nóminas")}`, "Nadie ve la suya hasta que la envíes.", USER.nominas !== "administracion" && "enviar"],
    faltan: (t) => [`Conseguir ${nomCuantos(t.n, "documento", "documentos")} de la gestoría`, [...porMes].sort((a, b) => b[0].localeCompare(a[0])).map(([p, e]) => `${cap(nomSoloMes(p))}: ${nomLista(e)}`).join(" · "), "faltan"],
    personas: (t) => [`Revisar a ${nomCuantos(t.n, "persona", "personas")} de ${nomSoloMes(d.ultimo)}`, "Su nómina no cuadra con su ficha o con lo que ha fichado.", d.nombres && "personas"],
    leer: (t) => [`Mirar ${nomCuantos(t.n, "PDF que no se ha sabido", "PDF que no se han sabido")} leer`, "Puede que no sean nóminas.", dir && "leer"],
  };
  // A cada uno, solo lo que puede hacer.
  const filas = d.tareas.map((t) => T[t.tipo](t)).filter((f) => f[2]);
  return `<section class="card nomc-hacer"><h2>${filas.length ? "Qué hacer" : "No hay nada que hacer"}</h2>${filas.map(([t, n, b]) => `<button type="button" data-nomc="${b}" class="nomc-fila"><div><b>${esc(t)}</b>${n ? `<small>${esc(n)}</small>` : ""}</div><i aria-hidden="true">›</i></button>`).join("")}</section>`;
}
function nomLocal(c) {
  const [s, , frase] = NOMC_ESTADO[c.estado], n = c.pasos.pendientes, mirar = c.recibos && (NOMC.d.nombres || nomVePagos());
  return `<${mirar ? `button type="button" data-nomc-local="${esc(c.empresa)}"` : "div"} class="nomc-fila"><div><b>${esc(nomLocales(c.empresa))}</b><small>${esc(c.empresa)}${c.recibos ? ` · ${nomCuantos(c.personas, "persona", "personas")}` : ""}</small></div><span class="nomc-e ${s}">${esc(c.cerrado ? "Cerrado" : frase(c))}${c.estado === "hecho" && n ? `<small>${num(n)} por mirar</small>` : ""}</span>${mirar ? '<i aria-hidden="true">›</i>' : ""}</${mirar ? "button" : "div"}>`;
}
function nomAnyo(d) {
  const todas = [...new Set(d.meses.flatMap((m) => m.empresas.map((c) => c.empresa)))];
  return `<div class="card"><table><thead><tr><th></th>${todas.map((e) => `<th scope="col" title="${esc(e)}">${esc(nomCorto(e))}</th>`).join("")}</tr></thead><tbody>
    ${d.meses.filter((m, i) => d.meses.slice(i).some((x) => x.empresas.some((c) => c.estado !== "nada"))).map((m) => `<tr class="${m.periodo === NOMC.mes ? "sel" : ""}"><th scope="row"><button type="button" class="linkbtn" data-nomc-mes="${m.periodo}" data-subir="1"><span class="largo">${esc(cap(nomSoloMes(m.periodo)))}</span><span class="corto">${esc(cap(nomSoloMes(m.periodo).slice(0, 3)))}</span></button></th>${todas.map((e) => { const c = m.empresas.find((x) => x.empresa === e), [k, t] = NOMC_ESTADO[c?.estado || "nada"]; return `<td><span class="nomc-e ${k}">${t}</span></td>`; }).join("")}</tr>`).join("")}</tbody></table></div>`;
}

// ── Persona a persona ───────────────────────────────────────────────────────
/** En qué punto está cada paso de una persona: ok, no, o "" (aún no toca o no se sabe). */
function nomPuntos(x) {
  const p = [x.horario ? "ok" : "", !x.fichado ? (x.paso === 1 ? "no" : "") : x.porValidar ? "no" : "ok", x.nomina === "si" ? "ok" : x.estado === "espera" ? "" : "no", x.envio === "si" ? "ok" : x.nomina === "si" ? "no" : ""];
  return nomVePagos() ? [...p, x.cobro === "si" ? "ok" : x.cobro === "no" ? "no" : ""] : p;
}
const nomSinPaso = [(x) => !x.horario, (x) => !x.fichado || x.porValidar, (x) => x.nomina !== "si", (x) => x.envio !== "si", (x) => x.cobro !== "si"];
function nomElegidas() {
  const plano = (t) => String(t || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase(), q = plano(NOMC.q).trim().split(/\s+/), l = (nomDelMes().personas || []).filter((x) => !NOMC.empresa || x.empresa === NOMC.empresa);
  const f = q[0] ? l.filter((x) => q.every((t) => plano(x.nombre).includes(t))) : NOMC.paso >= 0 ? l.filter(nomSinPaso[NOMC.paso]) : NOMC.todos ? l : l.filter((x) => ["mal", "aviso"].includes(x.estado));
  return { l, f };
}
function nomPersonas() {
  const m = nomDelMes(), c = m.empresas.find((x) => x.empresa === NOMC.empresa), { l } = nomElegidas(), pend = l.filter((x) => ["mal", "aviso"].includes(x.estado)).length;
  const chip = (on, a, t) => `<button type="button" class="btn sm ${on ? "primary" : ""}" ${a} aria-pressed="${on}">${t}</button>`, FALTA = ["Sin horario", "Sin fichar o validar", "Sin nómina", "Sin enviar", "Sin ver el pago"];
  return `${nomCab(c ? esc(nomLocales(c.empresa)) : "Persona a persona", `${esc(fechaMesLargo(m.periodo))}${c ? ` · ${esc(c.empresa)}` : ""}`)}
    ${c ? `<section class="card nomc-hoy">${nomHilo(c.pasos, m, c.empresa)}${nomCobro(c)}${nomVePagos() && c.recibos ? '<button type="button" class="linkbtn" data-nomc-cuentas="1">Ver cuentas</button>' : ""}</section>` : ""}
    ${m.personas ? `<div class="nomc-filtros">${chip(NOMC.paso < 0 && !NOMC.todos, 'data-nomc-todos="0"', `Por mirar ${num(pend)}`)}${NOMC.paso >= 0 ? chip(true, `data-nomc-paso="${NOMC.paso}"`, FALTA[NOMC.paso]) : ""}${chip(NOMC.paso < 0 && NOMC.todos, 'data-nomc-todos="1"', `Todos ${num(l.length)}`)}<input id="nomcQ" type="search" placeholder="Buscar nombre" aria-label="Buscar nombre" value="${esc(NOMC.q)}"></div>
    <section class="card nomc-gente">${nomGente()}</section>` : ""}`;
}
function nomGente() {
  const { f } = nomElegidas(), todos = nomDelMes().personas;
  return (f.slice(0, NOMC.ver).map((x) => `<button type="button" class="nomc-per" data-nomc-per="${todos.indexOf(x)}"><div><b>${esc(x.nombre)}</b><small class="${x.estado}">${esc(x.dice)}</small></div><span class="nomc-pts" aria-hidden="true">${nomPuntos(x).map((s) => `<i class="${s}"></i>`).join("")}</span></button>`).join("") || `<p class="mut">${NOMC.q ? "Nadie con ese nombre." : "Nadie. Está todo bien."}</p>`)
    + (f.length > NOMC.ver ? `<button type="button" class="btn sm nomc-todos" data-nomc-mas="1">Ver más (${num(f.length - NOMC.ver)})</button>` : "");
}
/** Lo que dice el banco de un local. Los totales, solo a quien ya ve las cuentas. */
function nomCobro(c) {
  const k = c.cobro; if (!k || !c.recibos) return "";
  const eur = (v) => new Intl.NumberFormat("es-ES", { style: "currency", currency: "EUR", maximumFractionDigits: 0, useGrouping: "always" }).format(v / 100), sumas = c.personas > 1 && k.debido != null && k.pagado ? ` Había que pagar ${eur(k.debido)} y en el banco salen ${eur(k.pagado)}.` : "";
  const T = { cobrada: "Se han visto todos los pagos en el banco.", cuadra: `El total pagado cuadra.${sumas}${k.remesas ? " En las remesas el banco no dice quién." : ""}`, falta: `No se ven todos los pagos.${sumas}`,
    sin_extracto: `Falta subir el extracto del banco${k.hasta ? `: el último llega al ${fechaCorta(k.hasta)}` : ""}.`, no_se_ve: "En el banco no se distinguen estos pagos." };
  return `<p class="nomc-banco">${esc(T[k.estado])}</p>`;
}
/** El hilo de una persona, paso a paso. */
function nomPersona(x) {
  const P = [["Horario", x.horario ? nomCuantos(x.horario, "día planificado", "días planificados") : "Sin turnos en el cuadrante"],
    ["Fichado", x.fichado ? `${nomCuantos(x.fichado, "día", "días")}${x.porValidar ? `, ${num(x.porValidar)} por validar` : ""}` : "No ha fichado"],
    ["Nómina", { si: x.blanco ? "Recibida, en blanco: no cobra este mes" : "Recibida", confirmar: "Recibida, por confirmar", no: x.estado === "espera" ? "Aún no ha llegado" : "No tiene" }[x.nomina] + ({ sube: ". Cobra bastante más que otros meses", baja: ". Cobra bastante menos que otros meses", primera: ". Es la primera" }[x.cambia] || "")],
    ["Enviada", { si: "Ya la ve en Mi app", no: "Por enviar", sin_ficha: "No se puede enviar" }[x.envio] || "—"]];
  if (nomVePagos()) P.push(["Cobrada", { si: "Visto en el banco", remesa: "Va en una remesa: el banco no dice quién", no: "No se ve el pago", extracto: "Falta el extracto del banco", no_se_ve: "En el banco no se distingue" }[x.cobro] || "—"]);
  const s = nomPuntos(x), ov = modal(x.nombre, `<div class="nomc-una"><p class="${x.estado}">${esc(x.dice)}</p><ol>${P.map(([t, v], i) => `<li class="${s[i]}"><i aria-hidden="true">${s[i] === "ok" ? "✓" : s[i] === "no" ? "!" : ""}</i><span>${t}</span><b>${esc(v)}</b></li>`).join("")}</ol>
    <div class="acts">${x.k && x.envio !== "sin_ficha" ? '<button type="button" class="btn" data-una="recibo">Ver la nómina</button>' : ""}${x.porValidar ? '<a class="btn" href="#fichajes" data-una="ir">Validar sus días</a>' : ""}${x.envio === "no" ? '<button type="button" class="btn primary" data-una="enviar">Ir a enviarla</button>' : ""}${x.id && x.paso === 3 && x.envio === "sin_ficha" || x.sinDni ? '<a class="btn primary" href="#rrhh" data-una="ir">Ir a Equipo</a>' : ""}</div></div>`);
  ov.querySelector(".nomc-una").onclick = (e) => { const a = e.target.closest("[data-una]")?.dataset.una; if (!a) return; if (a === "recibo") return nominasRepartoVer(x.k); ov.remove(); if (a === "enviar") nomIr("enviar"); };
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
  if (x.nomcMes) { NOMC.mes = x.nomcMes; NOMC.anyo = !!x.subir; b.disabled = true; await nomCargar(); if (x.subir) window.scrollTo({ top: 0, behavior: "smooth" }); return; }
  if (x.nomcPer) return nomPersona(nomDelMes().personas[x.nomcPer]);
  if (x.nomcMas) { NOMC.ver += 60; document.querySelector(".nomc-gente").innerHTML = nomGente(); return; }
  if (x.nomcTodos) { NOMC.todos = x.nomcTodos === "1"; NOMC.paso = -1; NOMC.q = ""; return nomPintar(); }
  if (x.nomcPaso) { const dentro = NOMC.vista === "personas"; if (!dentro) NOMC.empresa = ""; Object.assign(NOMC, { paso: Number(x.nomcPaso), q: "", ver: 40 }); return dentro ? nomPintar() : nomIr("personas"); }
  if (x.nomcLocal) { if (!NOMC.d.nombres) { nominasDetalle(NOMC.mes, x.nomcLocal); return window.scrollTo(0, 0); } Object.assign(NOMC, { empresa: x.nomcLocal, paso: -1, todos: !nomDelMes().empresas.find((c) => c.empresa === x.nomcLocal).pasos.pendientes, q: "", ver: 40 }); return nomIr("personas"); }
  if (x.nomcCuentas) { nominasDetalle(NOMC.mes, NOMC.empresa); return window.scrollTo(0, 0); }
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
  // La tarea habla del último mes cerrado, aunque se esté mirando otro.
  if (x.nomc === "personas") { Object.assign(NOMC, { empresa: "", paso: -1, todos: false, q: "", ver: 40 }); if (NOMC.mes !== NOMC.d.ultimo) { NOMC.mes = NOMC.d.ultimo; NOMC.vista = "personas"; return nomCargar(); } }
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
