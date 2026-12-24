/* Revisión de fichajes: qué horas se retribuyen, turno por turno (24 dic 2026, pedido de Uriel y su hermana).
 * Antes solo se podía elegir en días de UN turno: con dos fichajes (un partido, o una entrada y salida por error)
 * no salía «Retribuido». Ahora cada turno es una línea y siempre se puede elegir, escribir a mano o no contar. */
const FIC_REV_DEFECTO = "fich";
/** Los turnos del día: [{inicio:{plan,fich,idFich}, fin:{…}}], cada fichaje junto al turno planificado que más se le parece. */
function ficRevOpciones(f) {
  const P = f.plan || [], F = f.fichado || [];
  const ini = (t) => t.inicio ?? t.fin;
  // Se emparejan IGUAL que en el servidor (`emparejar` de jornadas.js): por minutos en común, el más grande primero.
  // Si fueran distintos, la pantalla propondría unas horas y el servidor otras. Hay test que los compara.
  const solape = (a, b) => {
    const x = Math.max(a.inicio ?? -Infinity, b.inicio ?? -Infinity), y = Math.min(a.fin ?? Infinity, b.fin ?? Infinity);
    return Number.isFinite(x) && Number.isFinite(y) ? Math.max(0, y - x) : 0;
  };
  const cand = P.flatMap((p, a) => F.map((t, b) => ({ a, b, s: solape(p, t) }))).filter((c) => c.s > 0).sort((x, y) => y.s - x.s || x.a - y.a || x.b - y.b);
  const usaP = new Set(), usaF = new Set(), pares = [];
  for (const c of cand) if (!usaP.has(c.a) && !usaF.has(c.b)) { usaP.add(c.a); usaF.add(c.b); pares.push([P[c.a], F[c.b]]); }
  P.forEach((p, i) => usaP.has(i) || pares.push([p, null]));
  F.forEach((t, i) => usaF.has(i) || pares.push([null, t]));
  if (!pares.length) pares.push([null, null]);
  pares.sort((a, b) => ini(a[1] || a[0] || { inicio: 0 }) - ini(b[1] || b[0] || { inicio: 0 }));
  return pares.map(([p, t]) => {
    const lado = (l) => ({ plan: p && !(l === "fin" && p.abierto) ? p[l] ?? null : null, fich: t ? t[l] ?? null : null, idFich: t ? (l === "inicio" ? t.idInicio : t.idFin) ?? null : null });
    return { inicio: lado("inicio"), fin: lado("fin") };
  });
}
/** Lo que se va a pagar con lo elegido hasta ahora. `min` es null (y `falta` dice por qué) mientras no se pueda validar. */
function ficRevEleccion(f) {
  const opciones = ficRevOpciones(f), g = (FIC.revElec || {})[`${f.worker_id}|${f.dia}`] || {};
  const varios = opciones.length > 1, algoFichado = (f.fichado || []).length > 0;
  // Solo se resta el descanso que pasa de los 20 min pagados por convenio (lo calcula el servidor).
  const pausa = Number(f.minPausaDescontada ?? f.minPausa ?? 0);
  let falta = null, ultimo = -1, suma = 0;
  const turnos = opciones.map((o, i) => {
    const e = (g.t || {})[i] || {}, n = varios ? ` del turno ${i + 1}` : "";
    // Sin tocar nada (regla de Uriel, como Skello): entrada, la más tardía de las dos; salida, la más
    // temprana. Igual que `horasRetribuidas` del servidor.
    const porDefecto = (l) => { const pl = o[l].plan, fi = o[l].fich; return pl == null || fi == null ? FIC_REV_DEFECTO : l === "inicio" ? (fi < pl ? "plan" : "fich") : (fi < pl ? "fich" : "plan"); };
    const elegir = (l) => { const x = e[l] || porDefecto(l), y = x === "fich" ? "plan" : "fich"; return o[l][x] != null ? x : o[l][y] != null ? y : null; };
    // Lo escrito a mano manda sobre los botones.
    const ei = e.iniMan != null ? "mano" : elegir("inicio"), ef = e.finMan != null ? "mano" : elegir("fin");
    const ini = ei === "mano" ? e.iniMan : ei ? o.inicio[ei] : null;
    let fin = ef === "mano" ? e.finMan : ef ? o.fin[ef] : null;
    if (ef === "mano" && ini != null && fin != null && fin <= ini) fin += 1440;   // salir a la 01:00 es el día siguiente
    // Un turno planificado que no fichó, cuando otro sí lo fichó: no se paga si no se dice.
    const fuera = e.fuera ?? (algoFichado && o.inicio.fich == null && o.fin.fich == null);
    let mal = false;
    if (!fuera) {
      if (ini == null || fin == null) falta ??= `Falta la hora de ${ini == null ? "entrada" : "salida"}${n}`;
      else if (fin <= ini && !(ei === "fich" && ef === "fich" && fin === ini)) falta ??= `La salida${n} es antes que la entrada`;
      else if (ini < ultimo) { mal = true; falta ??= `El turno ${i + 1} empieza antes de acabar el anterior`; }
      else { suma += fin - ini; ultimo = fin; }
    }
    return { o, i, ei, ef, ini, fin, fuera, mal };
  });
  const base = { turnos, varios, pausa, falta };
  // «No vino»: el día se valida a cero sin abrir ninguna ventana.
  if (g.novino) return { ...base, falta: null, min: 0, novino: true };
  // El «+»: un turno que ni estaba planificado ni se fichó. Va a mano y se suma.
  const dos = g.dos ? ficRevSegundo(g.dos, falta ? null : ultimo) : null;
  if (dos) return { ...base, dos, falta: falta || dos.falta || null, min: falta || dos.min == null ? null : Math.max(0, suma - pausa) + dos.min };
  return { ...base, min: falta ? null : Math.max(0, suma - pausa) };
}
/** El turno escrito a mano: sus horas y sus minutos, o qué le falta. Pasada la medianoche, día siguiente. */
function ficRevSegundo({ ini = null, fin = null } = {}, finPrimero = null) {
  if (ini == null || fin == null) return { ini, fin, min: null, falta: "Faltan las horas del segundo turno" };
  if (finPrimero == null) return { ini, fin, min: null, falta: "Falta la salida del primer turno" };
  if (ini < finPrimero) return { ini, fin, min: null, mal: true, falta: "El segundo turno empieza antes de acabar el primero" };
  const f2 = fin <= ini ? fin + 1440 : fin;
  return { ini, fin: f2, min: f2 - ini };
}
/** Guarda un cambio en el turno `i` de la jornada `k` («trabajador|día»). */
function ficRevPoner(k, i, cambio) {
  const e = ((FIC.revElec = FIC.revElec || {})[k] = { ...(FIC.revElec[k] || {}) });
  e.t = { ...(e.t || {}), [i]: { ...((e.t || {})[i] || {}), ...cambio } };
}
/** Tenía turno y no consta ningún fichaje: es cuando tiene sentido «No vino». */
const ficRevSinFichar = (f, el) => !!el && (f.plan || []).length > 0 && !(f.fichado || []).length;
/** «09:00–12:00 · 16:00–20:00»: lo que cuenta. */
const ficRevCuentan = (el) => [...el.turnos.filter((t) => !t.fuera && t.ini != null && t.fin != null), ...(el.dos?.min != null ? [el.dos] : [])].map((t) => `${ficHora(t.ini)}–${ficFin(t.fin)}`).join(" · ");
/** El motivo que queda escrito al validar algo distinto de lo propuesto. */
function ficRevNota(el) {
  if (el.novino) return "No vino: marcado en la revisión de fichajes.";
  const h = (lado, de, v) => `${lado} ${de === "plan" ? "del cuadrante" : de === "mano" ? "escrita a mano" : "fichada"} ${lado === "salida" ? ficFin(v) : ficHora(v)}`;
  const txt = el.turnos.map((t) => (el.varios ? `turno ${t.i + 1}: ` : "") + (t.fuera ? "no se cuenta" : `${h("entrada", t.ei, t.ini)}, ${h("salida", t.ef, t.fin)}`));
  return `Elegido en la revisión: ${txt.join("; ")}${el.dos ? `; ${el.varios ? "otro" : "segundo"} turno escrito a mano, de ${ficHora(el.dos.ini)} a ${ficFin(el.dos.fin)}` : ""}.`;
}

