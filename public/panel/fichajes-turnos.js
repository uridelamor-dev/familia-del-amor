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

function ficRevInput(k, t, lado) {
  const v = lado === "inicio" ? t.ini : t.fin, aMano = (lado === "inicio" ? t.ei : t.ef) === "mano";
  const val = v == null ? "" : (lado === "fin" ? ficFin(v) : ficHora(v)).replace("24:00", "00:00");
  return `<input type="text" inputmode="numeric" maxlength="5" placeholder="--:--" class="rev-in ${aMano ? "mano" : ""} ${t.mal && lado === "inicio" ? "mal" : ""}" value="${esc(val)}" data-revin="${k}|${lado}|${t.i}" aria-label="${lado === "inicio" ? "Entrada" : "Salida"} retribuida">`;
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

/* Validar a una persona y ponerse a escribir en la siguiente: cuando llega la respuesta la tabla se redibuja, y lo que
 * se estaba escribiendo se perdía. Se guarda antes de redibujar y se repone después, con el cursor donde estaba. */
function ficRevGuardarEscritura(cont) {
  const a = document.activeElement;
  if (!a || !cont.contains(a) || a.dataset.hecho) return () => {};
  const at = ["data-revin", "data-revin2"].find((x) => a.hasAttribute(x));
  if (!at) return () => {};
  const id = a.getAttribute(at), v = a.value, tocado = v !== a.defaultValue, i = a.selectionStart, f = a.selectionEnd;
  return () => {
    const n = [...cont.querySelectorAll(`[${at}]`)].find((x) => x.getAttribute(at) === id);
    if (!n) return;
    if (tocado) {
      n.value = v;
      // El navegador no avisa del cambio en un campo repuesto: se avisa al salir de él.
      n.addEventListener("blur", () => { if (n.isConnected && !n.dataset.hecho && n.value !== n.defaultValue) n.dispatchEvent(new Event("change", { bubbles: true })); }, { once: true });
    }
    n.focus({ preventScroll: true });
    try { n.setSelectionRange(i, f); } catch { /* da igual */ }
  };
}
/* Escribir la hora y pulsar «Validar» de una: al salir del campo la tabla se redibuja con el botón a medio pulsar y el
 * clic se perdía. Si el dedo se levanta sobre el mismo «Validar» ya redibujado, cuenta. */
function ficRevPulsar(cont) {
  const boton = (e) => e.target.closest?.("[data-revok]");
  cont.onpointerdown = (e) => { FIC.revPulsa = boton(e); };
  cont.onpointerup = (e) => {
    const a = FIC.revPulsa, b = boton(e); FIC.revPulsa = null;
    if (a && b && a !== b && !a.isConnected && a.getAttribute("data-revok") === b.getAttribute("data-revok")) b.click();
  };
}
