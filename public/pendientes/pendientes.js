/* Lo que falta por poner, preguntado: UNA cosa por pantalla (31 dic 2026, Uriel). Lo contestado va derecho a la ficha.
 * Qué se pregunta y en qué orden lo decide el servidor (src/modules/rrhh/pendientes-rrhh.js). */
const app = document.getElementById("app"), COMO = new URLSearchParams(location.search).get("como") === "rrhh" ? "?como=rrhh" : "";
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
const fecha = (f) => f ? f.slice(0, 10).split("-").reverse().join("/") : "";
const corto = (l) => String(l || "").replace(/^La Tapeta - /, "").replace(/ - (Tordera|Palafolls)$/, "");
const E = { lista: [], hechas: 0, para: "rrhh", hoy: "", ultima: null, mas: 0, tope: 15, mirado: false, docs: [], docsN: 0, docsHechos: 0, dicho: null };

function alLogin() { localStorage.removeItem("token"); location.href = "/login.html?regreso=/pendientes/"; }
async function api(metodo, url, cuerpo) {
  let r, j;
  try { r = await fetch(url, { method: metodo, headers: { Authorization: "Bearer " + localStorage.getItem("token"), ...(cuerpo instanceof FormData ? {} : { "Content-Type": "application/json" }) }, body: cuerpo instanceof FormData ? cuerpo : cuerpo && JSON.stringify(cuerpo) }); }
  catch { throw new Error("No hay conexión. Prueba otra vez."); }
  if (r.status === 401) { alLogin(); throw new Error("Vuelve a entrar."); }
  try { j = await r.json(); } catch { throw new Error("No se ha podido guardar. Prueba otra vez."); }
  if (!r.ok || j.ok === false) throw new Error(j.error || "No se ha podido guardar. Prueba otra vez.");
  return j;
}
const ficha = (q, datos) => api("PUT", `/api/rrhh/trabajador/${q.worker_id}`, datos);
const dicho = (q, d) => api("POST", "/api/rrhh/pendientes/dicho" + COMO, { worker_id: q.worker_id, tipo: q.tipo, dicho: d });
const desdeHoras = (q) => q.fecha_alta && q.fecha_alta > E.hoy ? q.fecha_alta : E.hoy;
const alta = (q, f) => api("POST", `/api/rrhh/trabajador/${q.worker_id}/corregir-fechas`, { fecha_alta: f, motivo: "Fecha confirmada en el formulario de pendientes" });