const ficRevTxtHora = (v, lado) => (v == null ? "--:--" : (lado === "fin" ? ficFin(v) : ficHora(v)).replace("24:00", "00:00"));
function ficRevInput(k, t, lado) {
  const v = lado === "inicio" ? t.ini : t.fin, aMano = (lado === "inicio" ? t.ei : t.ef) === "mano";
  return `<button type="button" class="rev-in ${aMano ? "mano" : ""} ${t.mal && lado === "inicio" ? "mal" : ""}" data-revhora="${k}|${lado}|${t.i}" aria-haspopup="listbox" aria-label="${lado === "inicio" ? "Entrada" : "Salida"} retribuida" title="Elegir la hora">${esc(ficRevTxtHora(v, lado))}</button>`;
}
function ficRevInput2(k, lado, v, mal) {
  return `<button type="button" class="rev-in mano ${mal ? "mal" : ""}" data-revhora2="${k}|${lado}" aria-haspopup="listbox" aria-label="${lado === "inicio" ? "Entrada" : "Salida"} del segundo turno">${esc(ficRevTxtHora(v, lado))}</button>`;
}
/** Entrada y salida como botones, un renglón por turno: la elegida, marcada. `origen` es "plan" o "fich". */
function ficRevBotones(f, el, origen) {
  const k = `${f.worker_id}|${esc(f.dia)}`;
  // Tenía turno y no fichó nada: el botón «No vino» (valida el día a cero).
  if (origen === "fich" && ficRevSinFichar(f, el)) {
    return el.novino
      ? `<button type="button" class="rev-nv on" data-revnovino="${k}" title="Deshacer">No vino <i>×</i></button>`
      : `<button type="button" class="rev-nv" data-revnovino="${k}" title="No vino: el día cuenta 0">No vino</button>`;
  }
  if (origen === "plan" && !(f.plan || []).length) return `<span class="rev-linea mut">Sin turno</span>`;
  return el.turnos.map((t) => {
    if (t.o.inicio[origen] == null && t.o.fin[origen] == null) return `<span class="rev-linea mut">${origen === "plan" ? "Sin turno" : "Sin fichar"}</span>`;
    const b = (lado) => {
      const v = t.o[lado][origen];
      if (v == null) return `<span class="rev-h vacia">${origen === "fich" ? "falta" : lado === "fin" ? "cierre" : "—"}</span>`;
      const on = !t.fuera && (lado === "inicio" ? t.ei : t.ef) === origen;
      const p = t.o[lado].plan, raro = origen === "fich" && p != null && Math.abs(v - p) > 5;
      const btn = `<button type="button" class="rev-h ${on ? "on" : ""} ${raro ? "raro" : ""}" data-revh="${k}|${lado}|${origen}|${t.i}" aria-pressed="${on}" title="${lado === "inicio" ? "Entrada" : "Salida"} ${origen === "plan" ? "planificada" : "fichada"}">${esc(lado === "fin" ? ficFin(v) : ficHora(v))}</button>`;
      // La fichada lleva una crucecita para anular ese fichaje (con motivo; nunca se borra).
      const id = origen === "fich" ? t.o[lado].idFich : null;
      return id ? `<span class="rev-hx">${btn}<button type="button" class="rev-x" data-revanul="${id}" data-revlado="${lado}" title="Anular este fichaje" aria-label="Anular ${lado === "inicio" ? "la entrada" : "la salida"} fichada">×</button></span>` : btn;
    };
    return `<span class="rev-tramo">${b("inicio")}<i>–</i>${b("fin")}</span>`;
  }).join("");
}
/** «Retribuido»: un renglón por turno. Con varios, cada uno se puede dejar fuera; con uno, el «+» añade otro. */
function ficRevRetribuido(f, el) {
  const k = `${f.worker_id}|${esc(f.dia)}`, d = el.dos;
  const mas = d || el.varios ? "" : `<button type="button" class="rev-mas" data-revmas="${k}" title="Añadir un segundo turno (partido)" aria-label="Añadir un segundo turno">+</button>`;
  return el.turnos.map((t) => t.fuera
    ? `<span class="rev-linea"><span class="rev-fuera">No cuenta</span><button type="button" class="rev-mas" data-revfuera="${k}|${t.i}|0" title="Contar este turno" aria-label="Contar este turno">+</button></span>`
    : `<span class="rev-linea"><span class="rev-tramo rev-ret">${ficRevInput(k, t, "inicio")}<i>–</i>${ficRevInput(k, t, "fin")}</span>${el.varios ? `<button type="button" class="rev-mas" data-revfuera="${k}|${t.i}|1" title="No contar este turno" aria-label="No contar este turno">×</button>` : mas}</span>`).join("")
    + (d ? `<span class="rev-linea"><span class="rev-tramo rev-ret">${ficRevInput2(k, "inicio", d.ini, d.mal)}<i>–</i>${ficRevInput2(k, "fin", d.fin, false)}</span><button type="button" class="rev-mas" data-revmenos="${k}" title="Quitar el segundo turno" aria-label="Quitar el segundo turno">×</button></span>` : "");
}


