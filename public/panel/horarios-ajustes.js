"use strict";
/* Horarios · Ajustes (la pantalla diseñada con dirección).
 *
 * Cuatro bloques: 1 Puestos, 2 Turnos, 3 Cuánta gente necesitas (con refuerzos) y 4 Equipo.
 * Todo se guarda solo y con los endpoints de siempre:
 *   puestos  → PUT /api/horarios/areas         (quitar uno lo DESACTIVA, no lo borra)
 *   turnos   → PUT /api/horarios/tramos        (se mandan todos, también FIESTA, o se desactivarían)
 *   gente    → PUT /api/horarios/necesidades   (la rejilla entera de una vez, como exige el servidor)
 *   puestos de cada persona → PUT /api/horarios/capacidades/:id
 *   objetivo → PUT /api/horarios/facturacion   (solo dirección)
 * Las horas de contrato NO se guardan solas: cambiar un contrato cierra el anterior y abre uno
 * nuevo con fecha, así que se piden y se guardan a propósito, con la fecha desde la que valen.
 *
 * Lo demás de la configuración antigua (vacaciones, disponibilidad, cómo cuentan las horas…)
 * sigue en «Más ajustes».
 */
(function () {
  const DOW = ["LUN", "MAR", "MIÉ", "JUE", "VIE", "SÁB", "DOM"];
  const LARGO = ["lunes", "martes", "miércoles", "jueves", "viernes", "sábado", "domingo"];
  const PASO = 15;

  const A = window.HOR_AJUSTES = {
    abierto: false, local: "", datos: null, caps: null, fac: null,
    sel: [4, 5, 6], editRef: -1, editTramo: -1, refs: [], bases: new Map(),
    contrato: {}, desde: "", estado: "", error: "", cargando: false,
  };

  const corto = (min, fin) => { if (fin && min > 0 && min % 1440 === 0) return "00"; const n = ((min % 1440) + 1440) % 1440, h = Math.floor(n / 60), m = n % 60; return m ? `${h}:${String(m).padStart(2, "0")}` : String(h); };
  const hhmm = (min) => { if (min > 0 && min % 1440 === 0) return "00:00"; const n = ((min % 1440) + 1440) % 1440; return `${Math.floor(n / 60)}:${String(n % 60).padStart(2, "0")}`; };
  const puedeContrato = () => ["direccion", "rrhh"].includes(String((typeof USER !== "undefined" && USER && USER.rol) || ""));
  const tramosTurno = () => (A.datos?.tramos || []).filter((t) => String(t.tipo || "turno") !== "descanso");
  const cap1 = (s) => { s = String(s || "").toLowerCase(); return s.charAt(0).toUpperCase() + s.slice(1); };

  function rango() {
    const t = tramosTurno();
    if (!t.length) return [8 * 60, 24 * 60];
    return [Math.floor(Math.min(...t.map((x) => +x.inicio_min)) / 60) * 60, Math.ceil(Math.max(...t.map((x) => +x.fin_min)) / 60) * 60];
  }
  const pct = (v) => { const [lo, hi] = rango(); return ((v - lo) / (hi - lo)) * 100; };

  // ── Cargar ───────────────────────────────────────────────────────────────
  async function abrir() {
    A.abierto = true; A.local = HOR.local; A.editRef = -1; A.editTramo = -1; A.error = ""; A.estado = "";
    A.contrato = {}; A.desde = typeof todayStr === "function" ? todayStr() : new Date().toISOString().slice(0, 10);
    const v = document.getElementById("view");
    if (v) v.innerHTML = typeof skeleton === "function" ? skeleton() : "";
    try {
      const [pl, caps, fac, fest] = await Promise.all([
        apiRaw(`/api/horarios/plantilla?local=${encodeURIComponent(A.local)}`),
        apiRaw(`/api/horarios/capacidades?local=${encodeURIComponent(A.local)}`).catch(() => null),
        apiRaw(`/api/horarios/facturacion?local=${encodeURIComponent(A.local)}&lunes=${HOR.lunes}`).catch(() => null),
        apiRaw(`/api/horarios/festivos?local=${encodeURIComponent(A.local)}`).catch(() => null),
      ]);
      A.datos = pl; A.caps = caps; A.fac = fac; A.fest = fest;
      leerNecesidades();
      pintar();
    } catch (e) { if (e.message !== "noauth" && v) v.innerHTML = errorCard(e.message); }
  }

  // Las necesidades del servidor a dos piezas: los mínimos por turno y los refuerzos, que se
  // agrupan por puesto y horas para que «+1 de 13 a 16 el viernes, sábado y domingo» sea uno.
  function leerNecesidades() {
    A.bases = new Map(); A.refs = [];
    const grupos = new Map();
    for (const n of A.datos.necesidades || []) {
      if (Number(n.duracion_min) > 0) {
        const ini = +n.ventana_inicio_min, fin = ini + +n.duracion_min;
        const k = [n.area_id, ini, fin, +n.ventana_fin_min, +n.minimo, n.etiqueta || ""].join("|");
        const g = grupos.get(k) || { area_id: Number(n.area_id), ini, fin, ventFin: +n.ventana_fin_min, n: +n.minimo, etiqueta: n.etiqueta || null, dias: [] };
        g.dias.push(Number(n.dow));
        grupos.set(k, g);
      } else {
        A.bases.set(`${n.dow}|${n.area_id}|${n.tramo_id}`, { minimo: +n.minimo, objetivo: n.objetivo == null ? null : +n.objetivo });
      }
    }
    A.refs = [...grupos.values()].map((g) => ({ ...g, dias: g.dias.sort() }));
  }

  // ── Guardar (solo, en cola y en orden) ──────────────────────────────────
  const cola = { p: Promise.resolve(), timers: {} };
  function guardarLuego(clave, fn, ms = 700) {
    clearTimeout(cola.timers[clave]);
    A.estado = "pendiente"; pintarEstado();
    cola.timers[clave] = setTimeout(() => {
      delete cola.timers[clave];
      cola.p = cola.p.then(async () => {
        A.estado = "guardando"; pintarEstado();
        try { await fn(); A.error = ""; A.estado = Object.keys(cola.timers).length ? "pendiente" : "guardado"; }
        catch (e) { A.estado = "error"; A.error = e.message === "noauth" ? "" : e.message; }
        pintarEstado();
        avisarCuadrante();
      });
    }, ms);
  }
  function avisarCuadrante() {
    // El cuadrante guarda en memoria puestos, mínimos y capacidades: que los vuelva a leer.
    const C = window.HOR_CUADRANTE;
    if (C) { C.extraLocal = ""; C.extra = null; C.facClave = ""; }
  }

  function filasNecesidades() {
    const filas = [];
    for (const [k, v] of A.bases) {
      const [dow, area_id, tramo_id] = k.split("|").map(Number);
      if (v.minimo || v.objetivo) filas.push({ area_id, tramo_id, dow, minimo: v.minimo, objetivo: v.objetivo });
    }
    for (const r of A.refs) for (const dow of r.dias) {
      filas.push({ area_id: r.area_id, dow, minimo: r.n, duracion_min: r.fin - r.ini, ventana_inicio_min: r.ini,
        ventana_fin_min: Math.max(r.fin, r.ventFin || 0), etiqueta: r.etiqueta });
    }
    return filas;
  }
  const guardarNecesidades = () => guardarLuego("nec", () => apiSend("PUT", "/api/horarios/necesidades", { local: A.local, necesidades: filasNecesidades() }));
  const guardarAreas = () => guardarLuego("areas", async () => {
    await apiSend("PUT", "/api/horarios/areas", { local: A.local, areas: A.datos.areas.map((a) => ({ id: a.id || null, nombre: a.nombre })) });
    await recargarPlantilla();
  }, 900);
  const guardarTramos = () => guardarLuego("tramos", async () => {
    await apiSend("PUT", "/api/horarios/tramos", { local: A.local,
      tramos: A.datos.tramos.map((t) => ({ id: t.id || null, nombre: t.nombre, inicio_min: +t.inicio_min, fin_min: +t.fin_min })) });
    await recargarPlantilla();
  }, 900);
  async function recargarPlantilla() {
    // Tras crear un puesto o un turno hace falta su id nuevo (las necesidades cuelgan de él).
    const pl = await apiRaw(`/api/horarios/plantilla?local=${encodeURIComponent(A.local)}`);
    A.datos = { ...A.datos, areas: pl.areas, tramos: pl.tramos };
    // Si se está escribiendo (el nombre de un puesto o un turno), no se repinta: cambiaría el
    // cuadro de texto por otro igual y parecería que la pantalla se recarga. Los ids nuevos ya
    // están guardados en A.datos; se verán en el próximo pintado.
    const foco = document.activeElement;
    if (foco && foco.closest?.("#view .haj") && /^(INPUT|TEXTAREA|SELECT)$/.test(foco.tagName)) return;
    pintar();
  }

  // ── Pintar ───────────────────────────────────────────────────────────────
  function pintar() {
    if (!A.abierto || CURRENT !== "horarios") return;
    const v = document.getElementById("view");
    if (!v) return;
    const y = v.closest(".content")?.scrollTop;
    if (window.HOR_PONER_HTML) window.HOR_PONER_HTML(v, pantalla()); else v.innerHTML = pantalla();
    if (y != null) v.closest(".content").scrollTop = y;
  }
  function pintarEstado() {
    const e = document.getElementById("hajEstado");
    if (e) e.outerHTML = estadoHtml();
  }
  function estadoHtml() {
    const t = A.estado === "guardando" ? "Guardando…" : A.estado === "pendiente" ? "Guardando…" : A.estado === "error" ? `No se ha guardado: ${A.error}` : A.estado === "guardado" ? "Guardado ✓" : "Se guarda solo";
    return `<span id="hajEstado" class="haj-estado ${A.estado === "error" ? "mal" : ""}" role="status">${esc(t)}</span>`;
  }

  function pantalla() {
    const nombreLocal = String(A.local).split(" - ").pop();
    return `<div class="haj hc">
      <div class="haj-cab">
        <button type="button" class="hc-b" data-haj="volver">‹ Volver al cuadrante</button>
        <h1 class="hc-tit">Ajustes de horarios · ${esc(nombreLocal)}</h1>
        <span class="hc-esp"></span>${estadoHtml()}
      </div>
      <div class="haj-dos">${bloquePuestos()}${bloqueTurnos()}</div>
      ${bloqueGente()}
      ${bloqueEquipo()}
      ${bloqueFestivos()}
      <button type="button" class="haj-mas" data-haj="mas">Más ajustes: vacaciones, disponibilidad, cómo cuentan las horas… ›</button>
    </div>`;
  }

  const xIcono = `<svg width="12" height="12" viewBox="0 0 12 12" aria-hidden="true"><path d="M2 2l8 8M10 2l-8 8" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>`;

  // 5 · Festivos. Solo se enseñan en el cuadrante, en rojo; no cambian horas ni bolsa.
  function bloqueFestivos() {
    const f = A.fest; if (!f) return "";
    const M = ["ene", "feb", "mar", "abr", "may", "jun", "jul", "ago", "sep", "oct", "nov", "dic"];
    const fecha = (d) => { const x = new Date(d + "T12:00:00Z"); return `${LARGO[(x.getUTCDay() + 6) % 7].slice(0, 3)} ${x.getUTCDate()} ${M[x.getUTCMonth()]} ${x.getUTCFullYear()}`; };
    const locales = f.data.filter((x) => x.municipio);
    return `<section class="haj-caja"><h2>5 · Festivos${f.municipio ? ` · ${esc(f.municipio)}` : ""}</h2>
      <p>${f.municipio ? "Salen en rojo en el cuadrante para que puedas prever si habrá más o menos faena. No cambian horas ni la bolsa." : "En la Oficina son descanso pagado: esa semana tocan menos horas y no gastan vacaciones."}</p>
      <div class="haj-fest">${f.data.map((x) => `<div class="haj-fest-f ${x.municipio ? "loc" : ""}"><b>${esc(fecha(x.dia))}</b><span>${esc(x.nombre)}</span>
        <small>${x.municipio ? "Local" : "Cataluña"}</small>${x.municipio && f.puedeEditar ? `<button type="button" class="hc-b" data-haj="fest-del" data-id="${x.id}" aria-label="Quitar">${xIcono}</button>` : ""}</div>`).join("")}</div>
      ${!locales.length && f.municipio ? `<p class="haj-aviso">Faltan los dos festivos locales de ${esc(f.municipio)}. Añádelos cuando el ayuntamiento los publique.</p>` : ""}
      ${f.puedeEditar && f.municipio ? `<div class="haj-fest-n"><input type="date" id="hajFestDia" aria-label="Fecha"><input id="hajFestNom" maxlength="60" placeholder="Nombre (p. ej. Festa Major)" aria-label="Nombre">
        <button type="button" class="hc-b pri" data-haj="fest-add">Añadir festivo local</button></div>` : ""}
    </section>`;
  }

  function bloquePuestos() {
    const chips = (A.datos.areas || []).map((a, i) => `<div class="haj-chip">
      <input aria-label="Nombre del puesto" value="${esc(cap1(a.nombre))}" data-haj-area="${i}" maxlength="40">
      <button type="button" class="haj-x" data-haj="area-quitar" data-i="${i}" aria-label="Quitar el puesto ${esc(a.nombre)}">${xIcono}</button></div>`).join("");
    return `<section class="haj-caja"><h2>1 · Puestos</h2>
      <p>Las filas del cuadrante. Toca un nombre para cambiarlo.</p>
      <div class="haj-fila">${chips}<button type="button" class="haj-anadir" data-haj="area-nueva">+ Añadir</button></div></section>`;
  }

  function bloqueTurnos() {
    const lista = A.datos.tramos || [];
    const chips = lista.map((t, i) => String(t.tipo || "turno") === "descanso" ? ""
      : `<button type="button" class="haj-chip haj-turno ${A.editTramo === i ? "on" : ""}" data-haj="tramo" data-i="${i}">
          <b>${esc(cap1(t.nombre))}</b><span>${esc(hhmm(+t.inicio_min))} a ${esc(hhmm(+t.fin_min))}</span></button>`).join("");
    const t = lista[A.editTramo];
    const editor = !t ? "" : `<div class="haj-editor">
        <div class="haj-fila"><label class="haj-lbl">Nombre <input data-haj-tramo-nombre value="${esc(cap1(t.nombre))}" maxlength="40"></label>
          <b class="haj-horas">${esc(hhmm(+t.inicio_min))} a ${esc(hhmm(+t.fin_min))}</b></div>
        ${linea("tramo", +t.inicio_min, +t.fin_min)}
        <div class="haj-fila"><button type="button" class="hc-b hc-pub" data-haj="tramo-listo">Listo</button>
          ${tramosTurno().length > 1 ? '<button type="button" class="hc-b haj-quitar" data-haj="tramo-quitar">Quitar turno</button>' : ""}
          <span class="hc-esp"></span><span class="haj-nota">Arrastra los puntos · de 15 en 15 min</span></div></div>`;
    return `<section class="haj-caja"><h2>2 · Turnos</h2>
      <p>Los bloques del día. Toca uno para cambiar sus horas.</p>
      <div class="haj-fila">${chips}<button type="button" class="haj-anadir" data-haj="tramo-nuevo">+ Añadir</button></div>${editor}</section>`;
  }

  function linea(que, f, e) {
    const marcas = [];
    const [lo, hi] = que === "tramo" ? [0, 30 * 60] : rango();
    const pc = (v) => ((v - lo) / (hi - lo)) * 100;
    const paso = que === "tramo" ? 120 : 60;
    for (let h = lo; h <= hi; h += paso) marcas.push(`<span style="left:${pc(h)}%">${(h / 60) % 24 === 0 && h > 0 ? "00" : (h / 60) % 24}</span>`);
    return `<div class="hc-linea haj-linea" data-haj-linea="${que}" data-lo="${lo}" data-hi="${hi}"><div class="hc-riel"></div>
      <div class="hc-barra" style="left:${pc(f)}%;width:${pc(e) - pc(f)}%"></div>
      <div class="hc-punto" style="left:${pc(f)}%"><span>${esc(hhmm(f))}</span></div>
      <div class="hc-punto" style="left:${pc(e)}%"><span>${esc(hhmm(e))}</span></div>
      <div class="hc-marcas">${marcas.join("")}</div></div>`;
  }

  const valorBase = (dow, area, tramo) => A.bases.get(`${dow}|${area}|${tramo}`)?.minimo || 0;
  const diasTxt = (ds) => ds.length === 7 ? "toda la semana" : ds.join() === "4,5,6" ? "viernes, sábado y domingo" : ds.join() === "0,1,2,3" ? "lunes a jueves" : ds.map((d) => LARGO[d]).join(", ");
  const refVisible = (r) => r.dias.some((d) => A.sel.includes(d));

  function bloqueGente() {
    const dias = DOW.map((d, i) => `<button type="button" class="haj-dia ${A.sel.includes(i) ? "on" : ""}" data-haj="dia" data-i="${i}" aria-pressed="${A.sel.includes(i)}">${d}</button>`).join("");
    const [lo, hi] = rango();
    const marcas = [], rejilla = [];
    for (let h = lo; h <= hi; h += 60) {
      marcas.push(`<span style="left:${pct(h)}%">${(h / 60) % 24 === 0 && h > 0 ? "00" : (h / 60) % 24}</span>`);
      if (h > lo && h < hi) rejilla.push(`<div class="haj-gl ${tramosTurno().some((t) => +t.inicio_min === h) ? "fuerte" : ""}" style="left:${pct(h)}%"></div>`);
    }
    const carriles = (A.datos.areas || []).map((a) => {
      const bases = tramosTurno().map((t) => {
        const vals = A.sel.map((d) => valorBase(d, a.id, t.id));
        const igual = vals.every((x) => x === vals[0]);
        const txt = igual ? (vals[0] === 1 ? "1 persona" : `${vals[0]} personas`) : vals.join(" / ");
        return `<div class="haj-base" style="left:calc(${pct(+t.inicio_min)}% + 2px);width:calc(${pct(+t.fin_min) - pct(+t.inicio_min)}% - 4px)">
          <span class="haj-tag">${esc(String(t.nombre).toUpperCase())} · ${esc(corto(+t.inicio_min))}–${esc(corto(+t.fin_min, true))}</span>
          <button type="button" class="haj-paso" data-haj="base" data-a="${a.id}" data-t="${t.id}" data-d="-1" aria-label="Una persona menos en ${esc(a.nombre)} por la ${esc(String(t.nombre).toLowerCase())}">−</button>
          <span class="haj-val ${igual ? "" : "dif"}">${esc(txt)}</span>
          <button type="button" class="haj-paso" data-haj="base" data-a="${a.id}" data-t="${t.id}" data-d="1" aria-label="Una persona más en ${esc(a.nombre)} por la ${esc(String(t.nombre).toLowerCase())}">+</button></div>`;
      }).join("");
      const refs = A.refs.map((r, i) => ({ r, i })).filter(({ r }) => r.area_id === Number(a.id) && refVisible(r)).map(({ r, i }) =>
        `<button type="button" class="haj-ref ${A.editRef === i ? "on" : ""}" style="left:${pct(r.ini)}%;width:${pct(r.fin) - pct(r.ini)}%" data-haj="ref" data-i="${i}"
          aria-label="Refuerzo de ${r.n} en ${esc(a.nombre)} de ${esc(hhmm(r.ini))} a ${esc(hhmm(r.fin))}. Tocar para cambiar">+${r.n} de ${esc(corto(r.ini))} a ${esc(corto(r.fin, true))}</button>`).join("");
      // Cuánta gente a la vez como mucho el primer día elegido: base de su turno + refuerzos.
      const d0 = A.sel[0];
      let pico = 0;
      for (let q = lo; q < hi; q += PASO) {
        const t = tramosTurno().find((x) => q >= +x.inicio_min && q < +x.fin_min);
        let c = t ? valorBase(d0, a.id, t.id) : 0;
        A.refs.forEach((r) => { if (r.area_id === Number(a.id) && r.dias.includes(d0) && q >= r.ini && q < r.fin) c += r.n; });
        pico = Math.max(pico, c);
      }
      return `<div class="haj-carril-n"><b>${esc(cap1(a.nombre))}</b><span>máximo ${pico === 1 ? "1 persona" : `${pico} personas`} a la vez</span></div>
        <div class="haj-carril">${rejilla.join("")}${bases}${refs}</div>
        <button type="button" class="haj-anadir" data-haj="ref-nuevo" data-a="${a.id}" aria-label="Añadir un refuerzo en ${esc(a.nombre)}">+ Refuerzo<small>alguien más unas horas</small></button>`;
    }).join("");

    const r = A.refs[A.editRef];
    const area = r && (A.datos.areas || []).find((a) => Number(a.id) === r.area_id);
    const editor = !r ? "" : `<div class="haj-editor">
      <div class="haj-fila"><b class="haj-ed-t">Refuerzo en ${esc(cap1(area?.nombre || ""))}</b>
        <b class="haj-horas">${esc(hhmm(r.ini))} a ${esc(hhmm(r.fin))}</b><span class="haj-nota">${esc(diasTxt(r.dias))}</span>
        <span class="hc-esp"></span><span class="haj-nota fuerte">Personas de más</span>
        <button type="button" class="haj-paso" data-haj="ref-n" data-d="-1" aria-label="Una persona menos">−</button>
        <span class="haj-num">${r.n}</span>
        <button type="button" class="haj-paso" data-haj="ref-n" data-d="1" aria-label="Una persona más">+</button></div>
      ${linea("ref", r.ini, r.fin)}
      ${r.ventFin > r.fin ? `<p class="haj-nota">Ahora entra cuando haga falta entre las ${esc(hhmm(r.ini))} y las ${esc(hhmm(r.ventFin))}. Si mueves las horas, quedará fijo en las que pongas.</p>` : ""}
      <div class="haj-fila"><button type="button" class="hc-b hc-pub" data-haj="ref-listo">Listo</button>
        <button type="button" class="hc-b haj-quitar" data-haj="ref-quitar">Quitar refuerzo</button>
        <span class="hc-esp"></span><span class="haj-nota">Arrastra los puntos · de 15 en 15 min</span></div></div>`;

    // Resumen del primer día elegido.
    const d0 = A.sel[0];
    let personas = 0, min = 0;
    (A.datos.areas || []).forEach((a) => tramosTurno().forEach((t) => { const v = valorBase(d0, a.id, t.id); personas += v; min += v * (+t.fin_min - +t.inicio_min); }));
    const refsDia = A.refs.filter((x) => x.dias.includes(d0));
    refsDia.forEach((x) => { min += x.n * (x.fin - x.ini); });
    const nRef = refsDia.reduce((s, x) => s + x.n, 0);
    const objetivo = Number(A.fac?.objetivo_pct) || 30;
    const puedeObj = !!A.fac?.puedeEditar;

    const diasSel = A.sel.length === 7 ? "toda la semana" : diasTxt(A.sel);
    return `<section class="haj-caja haj-gente"><div class="haj-fila"><h2>3 · Cuánta gente necesitas</h2></div>
      <ol class="haj-pasos">
        <li><b>Elige los días</b> que quieres cambiar (puedes marcar varios).</li>
        <li><b>En cada puesto, pon cuántas personas</b> hacen falta en la mañana y en la tarde con − y +.</li>
        <li><b>¿Hace falta alguien más solo unas horas?</b> (por ejemplo, al mediodía) Toca «+ Refuerzo» y elige las horas.</li>
      </ol>
      <div class="haj-fila">${dias}
        <button type="button" class="haj-atajo" data-haj="sel" data-v="0,1,2,3">Lun a jue</button>
        <button type="button" class="haj-atajo" data-haj="sel" data-v="4,5,6">Vie a dom</button>
        <button type="button" class="haj-atajo" data-haj="sel" data-v="0,1,2,3,4,5,6">Toda la semana</button></div>
      <div class="haj-fila haj-editando"><span>Estás cambiando: <b>${esc(diasSel)}</b></span><span class="hc-esp"></span>
        <span class="haj-ley"><i class="b"></i>Turno entero</span><span class="haj-ley"><i class="r"></i>Refuerzo (unas horas)</span></div>
      <div class="haj-carriles"><div></div><div class="haj-marcas">${marcas.join("")}</div><div></div>${carriles}</div>
      ${editor}
      <div class="haj-pie"><b>El ${esc(LARGO[d0])}: ${personas} ${personas === 1 ? "turno completo" : "turnos completos"} + ${nRef} ${nRef === 1 ? "refuerzo" : "refuerzos"} · unas ${String(Math.round(min / 6) / 10).replace(".", ",")} h de trabajo.</b>
        <span class="hc-esp"></span>
        ${A.fac ? `<span class="haj-nota fuerte">Objetivo de coste de personal</span>
          ${puedeObj ? `<button type="button" class="haj-paso" data-haj="obj" data-d="-1" aria-label="Bajar objetivo">−</button>` : ""}
          <span class="haj-num">${objetivo} %</span>
          ${puedeObj ? `<button type="button" class="haj-paso" data-haj="obj" data-d="1" aria-label="Subir objetivo">+</button>` : ""}` : ""}</div></section>`;
  }

  function bloqueEquipo() {
    const areas = A.datos.areas || [];
    const caps = new Map((A.caps?.data || []).map((w) => [String(w.id), w]));
    const vigente = (id) => {
      const hoy = A.desde;
      const c = (A.datos.contratos || []).find((x) => String(x.worker_id) === String(id) && x.desde <= hoy && (!x.hasta || x.hasta >= hoy));
      return c ? Number(c.horas_semana) : null;
    };
    const editar = puedeContrato();
    const filas = (A.datos.equipo || []).map((w) => {
      const c = caps.get(String(w.id));
      const suyas = c?.configurado ? (c.areas || []).map(String) : null;
      const botones = areas.map((a) => {
        const on = suyas ? suyas.includes(String(a.id)) : false;
        return `<button type="button" class="haj-skill ${on ? "on" : ""}" data-haj="skill" data-w="${w.id}" data-a="${a.id}" aria-pressed="${on}">${esc(cap1(a.nombre))}</button>`;
      }).join("");
      const actual = vigente(w.id);
      const nueva = A.contrato[w.id];
      const h = nueva ?? actual;
      const horas = editar
        ? `<button type="button" class="haj-paso" data-haj="horas" data-w="${w.id}" data-d="-1" aria-label="Una hora menos de contrato para ${esc(w.nombre || w.username)}">−</button>
           <span class="haj-num ${nueva != null && nueva !== actual ? "cambia" : ""}">${h == null ? "—" : h + " h"}</span>
           <button type="button" class="haj-paso" data-haj="horas" data-w="${w.id}" data-d="1" aria-label="Una hora más de contrato para ${esc(w.nombre || w.username)}">+</button>`
        : `<span class="haj-num">${h == null ? "—" : h + " h"}</span>`;
      const futuro = (A.datos.contratos || []).filter((x) => String(x.worker_id) === String(w.id) && x.desde > A.desde && !x.hasta)
        .sort((a, b) => String(a.desde).localeCompare(String(b.desde)))[0];
      const completo = String(w.nombre || w.username || "").trim();
      const pila = completo.split(/\s+/)[0] || completo;
      return `<span class="haj-pers" title="${esc(completo)}"><span class="haj-nl">${esc(completo)}</span><span class="haj-nc">${esc(pila)}</span>${suyas ? "" : '<small>sin configurar: puede todo</small>'}${futuro ? `<small>${esc(Number(futuro.horas_semana) + " h desde el " + String(futuro.desde).split("-").reverse().join("/"))}</small>` : ""}</span>
        <div class="haj-fila">${botones}</div><div class="haj-horas-c">${horas}</div>`;
    }).join("");
    const cambios = Object.entries(A.contrato).filter(([id, hh]) => hh !== vigente(id));
    const barra = !cambios.length ? "" : `<div class="haj-contrato">
      <b>${cambios.length === 1 ? "1 contrato cambia" : `${cambios.length} contratos cambian`}</b>
      <label>desde el <input type="date" data-haj-desde value="${esc(A.desde)}"></label>
      <span class="haj-nota">El anterior se cierra el día antes y queda en el historial.</span><span class="hc-esp"></span>
      <button type="button" class="hc-b" data-haj="contrato-deshacer">Deshacer</button>
      <button type="button" class="hc-b hc-pub" data-haj="contrato-guardar">Guardar contratos</button></div>`;
    return `<section class="haj-caja"><div class="haj-fila haj-base-l"><h2>4 · Equipo</h2>
      <span class="haj-nota">Qué puestos sabe hacer cada persona y sus horas de contrato (es el mismo dato que su ficha de trabajador). «Rellenar huecos» lo respeta.</span></div>
      <div class="haj-equipo"><span class="haj-th">PERSONA</span><span class="haj-th">PUESTOS QUE HACE</span><span class="haj-th c">HORAS DE CONTRATO</span>${filas}</div>
      ${barra}</section>`;
  }

  // El editor de un refuerzo sale debajo de los carriles: se trae a la vista al abrirlo.
  const verEditor = () => requestAnimationFrame(() => document.querySelector("#view .haj-gente .haj-editor")?.scrollIntoView({ block: "nearest", behavior: "smooth" }));

  // ── Acciones ─────────────────────────────────────────────────────────────
  function cambiarBase(area, tramo, d) {
    const ref = valorBase(A.sel[0], area, tramo);
    const v = Math.max(0, ref + d);
    for (const dow of A.sel) {
      const k = `${dow}|${area}|${tramo}`;
      const o = A.bases.get(k) || { minimo: 0, objetivo: null };
      A.bases.set(k, { minimo: v, objetivo: o.objetivo == null ? null : Math.max(v, o.objetivo) });
    }
    guardarNecesidades(); pintar();
  }

  async function guardarSkill(w) {
    const c = (A.caps?.data || []).find((x) => String(x.id) === String(w));
    if (!c) return;
    guardarLuego("cap" + w, async () => {
      try {
        await apiSend("PUT", `/api/horarios/capacidades/${encodeURIComponent(w)}`, { areas: (c.areas || []).map(Number), local: A.local });
      } catch (e) {
        // Si el servidor no lo acepta, que la pantalla vuelva a enseñar lo que hay de verdad
        // guardado en vez de un botón encendido que no se ha guardado.
        A.caps = await apiRaw(`/api/horarios/capacidades?local=${encodeURIComponent(A.local)}`).catch(() => A.caps);
        pintar();
        throw e;
      }
    }, 500);
  }

  async function guardarContratos() {
    const cambios = Object.entries(A.contrato);
    A.estado = "guardando"; pintarEstado();
    try {
      // Uno a uno y sin parar al primer fallo: si a una persona no se le puede guardar, las
      // demás sí se guardan y su cambio se queda en pantalla con el motivo.
      const fallos = [];
      for (const [id, horas] of cambios) {
        const prev = (A.datos.contratos || []).find((x) => String(x.worker_id) === String(id) && !x.hasta);
        try {
          await apiSend("POST", "/api/horarios/contrato", { worker_id: Number(id), horas_semana: horas, desde: A.desde,
            dias_semana: prev?.dias_semana || null });
          delete A.contrato[id];
        } catch (e) {
          const w = (A.datos.equipo || []).find((x) => String(x.id) === String(id));
          fallos.push(`${w?.nombre || id}: ${e.message}`);
        }
      }
      if (fallos.length) throw new Error(fallos.join(" · "));
      const pl = await apiRaw(`/api/horarios/plantilla?local=${encodeURIComponent(A.local)}`);
      A.datos = { ...A.datos, contratos: pl.contratos };
      A.estado = "guardado"; A.error = "";
    } catch (e) {
      A.estado = "error"; A.error = e.message;
      const pl = await apiRaw(`/api/horarios/plantilla?local=${encodeURIComponent(A.local)}`).catch(() => null);
      if (pl) A.datos = { ...A.datos, contratos: pl.contratos };
    }
    pintar();
  }

  document.addEventListener("click", async (e) => {
    // «Ajustes» del cuadrante abre esta pantalla (la configuración de antes sigue en «Más ajustes»).
    const abre = e.target.closest?.('#view .hc [data-act="hor-config"]');
    if (abre && !A.abierto) { e.preventDefault(); e.stopPropagation(); abrir(); return; }
    const b = e.target.closest?.("#view .haj [data-haj]");
    if (!b) return;
    const k = b.dataset.haj, i = Number(b.dataset.i);
    if (k === "volver") { A.abierto = false; loadHorarios(); return; }
    if (k === "fest-add" || k === "fest-del") {
      try {
        if (k === "fest-add") await apiSend("POST", "/api/horarios/festivos", { local: A.local, dia: document.getElementById("hajFestDia").value, nombre: document.getElementById("hajFestNom").value });
        else await apiSend("DELETE", `/api/horarios/festivos/${b.dataset.id}`);
        A.fest = await apiRaw(`/api/horarios/festivos?local=${encodeURIComponent(A.local)}`);
        A.estado = "guardado"; pintar();
      } catch (err) { A.estado = "error"; A.error = err.message; pintarEstado(); }
      return;
    }
    if (k === "mas") { A.abierto = false; horConfig(); return; }
    if (k === "area-nueva") { A.datos.areas.push({ id: null, nombre: `Puesto ${A.datos.areas.length + 1}` }); guardarAreas(); pintar(); return; }
    if (k === "area-quitar") {
      const a = A.datos.areas[i];
      if (A.datos.areas.length < 2) { A.estado = "error"; A.error = "Tiene que quedar al menos un puesto."; pintarEstado(); return; }
      if (!(await confirmModal(`¿Quitar el puesto «${cap1(a.nombre)}»? Deja de salir en el cuadrante; los horarios ya hechos no se tocan.`, { ok: "Quitar puesto", danger: true }))) return;
      A.datos.areas.splice(i, 1); A.refs = A.refs.filter((r) => r.area_id !== Number(a.id));
      guardarAreas(); pintar(); return;
    }
    if (k === "tramo") { A.editTramo = A.editTramo === i ? -1 : i; A.editRef = -1; pintar(); return; }
    if (k === "tramo-nuevo") {
      const [, hi] = rango();
      A.datos.tramos.push({ id: null, nombre: `Turno ${tramosTurno().length + 1}`, inicio_min: Math.min(hi, 20 * 60) - 240, fin_min: Math.min(hi, 20 * 60), tipo: "turno" });
      A.editTramo = A.datos.tramos.length - 1; guardarTramos(); pintar(); return;
    }
    if (k === "tramo-listo") { A.editTramo = -1; pintar(); return; }
    if (k === "tramo-quitar") {
      const t = A.datos.tramos[A.editTramo];
      if (!(await confirmModal(`¿Quitar el turno «${cap1(t.nombre)}»? Los horarios ya hechos no se tocan.`, { ok: "Quitar turno", danger: true }))) return;
      A.datos.tramos.splice(A.editTramo, 1); A.editTramo = -1; guardarTramos(); pintar(); return;
    }
    if (k === "dia") {
      const s = A.sel.includes(i) ? A.sel.filter((x) => x !== i) : [...A.sel, i].sort();
      if (s.length) { A.sel = s; A.editRef = -1; pintar(); }
      return;
    }
    if (k === "sel") { A.sel = b.dataset.v.split(",").map(Number); A.editRef = -1; pintar(); return; }
    if (k === "base") { cambiarBase(Number(b.dataset.a), Number(b.dataset.t), Number(b.dataset.d)); return; }
    if (k === "ref") { A.editRef = A.editRef === i ? -1 : i; A.editTramo = -1; pintar(); verEditor(); return; }
    if (k === "ref-nuevo") {
      A.refs.push({ area_id: Number(b.dataset.a), ini: 13 * 60, fin: 16 * 60, ventFin: 16 * 60, n: 1, etiqueta: null, dias: A.sel.slice() });
      A.editRef = A.refs.length - 1; guardarNecesidades(); pintar(); verEditor(); return;
    }
    if (k === "ref-n") { const r = A.refs[A.editRef]; r.n = Math.max(1, r.n + Number(b.dataset.d)); guardarNecesidades(); pintar(); return; }
    if (k === "ref-listo") { A.editRef = -1; pintar(); return; }
    if (k === "ref-quitar") { A.refs.splice(A.editRef, 1); A.editRef = -1; guardarNecesidades(); pintar(); return; }
    if (k === "obj") {
      A.fac.objetivo_pct = Math.min(60, Math.max(10, (Number(A.fac.objetivo_pct) || 30) + Number(b.dataset.d)));
      guardarLuego("obj", () => apiSend("PUT", "/api/horarios/facturacion", { local: A.local, coste_hora: A.fac.coste_hora, objetivo_pct: A.fac.objetivo_pct }));
      pintar(); return;
    }
    if (k === "skill") {
      const c = (A.caps?.data || []).find((x) => String(x.id) === b.dataset.w);
      if (!c) return;
      // Sin configurar = puede todo. Al tocar el primer puesto se configura con solo ese.
      const actuales = c.configurado ? (c.areas || []).map(String) : [];
      c.areas = actuales.includes(b.dataset.a) ? actuales.filter((x) => x !== b.dataset.a) : [...actuales, b.dataset.a];
      c.configurado = true;
      guardarSkill(b.dataset.w); pintar(); return;
    }
    if (k === "horas") {
      const w = b.dataset.w;
      const actual = (A.datos.contratos || []).find((x) => String(x.worker_id) === w && x.desde <= A.desde && (!x.hasta || x.hasta >= A.desde));
      const base = A.contrato[w] ?? (actual ? Number(actual.horas_semana) : 40);
      A.contrato[w] = Math.min(60, Math.max(1, base + Number(b.dataset.d)));
      pintar(); return;
    }
    if (k === "contrato-deshacer") { A.contrato = {}; pintar(); return; }
    if (k === "contrato-guardar") { guardarContratos(); return; }
  }, true);

  document.addEventListener("change", (e) => {
    const i = e.target.closest?.("[data-haj-area]");
    if (i) { const a = A.datos.areas[Number(i.dataset.hajArea)]; const v = i.value.trim(); if (v && a) { a.nombre = v; guardarAreas(); } return; }
    const tn = e.target.closest?.("[data-haj-tramo-nombre]");
    if (tn) { const t = A.datos.tramos[A.editTramo]; const v = tn.value.trim(); if (v && t) { t.nombre = v; guardarTramos(); pintar(); } return; }
    const d = e.target.closest?.("[data-haj-desde]");
    if (d && /^\d{4}-\d{2}-\d{2}$/.test(d.value)) A.desde = d.value;
  });

  // Líneas del tiempo (horas de un turno o de un refuerzo): el punto más cercano sigue al dedo.
  let arr = null;
  function valor(l, x) {
    const lo = Number(l.dataset.lo), hi = Number(l.dataset.hi), r = l.getBoundingClientRect();
    return Math.round((lo + Math.min(1, Math.max(0, (x - r.left) / r.width)) * (hi - lo)) / PASO) * PASO;
  }
  function objeto(que) { return que === "tramo" ? A.datos.tramos[A.editTramo] : A.refs[A.editRef]; }
  function mover(que, extremo, v) {
    const o = objeto(que);
    if (!o) return;
    if (que === "tramo") {
      if (extremo === 0) o.inicio_min = Math.min(v, +o.fin_min - PASO); else o.fin_min = Math.max(v, +o.inicio_min + PASO);
    } else {
      if (extremo === 0) o.ini = Math.min(v, o.fin - PASO); else o.fin = Math.max(v, o.ini + PASO);
      o.ventFin = o.fin;                // al moverlo queda fijo en esas horas
    }
  }
  document.addEventListener("pointerdown", (e) => {
    const l = e.target.closest?.("#view .haj [data-haj-linea]");
    if (!l) return;
    e.preventDefault();
    const que = l.dataset.hajLinea, o = objeto(que), v = valor(l, e.clientX);
    if (!o) return;
    const [f, fin] = que === "tramo" ? [+o.inicio_min, +o.fin_min] : [o.ini, o.fin];
    arr = { que, ext: Math.abs(v - f) <= Math.abs(v - fin) ? 0 : 1 };
    try { l.setPointerCapture(e.pointerId); } catch { /* sin captura también funciona */ }
    mover(que, arr.ext, v); pintar();
  });
  document.addEventListener("pointermove", (e) => {
    if (!arr) return;
    const l = document.querySelector(`#view .haj [data-haj-linea="${arr.que}"]`);
    if (l) { mover(arr.que, arr.ext, valor(l, e.clientX)); pintar(); }
  });
  const soltar = () => { if (!arr) return; const q = arr.que; arr = null; if (q === "tramo") guardarTramos(); else guardarNecesidades(); };
  document.addEventListener("pointerup", soltar);
  document.addEventListener("pointercancel", soltar);

  // Salir de Horarios o cambiar de local cierra Ajustes (el siguiente «Ajustes» vuelve a leer).
  setInterval(() => { if (A.abierto && (CURRENT !== "horarios" || HOR.local !== A.local)) A.abierto = false; }, 1000);
})();