// Cada tipo: la pregunta, las respuestas de un toque y, si hace falta escribir, el campo.
const TIPO = {
  sigue: { t: (q) => `¿${q.nombre} trabaja ahora aquí?`, n: () => "No ha fichado en los últimos 30 días.",
    ops: () => [["Sí, tiene que fichar", (q) => dicho(q, "si"), "trabaja aquí"], ["Está de vacaciones o de baja", (q) => dicho(q, "ausente"), "de vacaciones o de baja"], ["Ya no trabaja aquí", "baja"]] },
  horas: { t: (q) => `¿Cuántas horas a la semana tiene ${q.nombre}?`, n: () => "Las de su contrato.", dos: true,
    ops: (q) => (/Mateu|Ibérica|Tribeca/.test(q.local) ? [48, 40, 30, 20] : [40, 30, 25, 20]).map((h) => [`${h} h`, (p) => ficha(p, { horas_semana: h, contrato_desde: desdeHoras(p) }), `${h} horas`])
      .concat([["Otras", "campo"], ["Por horas", (p) => ficha(p, { tipo_jornada: "por_horas", contrato_desde: E.hoy }), "por horas"]]),
    campo: { l: "Horas a la semana", a: 'inputmode="decimal" autocomplete="off"', leer: (v) => { const n = Number(v.replace(",", ".")); return n >= 1 && n <= 60 && n * 2 === Math.round(n * 2) ? n : null; }, mal: "Pon entre 1 y 60 horas.",
      guardar: (q, n) => ficha(q, { horas_semana: n, contrato_desde: desdeHoras(q) }), dice: (n) => `${String(n).replace(".", ",")} horas` } },
  telefono: { t: (q) => `¿Qué móvil tiene ${q.nombre}?`, n: () => "Para mandarle su horario y sus accesos.",
    campo: { l: "Móvil", a: 'type="tel" inputmode="tel" autocomplete="off"', leer: (v) => { const n = v.replace(/[\s.-]/g, ""); return /^\+?\d{9,15}$/.test(n) ? n : null; }, mal: "Revisa el número.", guardar: (q, v) => ficha(q, { telefono: v }), dice: (v) => v } },
  nombre: { t: (q) => `¿Cómo se llama ${q.nombre}, con apellidos?`, n: () => "Como en su DNI.",
    campo: { l: "Nombre y apellidos", a: 'autocomplete="off" autocapitalize="words"', leer: (v) => v.trim().split(/\s+/).length > 1 ? v.trim().replace(/\s+/g, " ") : null, mal: "Pon el nombre y los apellidos.", guardar: (q, v) => ficha(q, { nombre: v }), dice: (v) => v } },
  inicio: { t: (q) => q.inicio_dicho ? `¿${q.nombre} empezó el ${fecha(q.inicio_dicho)}?` : `¿Qué día empezó ${q.nombre}?`,
    n: (q) => q.inicio_dicho ? `Es lo que ha dicho. En su ficha pone ${fecha(q.fecha_alta)}.` : `En su ficha pone ${fecha(q.fecha_alta)}.`,
    ops: (q) => [...(q.inicio_dicho ? [[`Sí, el ${fecha(q.inicio_dicho)}`, (p) => alta(p, p.inicio_dicho), fecha(q.inicio_dicho)]] : []), [`El ${fecha(q.fecha_alta)} está bien`, (p) => alta(p, p.fecha_alta), fecha(q.fecha_alta)], ["Otro día", "campo"]],
    campo: { l: "Primer día de trabajo", a: 'type="date"', max: true, leer: (v) => /^\d{4}-\d{2}-\d{2}$/.test(v) && v >= "1960-01-01" && v <= E.hoy ? v : null, mal: "Pon un día que ya haya pasado.", guardar: alta, dice: fecha } },
};
const total = () => E.hechas + E.lista.length;
function marco(q, dentro, abajo) {
  const n = total();
  app.innerHTML = `<div class="arriba"><span><b>${E.hechas + 1}</b> de ${n}</span><span>${E.lista.length === 1 ? "La última" : `Quedan ${E.lista.length}`}</span></div>
    <div class="barra"><i style="width:${E.hechas / n * 100}%"></i></div>
    <section class="preg"><p class="quien">${esc(corto(q.local))}</p>${dentro}</section>${abajo}`;
  window.scrollTo(0, 0);
}
const MES = ["enero", "febrero", "marzo", "abril", "mayo", "junio", "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre"];
const mes = (p) => `${MES[Number(p.slice(5, 7)) - 1]} de ${p.slice(0, 4)}`;
/** Los documentos de nóminas que faltan, uno por pantalla. Da igual qué PDF se suba en cada una: el panel mira de qué es y tacha lo que ya no falte. */
function documento() {
  const d = E.docs[0], n = E.docsN, v = E.docsHechos;
  app.innerHTML = `<div class="arriba"><span><b>${v + 1}</b> de ${n}</span><span>Documentos de nóminas</span></div><div class="barra"><i style="width:${v / n * 100}%"></i></div>
    <section class="preg"><p class="quien">${esc(d.empresa)}</p><h1>${esc(d.texto)}</h1><p class="nota">${esc(d.nota || "El PDF que manda la gestoría. Puedes elegir varios a la vez.")}</p>${E.dicho ? `<ul class="dicho">${E.dicho}</ul>` : ""}</section>
    <p class="mal" role="alert" hidden></p><div class="ops"><label class="b si sube"><span>Subir PDF</span><input type="file" accept="application/pdf,.pdf" multiple></label><button type="button" class="b" data-a="luego">Aún no lo tengo</button></div>`;
  window.scrollTo(0, 0); E.dicho = null;
  app.onclick = (e) => { if (e.target.closest("[data-a=luego]")) { E.docs.shift(); E.docsHechos++; E.luego = (E.luego || 0) + 1; seguir(); } };
  const i = app.querySelector("input"); i.onchange = () => { if (i.files.length) subir([...i.files]); };
}
const seguir = () => E.docs.length ? documento() : pintar();
function leido(x) {
  const que = (x.partes || []).map((p) => `${esc(p.empresa)}, ${mes(p.periodo)}: ${[p.recibos && `${p.recibos} ${p.recibos === 1 ? "nómina" : "nóminas"}`, p.resumen && "resumen de costes"].filter(Boolean).join(" y ")}`).join("<br>");
  const r = { dentro: ["", "Guardado"], por_confirmar: ["", "Guardado"], repetido: ["", "Ya lo teníamos"], no_leido: ["no", "Guardado, pero no lo hemos sabido leer. Lo mirará Dirección."] }[x.estado] || ["no", "No se ha guardado"];
  return `<li>${esc(x.nombre)}<small class="${r[0]}">${r[1]}</small>${que ? `<small>${que}</small>` : ""}</li>`;
}
async function subir(todos) {
  mal(""); if (todos.length > 10) return mal("Como mucho, 10 PDF a la vez.");
  const grande = todos.find((f) => f.size > 15 * 1024 * 1024), otro = todos.find((f) => !/\.pdf$/i.test(f.name) && f.type !== "application/pdf");
  if (otro) return mal(`«${otro.name}» no es un PDF.`); if (grande) return mal(`«${grande.name}» pesa demasiado (más de 15 MB).`);
  const b = app.querySelector(".sube"); b.classList.add("va"); b.querySelector("span").textContent = "Subiendo…"; parar(true);
  try {
    const f = new FormData(); todos.forEach((x) => f.append("archivos", x));
    const r = await api("POST", "/api/rrhh/nominas/subir", f);
    E.dicho = r.archivos.map(leido).join("");
    const quedan = new Set((await api("GET", "/api/rrhh/pendientes" + COMO)).documentos.map((d) => d.k)), antes = E.docs.length;
    E.docs = E.docs.filter((d) => quedan.has(d.k)); E.docsHechos += antes - E.docs.length;
    if (!E.docs.length) return subidos(); documento();
  } catch (e) { E.dicho = null; documento(); mal(e.message); }
}
/** Lo último que ha subido se enseña antes de pasar a las preguntas. */
function subidos() {
  app.innerHTML = `<section class="preg"><h1>Documentos subidos</h1><ul class="dicho">${E.dicho}</ul></section><div class="ops"><button type="button" class="b si" data-a="ya">Seguir</button></div>`;
  E.dicho = null; app.onclick = (e) => { if (e.target.closest("[data-a=ya]")) pintar(); };
}
/** `campo`: se está escribiendo la respuesta en vez de tocarla. */
function pintar(campo = false) {
  const q = E.lista[0]; if (!q) return final();
  const T = TIPO[q.tipo], ops = T.ops?.(q) || [], C = T.campo; campo = C && (campo || !ops.length);
  marco(q, `<h1>${esc(T.t(q))}</h1><p class="nota">${esc(T.n(q))}</p>`,
    `<p class="mal" role="alert" hidden></p>${campo
      ? `<form><label for="v">${esc(C.l)}</label><input id="v" ${C.a} ${C.max ? `max="${E.hoy}"` : ""}><div class="ops" style="margin-top:10px"><button class="b si">Guardar</button></div></form>`
      : `<div class="ops ${T.dos ? "dos" : ""}">${ops.map((o, i) => `<button type="button" class="b" data-op="${i}">${esc(o[0])}</button>`).join("")}</div>`}
    <div class="pie">${campo && ops.length ? '<button type="button" class="l" data-a="volver">‹ Volver</button>' : '<button type="button" class="l" data-a="no_se">No lo sé</button>'}${q.tipo === "sigue" ? "" : '<button type="button" class="l der" data-a="baja">Ya no trabaja aquí</button>'}</div>
    ${E.ultima ? `<div class="hecho"><span>Guardado: ${esc(E.ultima.texto)}</span>${E.ultima.q ? '<button type="button" class="l" data-a="cambiar">Cambiar</button>' : ""}</div>` : ""}`);
  app.onclick = (e) => {
    const b = e.target.closest("button"); if (!b) return;
    if (b.dataset.op) { const o = ops[Number(b.dataset.op)]; if (o[1] === "campo") return pintar(true); if (o[1] === "baja") return baja(); return hacer(q, () => o[1](q), o[2]); }
    if (b.dataset.a === "volver") return pintar();
    if (b.dataset.a === "no_se") return hacer(q, () => dicho(q, "no_se"), E.para === "direccion" ? "te lo vuelvo a preguntar en un mes" : "se lo pregunto a Dirección");
    if (b.dataset.a === "baja") return baja();
    if (b.dataset.a === "cambiar") { E.lista.unshift(E.ultima.q); E.hechas--; E.ultima = null; return pintar(); }
  };
  const f = app.querySelector("form");
  if (f) { f.v.focus(); f.onsubmit = (e) => { e.preventDefault(); const v = C.leer(f.v.value); if (v === null) return mal(C.mal); hacer(q, () => C.guardar(q, v), C.dice(v)); }; }
}
function mal(m) { const p = app.querySelector(".mal"); if (p) { p.textContent = m; p.hidden = !m; } }
const parar = (si) => app.querySelectorAll("button,input").forEach((x) => { x.disabled = si; });
/** Guarda y pasa a la siguiente. Si falla, se queda en la misma pregunta con el porqué. */
async function hacer(q, guardar, texto, { fuera = false } = {}) {
  mal(""); parar(true);
  try { await guardar(); } catch (e) { parar(false); return mal(e.message); }
  E.ultima = { q: fuera ? null : q, texto: `${q.nombre}, ${texto}` };
  const antes = E.lista.length;
  E.lista = E.lista.filter((x) => fuera ? x.worker_id !== q.worker_id : x !== q); E.hechas += antes - E.lista.length;
  pintar();
}
/** Ya no trabaja aquí: su último día, lo que va a pasar y confirmar. Es la baja de siempre de la ficha. */
function baja() {
  const q = E.lista[0];
  marco(q, `<h1>¿Cuál fue el último día de ${esc(q.nombre)}?</h1>`, `<p class="mal" role="alert" hidden></p><form><label for="v">Último día trabajado</label><input id="v" type="date" max="${E.hoy}"><div class="ops" style="margin-top:10px"><button class="b si">Seguir</button></div></form>
    <div class="pie"><button type="button" class="l" data-a="volver">‹ Volver</button></div>`);
  const f = app.querySelector("form"); f.v.focus();
  app.onclick = (e) => { if (e.target.closest("[data-a=volver]")) pintar(); };
  f.onsubmit = async (e) => {
    e.preventDefault(); const d = f.v.value; if (!/^\d{4}-\d{2}-\d{2}$/.test(d) || d > E.hoy) return mal("Pon un día que ya haya pasado.");
    mal(""); parar(true);
    try { confirmarBaja(q, d, await api("GET", `/api/rrhh/trabajador/${q.worker_id}/baja/plan?fecha=${d}`)); } catch (x) { parar(false); mal(x.message); }
  };
}
function confirmarBaja(q, d, { plan, firma }) {
  const pasa = [plan.retirar?.length && `Se quitan ${plan.retirar.length} turnos que tenía en borrador.`, plan.publicados?.length && `Tiene ${plan.publicados.length} turnos en horarios ya publicados: hay que corregirlos.`,
    plan.ausenciasACancelar?.length && "Se cancelan las vacaciones que tenía pedidas para después.", plan.saldoBolsa > 0 && `Se le deben ${Math.round(plan.saldoBolsa / 6) / 10} horas.`.replace(".", ",")].filter(Boolean);
  marco(q, `<h1>¿Das de baja a ${esc(q.nombre)} con fecha ${fecha(d)}?</h1><p class="nota">Dejará de poder fichar y de salir en los horarios.</p>${pasa.length ? `<ul>${pasa.map((x) => `<li>${esc(x)}</li>`).join("")}</ul>` : ""}`,
    `<p class="mal" role="alert" hidden></p><div class="ops"><button type="button" class="b si" data-a="si">Sí, dar de baja</button><button type="button" class="b" data-a="no">No, volver</button></div>`);
  app.onclick = (e) => {
    const a = e.target.closest("button")?.dataset.a; if (a === "no") return pintar();
    if (a === "si") hacer(q, () => api("POST", `/api/rrhh/trabajador/${q.worker_id}/baja`, { fecha_baja: d, firma, motivo: "Ya no trabaja aquí (formulario de pendientes)" }), "de baja", { fuera: true });
  };
}
/** Se acabó la tanda. Se vuelve a mirar: puede haber más cosas, y entonces decide ella si sigue ahora o el lunes. */
function final() {
  if (E.hechas && !E.mirado) return cargar();
  const n = Math.min(E.mas, E.tope), dir = E.para === "direccion";
  app.innerHTML = `<section class="preg fin"><div class="ok" aria-hidden="true">✓</div><h1>${dir ? "No hay dudas por resolver" : E.mas ? "Listo por esta semana" : E.luego ? "Listo por ahora" : "Está todo al día"}</h1>
    ${E.luego ? `<p class="nota">${E.luego === 1 ? "Queda 1 documento" : `Quedan ${E.luego} documentos`} por subir. Cuando lo tengas, entra por este mismo enlace.</p>` : ""}
    <p class="nota">${E.mas ? "Hay más cosas pendientes de tu decisión.<br>Si tienes un momento, seguimos. Si no, te las mando el lunes." : dir ? "" : "Gracias. Ya puedes cerrar esta página."}</p></section>
    <p class="mal" role="alert" hidden></p>${E.mas ? `<div class="ops"><button type="button" class="b si" data-a="mas">${n === 1 ? "Contestar 1 más" : `Contestar ${n} más`}</button></div>` : dir && !COMO ? '<div class="ops"><a class="b" style="text-align:center;text-decoration:none" href="?como=rrhh">Ver lo que le sale a RR. HH.</a></div>' : ""}`;
  app.onclick = async (e) => {
    if (!e.target.closest("[data-a=mas]")) return;
    mal(""); parar(true); try { poner(await api("POST", "/api/rrhh/pendientes/mas" + COMO)); } catch (x) { parar(false); mal(x.message); }
  };
}
function poner(r) { Object.assign(E, { lista: r.preguntas, hechas: r.hechas, mas: r.mas, tope: r.tope, para: r.para, hoy: r.hoy, ultima: null, mirado: !r.preguntas.length });
  // Los documentos se enseñan una vez por visita: «aún no lo tengo» no vuelve a salir al acabar las preguntas.
  if (!E.docsVistos) { E.docsVistos = true; E.docs = r.documentos || []; E.docsN = E.docs.length; }
  seguir(); }
async function cargar() {
  try { poner(await api("GET", "/api/rrhh/pendientes" + COMO)); } catch (e) { app.innerHTML = `<p class="espera">${esc(e.message)}</p>`; }
}
if (localStorage.getItem("token")) cargar(); else alLogin();