/* EL SELECTOR DE HORAS (24 dic 2026, Uriel): cada 15 minutos, abierto sobre la hora que hay, con las más cercanas por arriba
 * y por abajo. La planificada y la fichada salen con su minuto exacto. */
const REV_PASO = 15, REV_LADO_MIN = 6 * 60;
/** Las horas que se ofrecen alrededor de `ref`: cada cuarto y las exactas, entre `min` y `max`. En minutos y en orden. */
function ficRevHoras({ ref, exactas = [], min = 0, max = 1439 }) {
  const v = new Set(exactas.filter((x) => x != null && x >= min && x <= max));
  for (let m = Math.ceil((ref - REV_LADO_MIN) / REV_PASO) * REV_PASO; m <= ref + REV_LADO_MIN; m += REV_PASO) if (m >= min && m <= max) v.add(m);
  return [...v].sort((a, b) => a - b);
}
function ficRevMenuHoras(ancla, { valor, plan, fich, ref, min, max, lado, alElegir }) {
  document.getElementById("revHoras")?.cerrar();
  const centro = Math.min(max, Math.max(min, ref)), horas = ficRevHoras({ ref: centro, exactas: [valor, plan, fich], min, max });
  const caja = document.createElement("div");
  caja.id = "revHoras"; caja.className = "rev-horas";
  caja.innerHTML = `<div class="rev-horas-l" role="listbox" aria-label="${lado === "inicio" ? "Entrada" : "Salida"}">${horas.map((h) => `<button type="button" role="option" data-v="${h}" aria-selected="${h === valor}" class="${h === valor ? "on" : ""} ${h === fich ? "es-fich" : h === plan ? "es-plan" : ""}"><b>${esc(ficRevTxtHora(h, lado))}</b>${h === fich ? "<small>fichada</small>" : h === plan ? "<small>planificada</small>" : ""}</button>`).join("")}</div>
    <input inputmode="numeric" maxlength="5" placeholder="Otra hora" aria-label="Escribir otra hora">`;
  document.body.append(caja);
  const l = caja.firstElementChild, r = ancla.getBoundingClientRect();
  const cerca = [...l.children].reduce((a, b) => (!a || Math.abs(b.dataset.v - centro) < Math.abs(a.dataset.v - centro) ? b : a), null);
  // La hora de ahora queda encima de donde se ha tocado, y la lista sigue por arriba y por abajo.
  caja.style.left = Math.max(8, Math.min(innerWidth - caja.offsetWidth - 8, r.left + r.width / 2 - caja.offsetWidth / 2)) + "px";
  caja.style.top = Math.max(8, Math.min(innerHeight - caja.offsetHeight - 8, r.top + r.height / 2 - l.offsetHeight / 2)) + "px";
  if (cerca) { l.scrollTop = cerca.offsetTop - l.offsetHeight / 2 + cerca.offsetHeight / 2; cerca.focus({ preventScroll: true }); }
  const otra = caja.lastElementChild;
  const elegir = (v) => { caja.cerrar(); alElegir(v); };
  // Tocar fuera cierra; si se había escrito una hora, vale. Al desplazar la página o abrirse el teclado del móvil
  // también se cierra, pero NUNCA mientras se está escribiendo.
  const fuera = (e) => { if (caja.contains(e.target)) return; if (otra.value.trim()) otra.onchange(); else caja.cerrar(); };
  const mover = (e) => { if ((e.type === "resize" || !caja.contains(e.target)) && document.activeElement !== otra) caja.cerrar(); };
  caja.cerrar = () => {
    otra.onchange = null;
    document.removeEventListener("pointerdown", fuera, true); document.removeEventListener("scroll", mover, true); removeEventListener("resize", mover); caja.remove();
  };
  document.addEventListener("pointerdown", fuera, true); document.addEventListener("scroll", mover, true); addEventListener("resize", mover);
  l.onclick = (e) => { const b = e.target.closest("[data-v]"); if (b) elegir(Number(b.dataset.v)); };
  otra.onchange = () => {
    const v = ficRevLeerHora(otra.value); if (v == null) return;
    if (Number.isNaN(v)) { otra.value = ""; return toast("Esa hora no existe."); }
    elegir(v < min && v + 1440 <= max ? v + 1440 : v);
  };
  caja.onkeydown = (e) => {
    if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); return caja.cerrar(); }
    const paso = e.key === "ArrowDown" ? "nextElementSibling" : e.key === "ArrowUp" ? "previousElementSibling" : null;
    if (paso && e.target.dataset.v) { e.preventDefault(); e.target[paso]?.focus(); }
  };
}
/** Abre el selector de un turno. Elegir la fichada o la planificada es lo mismo que tocar su botón. */
function ficRevElegirHora(ancla, f, i, lado, alCambiar) {
  const k = `${f.worker_id}|${f.dia}`, t = ficRevEleccion(f).turnos[i], fin = lado === "fin", o = t.o[lado], valor = fin ? t.fin : t.ini;
  const ref = valor ?? o.plan ?? o.fich ?? (fin ? (t.ini ?? 720) + 240 : t.fin != null ? t.fin - 240 : 720);
  ficRevMenuHoras(ancla, { valor, plan: o.plan, fich: o.fich, ref, lado, min: fin && t.ini != null ? t.ini + 1 : 0, max: fin ? (t.ini ?? 0) + 1439 : 1439,
    alElegir: (v) => {
      const de = v === o.fich ? "fich" : v === o.plan ? "plan" : null, mano = fin ? "finMan" : "iniMan";
      ficRevPoner(k, i, de ? { [lado]: de, [mano]: null } : { [mano]: v % 1440 }); alCambiar();
    } });
}
/** Lo mismo para el turno añadido con «+». Puesta la entrada, se abre sola la salida. */
function ficRevElegirHora2(caja, f, lado, alCambiar) {
  const k = `${f.worker_id}|${f.dia}`, el = ficRevEleccion(f), d = el.dos || {}, fin = lado === "fin";
  const ancla = [...caja.querySelectorAll("[data-revhora2]")].find((x) => x.offsetWidth && x.dataset.revhora2 === `${k}|${lado}`); if (!ancla) return;
  const ultimo = Math.max(0, ...el.turnos.filter((t) => !t.fuera && t.fin != null).map((t) => t.fin));
  ficRevMenuHoras(ancla, { valor: fin ? d.fin : d.ini, lado, ref: fin ? d.fin ?? (d.ini ?? ultimo) + 240 : d.ini ?? Math.min(1425, ultimo + 60),
    min: fin ? (d.ini ?? ultimo) + 1 : Math.min(1425, ultimo), max: fin ? (d.ini ?? 0) + 1439 : 1439,
    alElegir: (v) => {
      FIC.revElec[k] = { ...(FIC.revElec[k] || {}), dos: { ...((FIC.revElec[k] || {}).dos || {}), [fin ? "fin" : "ini"]: v % 1440 } };
      alCambiar();
      if (!fin && FIC.revElec[k].dos.fin == null) ficRevElegirHora2(caja, f, "fin", alCambiar);
    } });
}

