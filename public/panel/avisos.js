/* La campana (28 dic 2026, pedido de Uriel). Eran 455 avisos, uno por papel, y lo que corría no salía.
 * Ahora es UNA LÍNEA POR TEMA. «Hoy» es lo que no puede esperar y es lo único que cuenta el número rojo; el resto va
 * plegado en «Cuando puedas». Cada persona ve lo suyo; Dirección, en «Hoy», solo lo grave, y lo demás con quién lo lleva.
 * `lineasAvisos` es pura (test `tests/avisos-lineas.test.js`). */
const AV_PLURAL = (n, uno, varios) => `${n} ${n === 1 ? uno : varios}`;
// tema → de quién es, si corre para quien lo lleva (`hoy`) y cuándo le toca a Dirección (`grave`).
const AV_TEMAS = {
  quejas: { rol: "marketing", view: "conversaciones", hoy: () => true, grave: (a) => a.dias >= 1, t: (n) => AV_PLURAL(n, "queja de una visita", "quejas de visitas"), tg: (n) => AV_PLURAL(n, "queja sin atender", "quejas sin atender") },
  clientes: { rol: "marketing", view: "conversaciones", hoy: () => true, grave: (a) => a.dias >= 1, t: (n) => AV_PLURAL(n, "cliente espera respuesta", "clientes esperan respuesta"), tg: (n) => AV_PLURAL(n, "cliente espera desde ayer o antes", "clientes esperan desde ayer o antes") },
  resenas: { rol: "marketing", view: "reviews", hoy: () => true, grave: (a) => a.sev !== "info" && a.dias >= 3, t: (n) => AV_PLURAL(n, "reseña sin contestar", "reseñas sin contestar"), tg: (n) => AV_PLURAL(n, "reseña mala sin contestar", "reseñas malas sin contestar") },
  averias: { rol: "encargado", view: "mantenimiento", hoy: (a) => a.sev === "crit" || a.vencida || a.dias >= 7, grave: (a) => a.sev === "crit" || a.dias >= 14, t: (n) => AV_PLURAL(n, "avería abierta", "averías abiertas"), tg: (n) => AV_PLURAL(n, "avería parada", "averías paradas") },
  inventario: { rol: "encargado", view: "inventarios", hoy: () => true, t: (n) => n === 1 ? "Toca contar el inventario" : `Toca contar el inventario en ${n} locales` },
  cambios: { rol: "encargado", view: "horarios", hoy: () => true, t: (n) => AV_PLURAL(n, "cambio de turno por aprobar", "cambios de turno por aprobar") },
  dudas: { rol: "direccion", view: "rrhh", hoy: () => true, grave: () => true, t: (n, q) => `${q.rrhh || "RR. HH."} no sabe ${AV_PLURAL(n, "cosa", "cosas")} del equipo` },
  preguntas: { rol: "direccion", view: "bancos", hoy: () => true, grave: () => true, t: (n, q) => `${q.contabilidad || "Contabilidad"} te pregunta por ${AV_PLURAL(n, "movimiento", "movimientos")} del banco` },
  duplicadas: { rol: "contabilidad", view: "facturas", hoy: () => true, t: (n) => AV_PLURAL(n, "factura que puede estar repetida", "facturas que pueden estar repetidas") },
  candidaturas: { rol: "rrhh", view: "contratacion", hoy: () => true, t: (n) => AV_PLURAL(n, "candidatura sin abrir", "candidaturas sin abrir") },
  precios: { rol: "contabilidad", view: "productos", grave: (a) => a.extra >= 50, t: (n) => AV_PLURAL(n, "proveedor ha subido precios", "proveedores han subido precios") },
  documentos: { rol: "contabilidad", view: "facturas", t: (n) => AV_PLURAL(n, "documento sin empresa ni local", "documentos sin empresa ni local") },
  facturas: { rol: "contabilidad", view: "facturas", t: (n) => AV_PLURAL(n, "factura por revisar", "facturas por revisar") },
  fichas: { rol: "rrhh", view: "rrhh", t: (n) => AV_PLURAL(n, "persona con datos por completar", "personas con datos por completar") },
};
function avTema(a) {
  if (a.fuente === "clientes") return a.queja ? "quejas" : "clientes";
  if (a.fuente === "facturas") return a.duplicado ? "duplicadas" : "facturas";
  return { reviews: "resenas", mantenimiento: "averias", inventario: "inventario", cambios: "cambios", dudas: "dudas", preguntas: "preguntas", precios: "precios", candidaturas: "candidaturas", pendientes: "documentos", rrhh: "fichas" }[a.fuente] || null;
}
/** Avisos → líneas: [{id, titulo, detalle, hoy, crit, view, avisos}]. `extra` = { quien: {rol: nombre}, crece: {ahora, antes} }. */
function lineasAvisos(avisos, rol, extra = {}) {
  const quien = extra.quien || {}, dir = rol === "direccion", sueltos = [], grupos = new Map();
  const de = (r) => quien[r] || { contabilidad: "Contabilidad", rrhh: "RR. HH.", marketing: "Marketing", encargado: "Encargados" }[r] || "";
  for (const a of avisos || []) {
    const id = avTema(a);
    // Lo que es una sola situación (WhatsApp caído, un riesgo, una conexión) va en su propia línea.
    if (!id) { sueltos.push({ id: a.id, titulo: a.titulo, detalle: "", hoy: a.sev !== "info", crit: a.sev === "crit", view: a.view, avisos: [a] }); continue; }
    const T = AV_TEMAS[id], grave = dir && !!T.grave?.(a), hoy = dir ? grave : !!T.hoy?.(a);
    const k = `${id}|${hoy ? 1 : 0}`;
    if (!grupos.has(k)) grupos.set(k, { id, hoy, T, avisos: [] });
    grupos.get(k).avisos.push(a);
  }
  const lineas = [...grupos.values()].map(({ id, hoy, T, avisos: l }) => {
    const n = l.length, dias = Math.max(...l.map((a) => a.dias || 0));
    const titulo = dir && hoy && T.tg ? T.tg(n) : T.t(n, quien);
    const partes = [dir && T.rol !== "direccion" ? de(T.rol) : "", dias ? `desde hace ${AV_PLURAL(dias, "día", "días")}` : ""].filter(Boolean);
    return { id: `${id}|${hoy ? 1 : 0}`, titulo, detalle: partes.join(" · "), hoy, crit: l.some((a) => a.sev === "crit") || id === "quejas", view: T.view, avisos: l, orden: Object.keys(AV_TEMAS).indexOf(id) };
  });
  // El montón de papeles solo es cosa de Dirección si crece en vez de bajar.
  const c = extra.crece;
  if (dir && c && c.antes > 0 && c.ahora - c.antes >= 10) sueltos.push({ id: "crece", titulo: `Los papeles por revisar crecen: ${c.ahora}, ${c.ahora - c.antes} más que hace dos semanas`, detalle: de("contabilidad"), hoy: true, crit: false, view: "facturas", avisos: [] });
  const peso = (x) => (x.hoy ? 0 : 100) + (x.crit ? 0 : 50) + (x.orden ?? 20);
  return [...sueltos, ...lineas].sort((a, b) => peso(a) - peso(b) || b.avisos.length - a.avisos.length);
}
/** Lo que enseña el número rojo: cuántas cosas hay para hoy, no cuántos papeles. */
const avisosDeHoy = () => lineasAvisos(AVISOS_RR, USER?.rol, AVISOS_EXTRA).filter((l) => l.hoy).length;

