"use strict";
/* Horarios · el cuadrante táctil (tablet y ordenador).
 *
 * Es la pantalla que se diseñó con dirección: una sola tabla con Mañana y Tarde, una fila por
 * puesto, y abajo la bandeja con el tipo de turno y el equipo. Se toca un nombre y luego las
 * casillas donde trabaja; otra vez la misma casilla, se quita.
 *
 * Lo que NO cambia:
 *  - No hay endpoints nuevos para poner turnos: se crean y se borran con los de siempre
 *    (POST/DELETE /api/horarios/asignacion), con las mismas validaciones del servidor.
 *  - Publicar, copiar, plantillas, PDF, versiones… son los mismos botones (`data-act`) de la
 *    pantalla anterior, que sigue entera en «Vista clásica» (Más ▾).
 *  - Una semana publicada se ve igual pero no se toca: se cambia con «Cambiar horario».
 *  - En el móvil se sigue enseñando la lista de días de siempre.
 *
 * Se engancha envolviendo renderHorarios() de app.js, que es una función global.
 */
(function () {
  if (typeof renderHorarios !== "function") return;

  const PASO = 15;                                   // la línea del tiempo salta de 15 en 15 min
  let clasica = false;
  try { clasica = localStorage.getItem("hor_vista_clasica") === "1"; } catch { /* sin almacenamiento */ }

  const P = window.HOR_CUADRANTE = {
    sel: null,              // id de la persona elegida, "__goma" o null
    tipo: "turno",          // turno | partido | refuerzo
    refuerzo: [13 * 60, 16 * 60],
    partido: [[12 * 60, 16 * 60], [20 * 60, 24 * 60]],
    pila: [],               // deshacer: cada entrada es una lista de operaciones inversas
    idNuevo: new Map(),     // id antiguo → id nuevo, cuando deshacer vuelve a crear un turno
    extra: null, extraLocal: "",   // capacidades + necesidades del local
    mirar: null,            // persona que se está mirando (mantener pulsado)
    ocupado: false,
    aviso: "", avisoTipo: "",
    empujon: false,         // «elige primero un nombre»
    prop: null,             // propuesta de «Rellenar huecos»: turnos aún no guardados
    propInfo: null,
    verAvisos: false,
  };

  // ── Cuándo se pinta ──────────────────────────────────────────────────────
  const activo = () => !clasica && typeof CURRENT !== "undefined" && CURRENT === "horarios" && HOR && HOR.local
    && HOR.periodo === "semana" && HOR.vista === "areas";
  const editable = () => horEditable();

  const base = renderHorarios;
  window.renderHorarios = function () {
    if (!activo()) {
      if (P.sel) P.sel = null;
      let html = base.apply(this, arguments);
      // Desde la vista clásica se vuelve al cuadrante con un botón a la vista.
      if (clasica && HOR.periodo === "semana") html = html.replace('<div style="flex:1"></div>',
        '<div style="flex:1"></div><button class="btn sm primary" data-hc="tactil">Cuadrante táctil</button>');
      return html;
    }
    cargarExtra();
    return pantalla();
  };

  // Los avisos llegan después de pintar: app.js los mete en #horAvisos con horAvisosHtml().
  if (typeof horAvisosHtml === "function") {
    const avisos = horAvisosHtml;
    window.horAvisosHtml = function (j) { return activo() ? avisosHtml(j) : avisos.apply(this, arguments); };
  }

  // ── Datos ─────────────────────────────────────────────────────────────────
  const tramosTurno = () => (HOR.tramos || []).filter((t) => String(t.tipo || "turno") !== "descanso");
  const nombre = (w) => w?.nombre || w?.username || "—";
  const persona = (id) => (HOR.equipo || []).find((w) => String(w.id) === String(id));
  const balance = (id) => (HOR.operativa?.personas || []).find((p) => String(p.worker_id) === String(id));
  const esTurno = (a) => (a.tipo || "turno") === "turno";
  const turnosDe = (id) => (HOR.asignaciones || []).filter((a) => String(a.worker_id) === String(id) && esTurno(a));
  const ausente = (id, dia) => (HOR.ausencias || []).find((a) => String(a.worker_id) === String(id) && a.desde <= dia && a.hasta >= dia);
  const horas = (min) => { const h = Math.floor(min / 60), m = Math.round(min % 60); return m ? `${h} h ${m} min` : `${h} h`; };
  const decH = (min) => String(Math.round(min / 6) / 10).replace(".", ",");
  const hhmm = (min) => { const n = ((Math.round(min) % 1440) + 1440) % 1440; return `${Math.floor(n / 60)}:${String(n % 60).padStart(2, "0")}`; };
  const hFin = (min) => (min % 1440 === 0 && min > 0 ? "00:00" : hhmm(min));
  const corto = (min, fin) => { if (fin && min > 0 && min % 1440 === 0) return "00"; const n = ((min % 1440) + 1440) % 1440, h = Math.floor(n / 60), m = n % 60; return m ? `${h}:${String(m).padStart(2, "0")}` : String(h); };
  const segTxt = (segs) => segs.map(([f, e]) => `${corto(f)}–${corto(e, true)}`).join(" + ");
  const franja = (f, e) => `${hhmm(f)} a ${hFin(e)}`;
  const diaCorto = (dia) => { const i = (HOR.dias || []).indexOf(dia); return i >= 0 ? WD[i].toLowerCase() : dia; };
  const localCorto = () => String(HOR.local || "").split(" - ").pop();

  // Cada persona, su color: el mismo siempre (por su id), para reconocerla de un vistazo.
  const TONOS = [18, 212, 140, 295, 45, 230, 345, 175, 30, 85, 260, 0, 120, 320];
  const tonoPersona = (id) => {
    const n = Math.abs(Number(id) || String(id).split("").reduce((s, c) => s + c.charCodeAt(0), 0));
    return TONOS[n % TONOS.length];
  };

  function puede(workerId, areaId) {
    const c = P.extra?.caps;
    if (!c) return true;
    const w = (c.data || []).find((x) => String(x.id) === String(workerId));
    if (!w || !w.configurado) return true;           // sin configurar = puede todo, como el generador
    return (w.areas || []).map(String).includes(String(areaId));
  }

  // Capacidades (quién hace qué) y necesidades (cuánta gente hace falta) del local: una vez
  // por local. Las necesidades salen de /plantilla, la misma lectura que usa Configuración.
  async function cargarExtra() {
    if (P.extraLocal === HOR.local || P.cargando) return;
    P.cargando = true;
    const local = HOR.local;
    try {
      const [caps, pl] = await Promise.all([
        apiRaw(`/api/horarios/capacidades?local=${encodeURIComponent(local)}`).catch(() => null),
        apiRaw(`/api/horarios/plantilla?local=${encodeURIComponent(local)}`).catch(() => null),
      ]);
      if (HOR.local !== local) return;
      P.extra = { caps, necesidades: pl?.necesidades || [] };
      P.extraLocal = local;
      if (activo()) pintar();
    } finally { P.cargando = false; }
  }

  // Rango de la línea del tiempo: de la primera hora de apertura al cierre del último turno.
  function rango() {
    const t = tramosTurno();
    if (!t.length) return [8 * 60, 24 * 60];
    const lo = Math.floor(Math.min(...t.map((x) => +x.inicio_min)) / 60) * 60;
    const hi = Math.ceil(Math.max(...t.map((x) => +x.fin_min)) / 60) * 60;
    return [Math.max(0, lo), Math.min(30 * 60, Math.max(hi, lo + 60))];
  }

  // El tramo donde cae un trozo de horario: el que más se solapa con él.
  function tramoDe([f, e], preferido) {
    if (preferido && +preferido.inicio_min < e && f < +preferido.fin_min) return preferido;
    let mejor = null, max = -1;
    for (const t of tramosTurno()) {
      const s = Math.min(e, +t.fin_min) - Math.max(f, +t.inicio_min);
      if (s > max) { max = s; mejor = t; }
    }
    return mejor;
  }

  // Los turnos que se cuentan: los guardados y, si hay propuesta, también los propuestos
  // (así «falta» baja al proponer, como en el diseño).
  const todos = () => (HOR.asignaciones || []).filter(esTurno).concat((P.prop || []).map((a) => ({ ...a, _prop: true })));

  // Gente que cubre TODA la franja: el mínimo a lo largo de ella. Es lo mismo que hace el
  // servidor (coberturaFranja en conflictos.js): un refuerzo de dos horas no cubre la tarde.
  function cubren(lista, ini, fin) {
    const pts = new Set([ini, fin]);
    for (const a of lista) {
      if (+a.inicio_min > ini && +a.inicio_min < fin) pts.add(+a.inicio_min);
      if (+a.fin_min > ini && +a.fin_min < fin) pts.add(+a.fin_min);
    }
    const s = [...pts].sort((x, y) => x - y);
    let min = Infinity;
    for (let i = 0; i < s.length - 1; i++) {
      const c = lista.filter((a) => +a.inicio_min <= s[i] && +a.fin_min >= s[i + 1]).length;
      min = Math.min(min, c);
    }
    return min === Infinity ? 0 : min;
  }

  // Lo que falta en cada casilla: { t: personas, r: refuerzos, refs: [...pendientes] }.
  // Se calcula aquí, al momento, con las mismas reglas del servidor: así sale también en una
  // semana todavía vacía y cambia en cuanto se toca una casilla.
  function faltas() {
    const out = new Map();
    const nec = P.extra?.necesidades || [];
    const dias = HOR.dias || [];
    const lista = todos();
    for (const n of nec) {
      const dia = dias[Number(n.dow)];
      if (!dia || !(Number(n.minimo) > 0)) continue;
      const esRef = Number(n.duracion_min) > 0;
      const aqui = lista.filter((a) => a.dia === dia && String(a.area_id) === String(n.area_id));
      let tramoId, hay;
      if (esRef) {
        const ini = +n.ventana_inicio_min, dur = +n.duracion_min;
        tramoId = tramoDe([ini, ini + dur])?.id;
        hay = aqui.filter((a) => (+a.fin_min - +a.inicio_min) === dur && +a.inicio_min >= ini && +a.fin_min <= +n.ventana_fin_min).length;
      } else {
        const t = tramosTurno().find((x) => String(x.id) === String(n.tramo_id));
        if (!t) continue;
        tramoId = t.id;
        hay = cubren(aqui, +t.inicio_min, +t.fin_min);
      }
      const k = `${dia}|${tramoId}|${n.area_id}`;
      const o = out.get(k) || { t: 0, r: 0, refs: [], hayNec: true };
      const falta = Math.max(0, Number(n.minimo) - hay);
      if (esRef) { o.r += falta; if (falta) o.refs.push({ ini: +n.ventana_inicio_min, dur: +n.duracion_min, fin: +n.ventana_fin_min }); }
      else o.t += falta;
      out.set(k, o);
    }
    return out;
  }

  // Minutos de cada persona esta semana (guardado + propuesto).
  function minutosDe(id) {
    const b = balance(id);
    const prop = (P.prop || []).filter((a) => String(a.worker_id) === String(id)).reduce((s, a) => s + (+a.fin_min - +a.inicio_min), 0);
    return (b?.minutos || 0) + prop;
  }
  function contratoMin(id) {
    const b = balance(id);
    const h = (b?.horas_contrato || []).map(Number).filter((x) => x > 0);
    return h.length ? Math.max(...h) * 60 : null;
  }

  // ── La pantalla ──────────────────────────────────────────────────────────
  function pantalla() {
    const ed = editable();
    const d = HOR.dias || [];
    const nT = (HOR.asignaciones || []).length;
    const est = !HOR.semana || !nT ? "" : HOR.semana.estado === "borrador"
      ? `<span class="hc-estado" title="Versión ${HOR.semana.version}">Borrador</span>`
      : `<span class="hc-estado ok" title="Versión ${HOR.semana.version}">${HOR.semana.estado === "cerrado" ? "Cerrado" : "Publicado"}</span>`;
    const minSemana = (HOR.asignaciones || []).filter(esTurno).reduce((s, a) => s + (+a.fin_min - +a.inicio_min), 0);
    const etiqueta = d.length ? rangoFechas(d[0], d[6]) : "";

    const cab = `<div class="hc-cab">
      <h1 class="hc-tit">Horarios<span class="hc-tit-l"> · ${esc(localCorto())}</span></h1>
      <div class="hc-sem">
        <button type="button" class="hc-b hc-cuad" data-act="hor-prev" aria-label="Semana anterior">‹</button>
        <button type="button" class="hc-semtxt" data-act="hor-hoy" title="Ir a esta semana">${esc(etiqueta)}</button>
        <button type="button" class="hc-b hc-cuad" data-act="hor-next" aria-label="Semana siguiente">›</button>
        ${est}
      </div>
      <div class="hc-coste"><span>Horas de la semana</span><b class="tnum">${esc(decH(minSemana))} h</b></div>
      <div class="hc-acc">
      <button type="button" class="hc-b" data-act="hor-config">Ajustes</button>
      ${ed ? `<button type="button" class="hc-b hc-rellenar" data-hc="rellenar" ${P.ocupado ? "disabled" : ""}>${P.prop ? "Otra propuesta" : "Rellenar huecos"}</button>` : ""}
      ${menuMas(ed)}
      ${ed ? `<button type="button" class="hc-b hc-pub" data-act="hor-publicar" ${nT ? "" : "disabled"}>Publicar</button>`
        : `<button type="button" class="hc-b hc-pub" data-act="hor-nueva-version">Cambiar horario</button>`}
    </div></div>`;

    return `<div class="hc ${P.sel ? "hc-con-sel" : ""}">${cab}${franjaEstado()}${rejilla()}
      <div id="horAvisos">${avisosHtml(HOR.conflictos)}</div>
      ${fueraDeRejilla()}
      ${ed ? `<div class="hc-bandeja" id="hcBandeja">${bandeja()}</div>` : ""}
      <div class="hc-movil">${typeof horListaDias === "function" ? horListaDias() : ""}</div></div>`;
  }

  function rangoFechas(a, b) {
    const f = (s) => Number(s.slice(-2));
    const mes = (s) => new Date(s + "T12:00:00Z").toLocaleDateString("es-ES", { month: "short", timeZone: "UTC" }).replace(".", "");
    return a.slice(0, 7) === b.slice(0, 7) ? `${f(a)} – ${f(b)} ${mes(b)}` : `${f(a)} ${mes(a)} – ${f(b)} ${mes(b)}`;
  }

  function menuMas(ed) {
    const it = (label, hint, attrs, cls = "") => `<button type="button" class="hc-mi ${cls}" ${attrs}><b>${esc(label)}</b><span>${esc(hint)}</span></button>`;
    const hayTurnos = (HOR.asignaciones || []).some(esTurno);
    const pdfOk = (HOR.asignaciones || []).length && HOR.semana;
    const items = ed ? [
      it("Semana tipo", "Aplicar la guardada o guardar esta como base", 'data-act="hor-plantillas"'),
      it("Copiar otra semana", "Trae los turnos de una semana anterior", 'data-act="hor-copiar"'),
      it("Proponer la semana entera", "El generador hace un borrador desde cero", 'data-act="hor-generar"'),
      it("Imprimir o PDF", "Para colgar en el tablón", `data-act="hor-pdf" ${pdfOk ? "" : "disabled"}`),
      it("Ver por persona", "Una fila por persona, con sus horas", 'data-act="hor-vista" data-v="personas"'),
      it("Ver un día o el mes", "Otras vistas del calendario", 'data-act="hor-periodo" data-periodo="mes"'),
      it("Vista clásica", "La pantalla de antes, con todo", 'data-hc="clasica"'),
      hayTurnos ? it("Vaciar la semana", "Quita todos los turnos", 'data-act="hor-vaciar"', "peligro") : "",
    ] : [
      it("Versiones", "Lo que se publicó y cuándo", 'data-act="hor-historico"'),
      it("Imprimir o PDF", "Para colgar en el tablón", `data-act="hor-pdf" ${pdfOk ? "" : "disabled"}`),
      HOR.semana?.estado !== "cerrado" ? it("Mandar al grupo", "El horario por WhatsApp", 'data-act="hor-wa"') : "",
      it("Ver por persona", "Una fila por persona, con sus horas", 'data-act="hor-vista" data-v="personas"'),
      it("Vista clásica", "La pantalla de antes, con todo", 'data-hc="clasica"'),
    ];
    return `<details class="hor-menu hc-mas"><summary class="hc-b">Más ▾</summary><div class="hc-menu">${items.join("")}</div></details>`;
  }

  // La franja de arriba: dice siempre qué está pasando.
  function franjaEstado() {
    const ed = editable();
    let txt, cls = "", botones = "";
    const sel = P.sel && P.sel !== "__goma" ? P.sel : null;
    if (P.mirar) {
      const dias = new Set(turnosDe(P.mirar).map((a) => a.dia));
      const libres = (HOR.dias || []).filter((x) => !dias.has(x)).map(diaCorto);
      const nAv = avisosLista().filter((c) => String(c.worker_id) === String(P.mirar)).length;
      txt = `${nombre(persona(P.mirar))} · ${horas(minutosDe(P.mirar))} · ${libres.length ? "libra " + libres.join(", ") : "sin días libres"}${nAv ? ` · ${nAv} ${nAv === 1 ? "aviso" : "avisos"}` : ""}`;
      cls = "mira";
    } else if (P.ocupado && P.aviso) { txt = P.aviso; cls = "on"; }
    else if (P.aviso) { txt = P.aviso; cls = P.avisoTipo || "ok"; }
    else if (P.prop) {
      const nr = P.prop.filter((a) => !a.tramo_id && tramoDe([+a.inicio_min, +a.fin_min]) && (+a.fin_min - +a.inicio_min) < 6 * 60).length;
      const nc = P.prop.length - nr;
      let quedan = 0; for (const o of faltas().values()) quedan += o.t + o.r;
      txt = `Propuesta: ${nc} ${nc === 1 ? "turno" : "turnos"}${nr ? ` y ${nr} ${nr === 1 ? "refuerzo" : "refuerzos"}` : ""} (borde discontinuo). Toca un nombre para fijarlo; «Otra propuesta» cambia el resto.`
        + (quedan ? ` Quedan ${quedan} ${quedan === 1 ? "hueco" : "huecos"}: no hay más gente disponible sin pasar de horas o romper descansos.` : " Todo cubierto.");
      cls = "on";
      botones = `<button type="button" class="hc-fb" data-hc="prop-descartar">Descartar</button>
        <button type="button" class="hc-fb hc-fb-main" data-hc="prop-aceptar" ${P.prop.length ? "" : "disabled"}>Aceptar propuesta</button>`;
    } else if (!ed) {
      txt = "Este horario está publicado: es lo que vio el equipo. Para cambiarlo, «Cambiar horario» crea una versión nueva.";
    } else if (P.empujon) { txt = "Elige primero un nombre en la barra de abajo."; cls = "aviso"; }
    else if (P.sel === "__goma") { txt = "Modo borrar: toca una casilla para vaciarla. Toca «Borrar» otra vez para salir."; cls = "aviso"; }
    else if (sel && P.tipo === "refuerzo" && pendientesRefuerzo().length) {
      const p = pendientesRefuerzo();
      txt = `Poniendo a ${nombre(persona(sel))} de refuerzo · pendientes: ${p.slice(0, 3).join(", ")}${p.length > 3 ? ` y ${p.length - 3} más` : ""} · toca la casilla y entra en esas horas`;
      cls = "on";
    } else if (sel) {
      const que = P.tipo === "turno" ? "turno completo" : P.tipo === "refuerzo"
        ? `refuerzo ${segTxt([P.refuerzo])} (${horas(P.refuerzo[1] - P.refuerzo[0])})`
        : `partido ${segTxt(P.partido)} (${horas(P.partido.reduce((s, [f, e]) => s + e - f, 0))})`;
      txt = `Poniendo a ${nombre(persona(sel))} · ${que} · toca las casillas (otra vez = quitar) · ${horas(minutosDe(sel))} esta semana`;
      cls = "on";
    } else {
      txt = "1 · Toca un nombre de abajo.   2 · Toca las casillas donde trabaja.   Tocar un puesto lo pone toda la semana.";
    }
    return `<div class="hc-franja ${cls}" role="status"><span>${esc(txt)}</span>${botones}</div>`;
  }

  function pendientesRefuerzo() {
    const out = [];
    for (const [k, o] of faltas()) {
      if (!o.r) continue;
      const [dia, , area] = k.split("|");
      const an = (HOR.areas || []).find((x) => String(x.id) === area)?.nombre || "";
      o.refs.forEach((r) => out.push(`${cap(String(an).toLowerCase())} ${diaCorto(dia)} ${corto(r.ini)}–${corto(r.ini + r.dur, true)}`));
    }
    return out;
  }

  function rejilla() {
    const dias = HOR.dias || [], hoy = todayStr();
    const ed = editable();
    const sel = P.sel && P.sel !== "__goma" ? P.sel : null;
    const quien = P.mirar;
    const huecos = faltas();
    const lista = todos();
    const cab = `<div class="hc-fila hc-cabdias"><div></div>${dias.map((dia, i) =>
      `<div class="hc-dia ${dia === hoy ? "hoy" : ""}">${WD[i].toUpperCase()} ${Number(dia.slice(-2))}</div>`).join("")}</div>`;
    const secciones = tramosTurno().map((tramo) => {
      const filas = (HOR.areas || []).map((area) => {
        let faltan = 0, hayNec = false;
        const celdas = dias.map((dia) => {
          const k = `${dia}|${tramo.id}|${area.id}`;
          const gente = lista.filter((a) => a.dia === dia && String(a.tramo_id ?? tramoDe([+a.inicio_min, +a.fin_min])?.id) === String(tramo.id) && String(a.area_id) === String(area.id))
            .sort((a, b) => (a._prop ? 1 : 0) - (b._prop ? 1 : 0) || +a.inicio_min - +b.inicio_min);
          const f = huecos.get(k);
          if (f) { hayNec = true; faltan += f.t + f.r; }
          const tiene = (id) => gente.some((a) => !a._prop && String(a.worker_id) === String(id));
          const aus = sel ? ausente(sel, dia) : null;
          const cls = ["hc-celda"];
          if (quien) cls.push(tiene(quien) ? "suyo" : "apagado");
          else {
            if (sel && tiene(sel)) cls.push("suyo");
            else if (f && f.t) cls.push("hueco");
            else if (f && f.r) cls.push("hueco-r");
            if (sel && !puede(sel, area.id)) cls.push("nopuede");
          }
          if (aus) cls.push("ausente");
          const falta = aus ? `<span class="hc-falta gris">No disponible</span>`
            : f && (f.t || f.r) ? `<span class="hc-falta">falta ${[f.t ? String(f.t) : "", f.r ? f.r + "R" : ""].filter(Boolean).join(" + ")}</span>` : "";
          const fichas = gente.map((a) => ficha(a, tramo, area)).join("");
          const etq = `${area.nombre} ${WD[dias.indexOf(dia)]} ${Number(dia.slice(-2))}, ${tramo.nombre}: ${gente.length ? gente.map((a) => horNombre(a.worker_id)).join(", ") : "vacío"}${f?.t ? `, falta ${f.t}` : ""}`;
          return `<div class="${cls.join(" ")}" data-hc-celda data-dia="${dia}" data-tramo="${tramo.id}" data-area="${area.id}">
            ${ed ? `<button type="button" class="hc-toque" aria-label="${esc(etq)}"></button>` : ""}${fichas}${falta}</div>`;
        }).join("");
        const noP = sel && !puede(sel, area.id);
        const pista = noP ? "no es su puesto" : !hayNec ? "" : faltan ? `faltan ${faltan}` : "completo";
        return `<div class="hc-fila">
          <button type="button" class="hc-puesto ${noP ? "nopuede" : ""}" ${ed ? `data-hc-fila data-tramo="${tramo.id}" data-area="${area.id}"` : "disabled"}
            aria-label="Poner a la persona elegida toda la semana en ${esc(area.nombre)}, ${esc(tramo.nombre)}">
            <span class="hc-pn">${esc(cap(String(area.nombre).toLowerCase()))}</span>
            ${pista ? `<span class="hc-pp ${noP ? "" : faltan ? "falta" : "ok"}">${esc(pista)}</span>` : ""}</button>${celdas}</div>`;
      }).join("");
      return `<div class="hc-sec">${esc(String(tramo.nombre).toUpperCase())} · ${esc(corto(+tramo.inicio_min))} a ${esc(corto(+tramo.fin_min, true))}</div>${filas}`;
    }).join("");
    return `<div class="hc-tabla">${cab}${secciones || '<div class="hc-vacio">Este local aún no tiene turnos ni puestos. Ponlos en <b>Ajustes</b>.</div>'}</div>`;
  }

  function ficha(a, tramo, area) {
    const completo = +a.inicio_min === +tramo.inicio_min && +a.fin_min === +tramo.fin_min;
    const sub = completo ? "" : `<span class="hc-sub">${esc(segTxt([[+a.inicio_min, +a.fin_min]]))}</span>`;
    const nom = a.worker_id == null ? "Sin asignar" : (a.nombre || horNombre(a.worker_id));
    const aviso = a.worker_id != null && !puede(a.worker_id, area.id) ? "⚠ " : "";
    const tono = a.worker_id == null ? "" : ` style="--h:${tonoPersona(a.worker_id)}"`;
    if (a._prop) {
      const i = P.prop.indexOf(P.prop.find((x) => x.worker_id === a.worker_id && x.dia === a.dia && x.area_id === a.area_id && +x.inicio_min === +a.inicio_min));
      return `<span class="hc-propc"><button type="button" class="hc-ficha prop"${tono} data-hc-prop="${i}" title="${esc(a.porque || "")}" aria-label="Fijar a ${esc(nom)}">${esc(aviso + nom)}${sub}</button><button type="button" class="hc-x" data-hc-prop="${i}" data-hc-quitar aria-label="Quitar la propuesta de ${esc(nom)}">×</button></span>`;
    }
    return `<button type="button" class="hc-ficha ${completo ? "" : "parcial"} ${a.worker_id == null ? "vacante" : ""}"${tono} data-act="hor-editar" data-id="${a.id}" title="${esc(horFranja(a.inicio_min, a.fin_min, a.fin_abierto))}">${esc(aviso + nom)}${sub}</button>`;
  }

  function fueraDeRejilla() {
    const n = (HOR.asignaciones || []).filter((a) => !esTurno(a) || !a.tramo_id || !a.area_id).length;
    return n ? `<button type="button" class="hc-fuera" data-hc="clasica">${n} ${n === 1 ? "registro queda" : "registros quedan"} fuera del cuadrante · verlos en la vista clásica</button>` : "";
  }

  // Los avisos del servidor, plegados en una pastilla. Los «falta gente» ya están en su
  // casilla, así que aquí no se repiten.
  function avisosLista(j = HOR.conflictos) {
    if (!j) return [];
    return [...(j.bloquean || []), ...(j.avisan || [])].filter((c) => c.tipo !== "bajo_minimo");
  }
  function avisosHtml(j) {
    const l = avisosLista(j);
    if (!l.length) return "";
    const bloq = l.some((c) => c.severidad === "bloquea");
    return `<div class="hc-avisos">
      <button type="button" class="hc-avp ${bloq ? "bloq" : ""}" data-hc="avisos" aria-expanded="${P.verAvisos}">
        <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true"><path d="M8 2l6.5 11.5h-13z" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"/><path d="M8 6.5v3.2M8 11.6v.1" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg>
        ${l.length} ${l.length === 1 ? "aviso" : "avisos"}</button>
      ${P.verAvisos ? l.map((c) => `<span class="hc-av ${c.severidad === "bloquea" ? "bloq" : ""}">${esc(c.mensaje)}</span>`).join("") : ""}</div>`;
  }

  // ── La bandeja de abajo ──────────────────────────────────────────────────
  function bandeja() {
    const comp = tramosTurno().map((t) => `${corto(+t.inicio_min)}–${corto(+t.fin_min, true)}`).join(" / ");
    const tipos = [["turno", "Completo", comp], ["partido", "Partido", segTxt(P.partido)], ["refuerzo", "Refuerzo", segTxt([P.refuerzo])]]
      .map(([k, n, det]) => `<button type="button" class="hc-tipo ${P.tipo === k ? "on" : ""}" data-hc-tipo="${k}" aria-pressed="${P.tipo === k}"><b>${n}</b><span>${esc(det)}</span></button>`).join("");
    const gente = (HOR.equipo || []).map((w) => {
      const min = minutosDe(w.id), obj = contratoMin(w.id);
      const est = obj == null ? "" : min > obj ? "pasa" : min === obj ? "justo" : "";
      const on = String(P.sel) === String(w.id);
      return `<button type="button" class="hc-per ${on ? "on" : ""}" data-hc-per="${w.id}" aria-pressed="${on}" style="--h:${tonoPersona(w.id)}"
        aria-label="${esc(nombre(w))}: ${esc(horas(min))}${obj != null ? " de " + esc(horas(obj)) : ""}. Toca para elegir, mantén pulsado para ver su semana">
        <span>${esc(nombre(w))}</span><span class="hc-h ${est}">${decH(min)}${obj != null ? "/" + decH(obj) : ""} h</span></button>`;
    }).join("");
    return `<div class="hc-bf">
        <span class="hc-et">TIPO DE TURNO</span>${tipos}
        <span class="hc-esp"></span>
        ${P.pila.length ? `<button type="button" class="hc-b hc-deshacer" data-hc="deshacer"><svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true"><path d="M5 3L2 6l3 3M2 6h7a4 4 0 0 1 0 8H6" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>Deshacer</button>` : ""}
        <button type="button" class="hc-b hc-goma ${P.sel === "__goma" ? "on" : ""}" data-hc="goma" aria-pressed="${P.sel === "__goma"}">Borrar</button>
        ${P.tipo !== "turno" ? linea() : ""}</div>
      <div class="hc-bf">
        <span class="hc-et">EQUIPO</span>
        <div class="hc-gente">${gente || '<span class="mut">No hay nadie en la plantilla de este local.</span>'}</div></div>`;
  }

  // La línea del tiempo de partidos y refuerzos: se arrastran los puntos o se toca la línea.
  function linea() {
    const [lo, hi] = rango();
    const pct = (v) => ((v - lo) / (hi - lo)) * 100;
    const segs = P.tipo === "refuerzo" ? [P.refuerzo] : P.partido;
    const barras = segs.map(([f, e]) => `<div class="hc-barra" style="left:${pct(f)}%;width:${pct(e) - pct(f)}%"></div>`).join("");
    const puntos = segs.flatMap(([f, e]) => [f, e]).map((v, i) =>
      `<div class="hc-punto" style="left:${pct(v)}%"><span>${i % 2 ? hFin(v) : hhmm(v)}</span></div>`).join("");
    const marcas = [];
    for (let h = lo; h <= hi; h += 60) marcas.push(`<span style="left:${pct(h)}%">${(h / 60) % 24 === 0 ? "00" : (h / 60) % 24}</span>`);
    const total = segs.reduce((n, [f, e]) => n + e - f, 0);
    return `<div class="hc-linea-wrap">
      <div class="hc-linea-txt">${P.tipo === "refuerzo" ? "Refuerzo" : "Partido"} ${esc(segs.map(([f, e]) => franja(f, e)).join(" + "))} · ${esc(horas(total))}
        <span class="mut">· arrastra los puntos o toca la línea</span></div>
      <div class="hc-linea" data-hc-linea><div class="hc-riel"></div>${barras}${puntos}<div class="hc-marcas">${marcas.join("")}</div></div></div>`;
  }

  function pintar() {
    if (!activo()) return;
    const v = document.getElementById("view");
    if (!v) return;
    const y = window.scrollY, sc = v.closest(".main, main")?.scrollTop;
    const cont = v.closest(".content");
    const sy = cont?.scrollTop;
    const tabla = v.querySelector(".hc-tabla")?.scrollTop;
    v.innerHTML = renderHorarios();
    window.scrollTo(0, y);
    if (sc != null) v.closest(".main, main").scrollTop = sc;
    if (cont && sy != null) cont.scrollTop = sy;
    ajustarAlto();
    const t = v.querySelector(".hc-tabla");
    if (t && tabla) t.scrollTop = tabla;
  }

  // La pantalla ocupa justo el alto de la ventana: la tabla se desplaza por dentro y la
  // bandeja queda siempre debajo, a la vista, sin tapar ninguna fila.
  function ajustarAlto() {
    const hc = document.querySelector("#view .hc");
    if (!hc) return;
    const cont = hc.closest(".content");
    if (!cont || window.innerWidth <= 720 || !hc.querySelector(".hc-bandeja")) { hc.style.height = ""; hc.classList.remove("alto"); return; }
    hc.classList.add("alto");                  // con .alto el margen de abajo de .content se reduce
    const top = hc.getBoundingClientRect().top - cont.getBoundingClientRect().top + cont.scrollTop;
    const pb = parseFloat(getComputedStyle(cont).paddingBottom) || 0;
    const alto = Math.floor(cont.clientHeight - top - pb);
    if (alto < 460) { hc.style.height = ""; hc.classList.remove("alto"); return; }
    hc.style.height = alto + "px";
  }
  window.addEventListener("resize", () => { if (activo()) ajustarAlto(); });
  // Al llegar de otra pantalla, el HTML lo coloca app.js: se ajusta al siguiente fotograma.
  const obs = new MutationObserver(() => { if (activo() && document.querySelector("#view .hc:not(.alto)")) requestAnimationFrame(ajustarAlto); });
  document.addEventListener("DOMContentLoaded", () => { const v = document.getElementById("view"); if (v) obs.observe(v, { childList: true }); });
  if (document.getElementById("view")) obs.observe(document.getElementById("view"), { childList: true });
  function avisar(txt, tipo = "ok") { P.aviso = txt; P.avisoTipo = tipo; }

  // ── Escribir en el servidor ──────────────────────────────────────────────
  const destino = () => (HOR.semana?.id ? { semana_id: HOR.semana.id } : { local: HOR.local, lunes: (HOR.dias || [])[0] });
  const idReal = (id) => { let x = id; while (P.idNuevo.has(String(x))) x = P.idNuevo.get(String(x)); return x; };

  async function crear(datos) {
    const r = await apiSend("POST", "/api/horarios/asignacion", { ...destino(), tipo: "turno", ...datos });
    if (r.semana) HOR.semana = r.semana;
    if (r.aviso?.mensaje) avisar(r.aviso.mensaje, "aviso");
    return r.asignacion;
  }
  async function borrar(id) { await apiSend("DELETE", `/api/horarios/asignacion/${encodeURIComponent(idReal(id))}`); }
  const copia = (a) => ({ worker_id: a.worker_id, dia: a.dia, area_id: a.area_id, tramo_id: a.tramo_id,
    inicio_min: +a.inicio_min, fin_min: +a.fin_min, fin_abierto: !!a.fin_abierto, tipo: a.tipo || "turno", nota: a.nota || null });

  // Recargar la semana sin el esqueleto de carga: el cuadrante no parpadea a cada toque.
  async function refrescar() {
    try {
      const j = await apiRaw(`/api/horarios/semana?local=${encodeURIComponent(HOR.local)}&lunes=${HOR.lunes}`);
      if (CURRENT !== "horarios") return;
      HOR = { ...HOR, ...j, conflictos: HOR.conflictos };
      pintar();
      if (HOR.semana && typeof horConflictos === "function") horConflictos(true);
    } catch (e) { if (e.message !== "noauth") toast("No se pudo actualizar: " + e.message); }
  }

  async function ponerEn(dia, tramoId, areaId, workerId, deshacer) {
    const tramo = tramosTurno().find((t) => String(t.id) === String(tramoId));
    if (!tramo) return;
    // Un refuerzo en una casilla que tiene uno pendiente entra justo en las horas que pide
    // («falta 1R»): cuenta como cubierto si dura lo configurado y cae dentro de su horquilla.
    const pend = P.tipo === "refuerzo" ? (faltas().get(`${dia}|${tramoId}|${areaId}`)?.refs || [])[0] : null;
    const segs = P.tipo === "turno" ? [[+tramo.inicio_min, +tramo.fin_min]]
      : P.tipo === "refuerzo" ? [pend ? [pend.ini, pend.ini + pend.dur] : P.refuerzo.slice()]
      : P.partido.map((s) => s.slice());
    // Nadie está en dos sitios a la vez: lo que choca con las horas nuevas ese día se quita.
    const choca = turnosDe(workerId).filter((a) => a.dia === dia && segs.some(([f, e]) => +a.inicio_min < e && f < +a.fin_min));
    for (const a of choca) { await borrar(a.id); deshacer.push({ op: "crear", datos: copia(a), id: a.id }); }
    for (const s of segs) {
      const t = tramoDe(s, tramo);
      const n = await crear({ worker_id: Number(workerId), dia, area_id: Number(areaId), tramo_id: t ? t.id : Number(tramoId), inicio_min: s[0], fin_min: s[1] });
      if (n) deshacer.push({ op: "borrar", id: n.id });
    }
  }

  async function tocarCelda(dia, tramoId, areaId) {
    if (P.ocupado) return;
    if (!P.sel) { P.empujon = true; pintar(); return; }
    P.aviso = ""; P.empujon = false;
    const enCelda = (HOR.asignaciones || []).filter((a) => a.dia === dia && String(a.tramo_id) === String(tramoId)
      && String(a.area_id) === String(areaId) && esTurno(a));
    const deshacer = [];
    if (P.sel !== "__goma") {
      const aus = ausente(P.sel, dia);
      if (aus) { avisar(`${nombre(persona(P.sel))} no está disponible ese día (${cap(String(aus.tipo || "ausencia").replace("_", " "))}).`, "aviso"); pintar(); return; }
    }
    P.ocupado = true;
    try {
      if (P.sel === "__goma") {
        for (const a of enCelda) { await borrar(a.id); deshacer.push({ op: "crear", datos: copia(a), id: a.id }); }
      } else {
        const mios = enCelda.filter((a) => String(a.worker_id) === String(P.sel));
        if (mios.length) for (const a of mios) { await borrar(a.id); deshacer.push({ op: "crear", datos: copia(a), id: a.id }); }
        else await ponerEn(dia, tramoId, areaId, P.sel, deshacer);
      }
    } catch (e) { if (e.message !== "noauth") avisar(e.message, "aviso"); }
    finally {
      P.ocupado = false;
      if (deshacer.length) P.pila.push(deshacer.reverse());
      if (P.pila.length > 30) P.pila.shift();
      await refrescar();
    }
  }

  // Tocar el nombre de un puesto: la persona elegida, los 7 días en ese puesto y turno.
  async function llenarFila(tramoId, areaId) {
    if (P.ocupado) return;
    if (!P.sel || P.sel === "__goma") { P.empujon = true; pintar(); return; }
    P.aviso = ""; P.empujon = false;
    const deshacer = [];
    let saltados = 0;
    P.ocupado = true; avisar("Poniendo toda la semana…", "on"); pintar();
    try {
      for (const dia of HOR.dias || []) {
        if (ausente(P.sel, dia)) { saltados++; continue; }
        const ya = turnosDe(P.sel).some((a) => a.dia === dia && String(a.tramo_id) === String(tramoId) && String(a.area_id) === String(areaId));
        if (ya) continue;
        await ponerEn(dia, tramoId, areaId, P.sel, deshacer);
        // Para que el día siguiente vea lo que acaba de ponerse (los choques se miran en memoria).
        const j = await apiRaw(`/api/horarios/semana?local=${encodeURIComponent(HOR.local)}&lunes=${HOR.lunes}`);
        HOR = { ...HOR, ...j };
      }
      P.aviso = "";
      if (saltados) avisar(`Puesto toda la semana. ${saltados === 1 ? "Se ha saltado 1 día" : `Se han saltado ${saltados} días`} en que no está disponible.`, "ok");
    } catch (e) { if (e.message !== "noauth") avisar(e.message, "aviso"); }
    finally {
      P.ocupado = false;
      if (deshacer.length) P.pila.push(deshacer.reverse());
      await refrescar();
    }
  }

  async function deshacerUltimo() {
    const ops = P.pila.pop();
    if (!ops || P.ocupado) return;
    P.ocupado = true; P.aviso = "";
    try {
      for (const o of ops) {
        if (o.op === "borrar") await borrar(o.id);
        else { const n = await crear(o.datos); if (n && o.id != null) P.idNuevo.set(String(o.id), String(n.id)); }
      }
      avisar("Cambio deshecho.");
    } catch (e) { if (e.message !== "noauth") avisar("No se pudo deshacer: " + e.message, "aviso"); }
    finally { P.ocupado = false; await refrescar(); }
  }

  // ── Rellenar huecos ──────────────────────────────────────────────────────
  // Pide al generador SOLO lo que falta (respeta lo ya puesto) y lo enseña en la rejilla con
  // borde discontinuo. Nada se guarda hasta fijar un nombre o aceptar la propuesta. Volver a
  // pedir intenta no repetir a la misma persona en el mismo sitio.
  async function rellenar() {
    if (P.ocupado) return;
    P.ocupado = true; P.sel = null; avisar("Buscando a quién poner…", "on"); pintar();
    const evitar = (P.prop || []).map((a) => `${a.dia}|${a.area_id}|${a.worker_id}`).concat(P.propInfo?.evitar || []);
    try {
      const j = await apiSend("POST", "/api/horarios/generar", { local: HOR.local, lunes: HOR.lunes, rellenar: true, evitar });
      P.prop = j.asignaciones || [];
      P.propInfo = { evitar };
      P.aviso = "";
      if (!P.prop.length) {
        P.prop = null;
        let quedan = 0; for (const o of faltas().values()) quedan += o.t + o.r;
        avisar(quedan ? "No hay nadie más disponible para los huecos que quedan sin pasar de horas o romper descansos." : "No hay huecos por cubrir: los mínimos ya están puestos.", quedan ? "aviso" : "ok");
      }
    } catch (e) { if (e.message !== "noauth") avisar(e.message, "aviso"); }
    finally { P.ocupado = false; pintar(); }
  }
  async function fijarPropuesta(i) {
    const a = P.prop?.[i];
    if (!a || P.ocupado) return;
    P.ocupado = true;
    try {
      const n = await crear({ worker_id: a.worker_id, dia: a.dia, area_id: a.area_id, tramo_id: a.tramo_id ?? tramoDe([+a.inicio_min, +a.fin_min])?.id,
        inicio_min: +a.inicio_min, fin_min: +a.fin_min });
      P.prop.splice(i, 1);
      if (!P.prop.length) P.prop = null;
      if (n) P.pila.push([{ op: "borrar", id: n.id }]);
    } catch (e) { if (e.message !== "noauth") avisar(e.message, "aviso"); }
    finally { P.ocupado = false; await refrescar(); }
  }
  async function aceptarPropuesta() {
    if (!P.prop?.length || P.ocupado) return;
    P.ocupado = true;
    const antes = new Set((HOR.asignaciones || []).map((a) => String(a.id)));
    try {
      await apiSend("POST", "/api/horarios/generar/aceptar", { local: HOR.local, lunes: HOR.lunes, reemplazar: false,
        // Un refuerzo llega sin tramo: se le pone el de sus horas para que salga en su fila.
        asignaciones: P.prop.map((a) => ({ ...a, tramo_id: a.tramo_id ?? tramoDe([+a.inicio_min, +a.fin_min])?.id ?? null })) });
      const n = P.prop.length;
      P.prop = null; P.propInfo = null;
      avisar(`Propuesta guardada: ${n} ${n === 1 ? "turno" : "turnos"} en el borrador. Revísalo antes de publicar.`);
    } catch (e) { if (e.message !== "noauth") avisar(e.message, "aviso"); }
    finally {
      P.ocupado = false;
      await refrescar();
      const nuevos = (HOR.asignaciones || []).filter((a) => !antes.has(String(a.id)));
      if (nuevos.length) { P.pila.push(nuevos.map((a) => ({ op: "borrar", id: a.id }))); pintar(); }
    }
  }

  // ── Eventos ──────────────────────────────────────────────────────────────
  const enCuadrante = (e) => activo() && e.target.closest?.("#view .hc");

  // En captura: con alguien elegido, tocar una casilla (o un nombre dentro) es poner/quitar,
  // no abrir el diálogo de editar. Sin nadie elegido, tocar un nombre abre su turno como siempre.
  document.addEventListener("click", (e) => {
    if (!enCuadrante(e)) return;
    const prop = e.target.closest("[data-hc-prop]");
    if (prop && P.prop) {
      e.preventDefault(); e.stopPropagation();
      const i = Number(prop.getAttribute("data-hc-prop"));
      if (prop.hasAttribute("data-hc-quitar")) {
        P.prop.splice(i, 1);
        if (!P.prop.length) P.prop = null;
        pintar();
      } else fijarPropuesta(i);
      return;
    }
    const celda = e.target.closest("[data-hc-celda]");
    if (celda && editable()) {
      const fichaGuardada = e.target.closest(".hc-ficha[data-act]");
      if (fichaGuardada && !P.sel) return;          // abre el turno, como siempre
      e.preventDefault(); e.stopPropagation();
      tocarCelda(celda.dataset.dia, celda.dataset.tramo, celda.dataset.area);
      return;
    }
    const fila = e.target.closest("[data-hc-fila]");
    if (fila) { e.preventDefault(); e.stopPropagation(); llenarFila(fila.dataset.tramo, fila.dataset.area); }
  }, true);

  document.addEventListener("click", (e) => {
    const t = e.target.closest?.("[data-hc]");
    if (t) {
      const k = t.getAttribute("data-hc");
      t.closest("details")?.removeAttribute("open");
      if (k === "tactil" || k === "clasica") {
        clasica = k === "clasica";
        try { localStorage.setItem("hor_vista_clasica", clasica ? "1" : "0"); } catch { /* sin almacenamiento */ }
        P.sel = null;
        const v = document.getElementById("view");
        if (v) v.innerHTML = renderHorarios();
        if (HOR.semana && typeof horConflictos === "function") horConflictos(true);
        return;
      }
      if (!enCuadrante(e)) return;
      if (k === "goma") { P.sel = P.sel === "__goma" ? null : "__goma"; P.aviso = ""; P.empujon = false; pintar(); }
      else if (k === "deshacer") deshacerUltimo();
      else if (k === "rellenar") rellenar();
      else if (k === "prop-descartar") { P.prop = null; P.propInfo = null; P.aviso = ""; pintar(); }
      else if (k === "prop-aceptar") aceptarPropuesta();
      else if (k === "avisos") { P.verAvisos = !P.verAvisos; const c = document.getElementById("horAvisos"); if (c) c.innerHTML = avisosHtml(HOR.conflictos); }
      return;
    }
    if (!enCuadrante(e)) return;
    const per = e.target.closest("[data-hc-per]");
    if (per) {
      if (P.largo) { P.largo = false; return; }
      const id = per.getAttribute("data-hc-per");
      P.sel = String(P.sel) === id ? null : id; P.aviso = ""; P.empujon = false;
      return pintar();
    }
    const tipo = e.target.closest("[data-hc-tipo]");
    if (tipo) { P.tipo = tipo.getAttribute("data-hc-tipo"); P.aviso = ""; pintar(); }
  });

  // Mantener pulsado un nombre: se resalta su semana mientras se mantiene.
  let reloj = null;
  document.addEventListener("pointerdown", (e) => {
    const per = e.target.closest?.("#view .hc [data-hc-per]");
    if (!per) return;
    clearTimeout(reloj);
    P.largo = false;
    reloj = setTimeout(() => { P.largo = true; P.mirar = per.getAttribute("data-hc-per"); pintar(); }, 450);
  });
  const soltar = () => { clearTimeout(reloj); if (P.mirar) { P.mirar = null; pintar(); } };
  document.addEventListener("pointerup", soltar);
  document.addEventListener("pointercancel", soltar);
  document.addEventListener("contextmenu", (e) => { if (e.target.closest?.("#view .hc [data-hc-per]")) e.preventDefault(); });

  // La línea del tiempo: el punto más cercano al dedo sigue al dedo, de 15 en 15 minutos.
  let arrastre = null;
  function valorEn(l, x) {
    const [lo, hi] = rango();
    const r = l.getBoundingClientRect();
    const v = lo + Math.min(1, Math.max(0, (x - r.left) / r.width)) * (hi - lo);
    return Math.round(v / PASO) * PASO;
  }
  function puntos() { return P.tipo === "refuerzo" ? [...P.refuerzo] : P.partido.flat(); }
  function fijar(i, v) {
    const p = puntos();
    const lo = i === 0 ? rango()[0] : p[i - 1] + (i % 2 ? PASO : 0);
    const hi = i === p.length - 1 ? rango()[1] : p[i + 1] - (i % 2 ? 0 : PASO);
    p[i] = Math.min(hi, Math.max(lo, v));
    if (P.tipo === "refuerzo") P.refuerzo = [p[0], p[1]];
    else P.partido = [[p[0], p[1]], [p[2], p[3]]];
  }
  function pintarLinea() {
    // Durante el arrastre solo se mueven las piezas: repintar rompería el gesto.
    const caja = document.querySelector("#view .hc-linea-wrap");
    if (!caja) return;
    const tmp = document.createElement("div");
    tmp.innerHTML = linea();
    caja.querySelector(".hc-linea-txt").innerHTML = tmp.querySelector(".hc-linea-txt").innerHTML;
    const vieja = caja.querySelector(".hc-linea");
    vieja.querySelectorAll(".hc-barra,.hc-punto").forEach((n) => n.remove());
    tmp.querySelectorAll(".hc-linea .hc-barra, .hc-linea .hc-punto").forEach((n) => vieja.insertBefore(n, vieja.querySelector(".hc-marcas")));
  }
  document.addEventListener("pointerdown", (e) => {
    const l = e.target.closest?.("#view .hc [data-hc-linea]");
    if (!l) return;
    e.preventDefault();
    const v = valorEn(l, e.clientX);
    const p = puntos();
    let i = 0;
    p.forEach((x, k) => { if (Math.abs(x - v) < Math.abs(p[i] - v)) i = k; });
    arrastre = { l, i };
    try { l.setPointerCapture(e.pointerId); } catch { /* sin captura también funciona */ }
    fijar(i, v); pintarLinea();
  });
  document.addEventListener("pointermove", (e) => { if (arrastre) { fijar(arrastre.i, valorEn(arrastre.l, e.clientX)); pintarLinea(); } });
  const finArrastre = () => { if (arrastre) { arrastre = null; pintar(); } };
  document.addEventListener("pointerup", finArrastre);
  document.addEventListener("pointercancel", finArrastre);

  // Cambiar de local o de semana suelta a la persona elegida y la propuesta: son de otro cuadrante.
  let ultimo = "";
  setInterval(() => {
    const k = `${HOR?.local}|${HOR?.lunes}`;
    if (k !== ultimo) { ultimo = k; P.sel = null; P.mirar = null; P.pila = []; P.idNuevo.clear(); P.aviso = ""; P.prop = null; P.propInfo = null; P.empujon = false; }
  }, 1000);
})();