/* REDIBUJAR SIN QUE SE MUEVA NADA: se compara lo que hay con lo nuevo y solo se cambia lo distinto. Antes, tocar una hora
 * rehacía la pantalla entera y daba un salto. */
function ficCambiarSolo(cont, html) {
  const t = document.createElement("template"); t.innerHTML = html;
  const igualar = (a, b) => {
    const A = [...a.childNodes], B = [...b.childNodes];
    if (A.length !== B.length) return a.replaceChildren(...B);
    A.forEach((x, i) => {
      const y = B[i];
      if (x.nodeType !== y.nodeType || x.nodeName !== y.nodeName) return x.replaceWith(y);
      if (x.nodeType !== 1) { if (x.data !== y.data) x.data = y.data; return; }
      if (!x.isEqualNode(y)) {
        for (const { name } of [...x.attributes]) if (!y.hasAttribute(name)) x.removeAttribute(name);
        for (const { name, value } of y.attributes) if (x.getAttribute(name) !== value) x.setAttribute(name, value);
        igualar(x, y);
      }
      if (x.nodeName === "INPUT" && x.value !== y.value) x.value = y.value;
    });
  };
  igualar(cont, t.content);
}

/* «VALIDAR TODAS»: valida lo que se ESTÁ VIENDO, con las horas elegidas en cada línea. Antes mandaba la propuesta del
 * programa y lo elegido en pantalla se perdía (24 dic 2026). Lo que no se sabe (no fichó, falta una hora, un hueco de más
 * de una hora) se queda fuera hasta que alguien lo elija en su línea. */