const AV_TOPE = 20;
function avFila(a, i, ocultos) {
  const nota = ocultos ? `${a.decision === "descartar" ? "Quitado" : "Hasta el " + new Date(a.hasta).toLocaleString("es-ES", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })}${a.motivo ? " · " + esc(a.motivo) : ""}` : "";
  const acc = ocultos ? `<button class="linkbtn" data-decision="restaurar" data-i="${i}">Recuperar</button>`
    : `<button class="linkbtn" data-decision="posponer" data-i="${i}">Más tarde</button><button class="linkbtn" data-decision="descartar" data-i="${i}">Quitar</button>`;
  return `<div class="av-fila"><button type="button" class="av-ir" data-aviso="${i}"><b>${esc(a.titulo)}</b><span>${esc([a.detalle, a.local ? nombreCortoLocal(a.local) : "", a.dias ? AV_PLURAL(a.dias, "día", "días") : ""].filter(Boolean).join(" · "))}${nota ? ` <em>${nota}</em>` : ""}</span></button><div class="av-acc">${acc}</div></div>`;
}
function avLinea(l, ocultos, k) {
  return `<details class="av-linea ${l.crit ? "crit" : ""}" data-linea="${k}"><summary><i></i><span class="grow"><b>${esc(l.titulo)}</b>${l.detalle ? `<small>${esc(l.detalle)}</small>` : ""}</span><em class="av-flecha" aria-hidden="true">›</em></summary><div class="av-cuerpo"></div></details>`;
}
async function abrirAvisos(ocultos = false) {
  const ov = modal(ocultos ? "Avisos quitados" : "Avisos", '<p class="mut">Mirando qué hay pendiente…</p>');
  const actualizado = await refrescarAvisosRR(); if (!USER || !ov.isConnected) return;
  const todos = ocultos ? AVISOS_OCULTOS : AVISOS_RR, lineas = lineasAvisos(todos, USER.rol, ocultos ? { quien: AVISOS_EXTRA.quien } : AVISOS_EXTRA);
  const cuerpo = ov.querySelector(".modal-b"), hoy = lineas.filter((l) => l.hoy || ocultos), luego = ocultos ? [] : lineas.filter((l) => !l.hoy);
  const lista = (ls) => ls.map((l) => avLinea(l, ocultos, lineas.indexOf(l))).join("");
  cuerpo.innerHTML = (actualizado === false ? '<p role="alert" class="avisos-error">No se han podido leer todos los avisos. Puede faltar alguno.</p>' : "")
    + (ocultos ? (lista(hoy) || '<p class="mut">No has quitado ningún aviso.</p>')
      : `<h4 class="av-h">Hoy</h4>${lista(hoy) || '<p class="av-nada">Nada urgente.</p>'}`
        + (luego.length ? `<details class="av-luego"><summary>${USER.rol === "direccion" ? "Lo lleva tu equipo" : "Cuando puedas"} <span class="mut">${luego.length}</span></summary>${lista(luego)}</details>` : ""))
    + (ocultos ? '<button type="button" class="linkbtn av-otros" data-ocultos="0">‹ Volver</button>' : AVISOS_OCULTOS.length ? `<button type="button" class="linkbtn av-otros" data-ocultos="1">Quitados y para más tarde (${AVISOS_OCULTOS.length})</button>` : "");
  // Los papeles de cada línea se pintan al abrirla: con 227 facturas, hacerlo antes pesaba para nada.
  cuerpo.querySelectorAll("[data-linea]").forEach((d) => d.addEventListener("toggle", () => {
    const hueco = d.querySelector(".av-cuerpo"), l = lineas[Number(d.dataset.linea)]; if (!d.open || hueco.innerHTML) return;
    const quedan = l.avisos.length - AV_TOPE;
    hueco.innerHTML = l.avisos.slice(0, AV_TOPE).map((a) => avFila(a, todos.indexOf(a), ocultos)).join("")
      + (quedan > 0 || !l.avisos.length ? `<button type="button" class="btn sm av-todo" data-view="${esc(l.view)}">${quedan > 0 ? `Y ${quedan} más · ` : ""}Abrir ${esc(TITLES[l.view] || "la pantalla")}</button>` : "");
  }));
  cuerpo.onclick = (e) => {
    const b = e.target.closest("button"); if (!b) return;
    if (b.dataset.ocultos) { ov.remove(); abrirAvisos(b.dataset.ocultos === "1"); }
    else if (b.dataset.decision) decidirAviso(todos[Number(b.dataset.i)], b.dataset.decision, ov, ocultos);
    else if (b.dataset.aviso) { ov.remove(); avisoIr(todos[Number(b.dataset.aviso)]); }
    else if (b.dataset.view) { ov.remove(); if (b.dataset.view === "conversaciones") location.hash = "#conversaciones"; else go(b.dataset.view); }
  };
}