const ficRevTocada = (f) => { const g = (FIC.revElec || {})[`${f.worker_id}|${f.dia}`]; return !!g && (g.novino || !!g.dos || Object.keys(g.t || {}).length > 0); };
function ficRevParaTodas(filas) {
  const van = [], quedan = [];
  for (const f of filas) {
    if (f.estado === "validada") continue;
    // HOY también: quien ya ha acabado entra; quien está dentro o tiene un turno por hacer, no (24 dic 2026, Uriel).
    const hoy = f.estado === "abierta";
    const el = ficRevEleccion(f), hueco = Number(f.minPlanificado || 0) - (el.min ?? 0) > 60;
    const por = el.min == null ? el.falta : ficRevTocada(f) ? null
      : !(f.fichado || []).length ? (hoy ? "aún no ha fichado" : "no fichó")
      : hoy && f.fichado.some((t) => t.inicio == null || t.fin == null) ? "aún no ha fichado la salida"
      : hoy && el.turnos.some((t) => t.o.inicio.plan != null && t.o.inicio.fich == null && t.o.fin.fich == null) ? "le queda un turno"
      : !hoy && !f.unClic ? f.motivoUnClic || "falta una hora" : hueco ? `solo ${ficHoras(el.min)} de ${ficHoras(f.minPlanificado)}` : null;
    if (por) quedan.push({ f, por }); else van.push({ f, el });
  }
  return { van, quedan };
}
async function ficValidarTodas(filas, { modo = "dia" } = {}) {
  const { van, quedan } = ficRevParaTodas(filas);
  if (FIC.lote || !(van.length + quedan.length)) return;
  const quien = (f) => (modo === "dia" ? f.nombre : fechaCorta(f.dia) || f.dia);
  const linea = (a, b, c = "") => `<span class="rev-lote-l ${c}"><span>${esc(a)}</span><b>${esc(b)}</b></span>`;
  const ok = await confirmModal(`${van.length ? "" : "Ninguna se puede validar todavía: elige antes sus horas en «Retribuido» o pulsa «No vino»."}<span class="rev-lote">${van.map(({ f, el }) => linea(quien(f), el.novino ? "No vino" : ficHoras(el.min))).join("")}</span>${quedan.length
    ? `<span class="rev-lote-t">Se quedan por decidir</span><span class="rev-lote">${quedan.map(({ f, por }) => linea(quien(f), por, "mut")).join("")}</span>` : ""}`,
  { ok: van.length ? `Validar ${van.length}` : "Entendido", html: true });
  if (!ok || !van.length) return;
  FIC.lote = true;
  const btn = document.getElementById("ficLoteSel"), fallos = [];
  let n = 0;
  for (const { f, el } of van) {
    if (btn) { btn.disabled = true; btn.textContent = `Validando ${n + fallos.length + 1} de ${van.length}…`; }
    // Los minutos van SIEMPRE: si mientras tanto entró otro fichaje, el servidor no los acepta sin motivo y se queda pendiente.
    const cuerpo = { local: FIC.local, worker_id: Number(f.worker_id), dia: f.dia, minutos: el.min, aceptar_incidencias: true };
    if (el.dos || el.min !== Number(f.minRetribuido ?? f.minEfectivo)) cuerpo.nota = ficRevNota(el);
    try {
      const r = await apiSend("POST", "/api/fichajes/validar", cuerpo);
      if (Number(r?.minutos) !== el.min) throw new Error("se guardó otra cifra: revísala");
      n++; if (FIC.revElec) delete FIC.revElec[`${f.worker_id}|${f.dia}`];
    } catch (e) {
      if (e.message === "noauth") { FIC.lote = false; return; }
      fallos.push(`${quien(f)}: ${e.message}`);
    }
  }
  FIC.lote = false;
  toast(fallos.length ? `${n} validadas. Sin validar → ${fallos.join(" · ")}` : `${n} ${n === 1 ? "jornada validada" : "jornadas validadas"} ✅`);
  ficPintarRevision({ callada: true });
}
