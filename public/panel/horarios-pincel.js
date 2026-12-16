"use strict";
/* Horarios · modo pincel (tablet y ordenador).
 *
 * Hacer el cuadrante con el dedo: se toca un nombre de la barra de abajo y luego las casillas
 * donde trabaja. Otra vez la misma casilla, se quita. No sustituye nada de lo que ya había:
 *
 *  - Sin nadie elegido, la rejilla se comporta EXACTAMENTE igual que antes (el «+», tocar un
 *    turno para editarlo, arrastrar). El pincel solo intercepta el toque cuando hay alguien
 *    elegido o la goma activa.
 *  - No hay endpoints nuevos: se crean, mueven y borran asignaciones con los de siempre
 *    (POST/DELETE /api/horarios/asignacion), con las mismas validaciones del servidor.
 *  - Solo se pinta en la vista semanal por áreas y en una semana editable (borrador o sin
 *    semana). Una semana publicada se sigue cambiando con «Nueva versión».
 *
 * Se engancha envolviendo renderHorarios() de app.js, que es una función global.
 */
(function () {
  if (typeof renderHorarios !== "function") return;

  const PASO = 15;                                   // la línea del tiempo salta de 15 en 15 min
  const P = window.HOR_PINCEL = {
    sel: null,              // id de la persona elegida, "__goma" o null
    tipo: "turno",          // turno | partido | refuerzo
    refuerzo: [13 * 60, 16 * 60],
    partido: [[12 * 60, 16 * 60], [20 * 60, 24 * 60]],
    pila: [],               // deshacer: cada entrada es una lista de operaciones inversas
    idNuevo: new Map(),     // id antiguo → id nuevo, cuando deshacer vuelve a crear un turno
    caps: null, capsLocal: "",
    mirar: null,            // persona que se está mirando (mantener pulsado)
    ocupado: false,
    aviso: "",
    prop: null,             // propuesta de «Rellenar huecos»: lista de turnos aún no guardados
    propInfo: null,
  };

  // ── Cuándo se pinta ──────────────────────────────────────────────────────
  const visible = () => typeof CURRENT !== "undefined" && CURRENT === "horarios" && HOR && HOR.local
    && HOR.periodo === "semana" && HOR.vista === "areas" && horEditable();

  // Los avisos llegan después de pintar la rejilla: al llegar se vuelven a poner los «falta».
  if (typeof horAvisosHtml === "function") {
    const avisos = horAvisosHtml;
    window.horAvisosHtml = function () { queueMicrotask(decorar); return avisos.apply(this, arguments); };
  }

  const base = renderHorarios;
  window.renderHorarios = function () {
    const html = base.apply(this, arguments);
    if (!visible()) { if (P.sel) P.sel = null; return html; }
    cargarCapacidades();
    // El HTML se coloca justo después de volver de aquí: los retoques sobre el DOM van en una
    // microtarea para encontrarlo ya pintado.
    queueMicrotask(decorar);
    return html + `<div id="horPincel" class="horp">${bandeja()}</div>`;
  };

  // ── Datos ─────────────────────────────────────────────────────────────────
  const tramosTurno = () => (HOR.tramos || []).filter((t) => String(t.tipo || "turno") !== "descanso");
  const nombre = (w) => w.nombre || w.username || "—";
  const persona = (id) => (HOR.equipo || []).find((w) => String(w.id) === String(id));
  const balance = (id) => (HOR.operativa?.personas || []).find((p) => String(p.worker_id) === String(id));
  const turnosDe = (id) => (HOR.asignaciones || []).filter((a) => String(a.worker_id) === String(id) && (a.tipo || "turno") === "turno");
  const ausente = (id, dia) => (HOR.ausencias || []).find((a) => String(a.worker_id) === String(id) && a.desde <= dia && a.hasta >= dia);
  const horas = (min) => { const h = Math.floor(min / 60), m = Math.round(min % 60); return m ? `${h} h ${m}` : `${h} h`; };
  const hhmm = (min) => { const n = ((Math.round(min) % 1440) + 1440) % 1440; return `${Math.floor(n / 60)}:${String(n % 60).padStart(2, "0")}`; };
  const hFin = (min) => (min % 1440 === 0 && min > 0 ? "00:00" : hhmm(min));
  const franja = (f, e) => `${hhmm(f)} a ${hFin(e)}`;

  function puede(workerId, areaId) {
    const c = P.caps;
    if (!c || P.capsLocal !== HOR.local) return true;
    const w = (c.data || []).find((x) => String(x.id) === String(workerId));
    if (!w || !w.configurado) return true;           // sin configurar = puede todo, como el generador
    return (w.areas || []).map(String).includes(String(areaId));
  }
  async function cargarCapacidades() {
    if (P.capsLocal === HOR.local || P.cargandoCaps) return;
    P.cargandoCaps = true;
    try { P.caps = await apiRaw(`/api/horarios/capacidades?local=${encodeURIComponent(HOR.local)}`); P.capsLocal = HOR.local; decorar(); }
    catch { P.caps = null; P.capsLocal = HOR.local; }
    finally { P.cargandoCaps = false; }
  }

  // Rango de la línea del tiempo: de la primera hora de apertura al cierre del último turno.
  function rango() {
    const t = tramosTurno();
    if (!t.length) return [8 * 60, 24 * 60];
    const lo = Math.floor(Math.min(...t.map((x) => +x.inicio_min)) / 60) * 60;
    const hi = Math.ceil(Math.max(...t.map((x) => +x.fin_min)) / 60) * 60;
    return [Math.max(0, lo), Math.min(30 * 60, Math.max(hi, lo + 60))];
  }

  // ── La bandeja ───────────────────────────────────────────────────────────
  function ayuda() {
    if (P.aviso) return { txt: P.aviso, cls: "aviso" };
    if (P.mirar) {
      const w = persona(P.mirar);
      const dias = new Set(turnosDe(P.mirar).map((a) => a.dia));
      const libres = (HOR.dias || []).filter((d) => !dias.has(d)).map((d) => WD[(HOR.dias || []).indexOf(d)].toLowerCase());
      const b = balance(P.mirar);
      return { txt: `${w ? nombre(w) : ""} · ${horas(b?.minutos || 0)}${b?.objetivo_min != null ? " de " + horas(b.objetivo_min) : ""} · ${libres.length ? "libra " + libres.join(", ") : "sin días libres"}`, cls: "mira" };
    }
    if (P.sel === "__goma") return { txt: "Modo borrar: toca una casilla para vaciarla. Toca «Borrar» otra vez para salir.", cls: "goma" };
    if (P.sel && P.tipo === "refuerzo") {
      const pend = [];
      for (const [k, o] of faltas()) {
        if (!o.r) continue;
        const [dia, , area] = k.split("|");
        const an = (HOR.areas || []).find((x) => String(x.id) === area)?.nombre || "";
        const i = (HOR.dias || []).indexOf(dia);
        o.refs.forEach((r) => pend.push(`${cap(String(an).toLowerCase())} ${i >= 0 ? WD[i].toLowerCase() : dia} ${hhmm(r.ventana_inicio_min)}–${hFin(r.ventana_inicio_min + r.duracion_min)}`));
      }
      if (pend.length) return { txt: `Poniendo a ${nombre(persona(P.sel) || {})} de refuerzo · pendientes: ${pend.slice(0, 3).join(", ")}${pend.length > 3 ? ` y ${pend.length - 3} más` : ""} · al tocar la casilla entra en esas horas`, cls: "on" };
    }
    if (P.sel) {
      const w = persona(P.sel);
      const que = P.tipo === "turno" ? "turno completo" : P.tipo === "refuerzo" ? "refuerzo " + franja(...P.refuerzo) : "partido " + P.partido.map((s) => franja(...s)).join(" + ");
      return { txt: `Poniendo a ${w ? nombre(w) : ""} · ${que} · toca las casillas (otra vez = quitar)`, cls: "on" };
    }
    return { txt: "1 · Toca un nombre de abajo.  2 · Toca las casillas donde trabaja.  Toca el nombre de una fila para ponerlo toda la semana.", cls: "" };
  }

  function bandeja() {
    const a = ayuda();
    const tipos = [["turno", "Turno completo"], ["partido", "Partido"], ["refuerzo", "Refuerzo"]]
      .map(([k, n]) => `<button type="button" class="horp-tipo ${P.tipo === k ? "on" : ""}" data-horp-tipo="${k}" aria-pressed="${P.tipo === k}">${n}</button>`).join("");
    const gente = (HOR.equipo || []).map((w) => {
      const b = balance(w.id);
      const min = b?.minutos || 0, obj = b?.objetivo_min;
      const est = obj == null ? "" : min > obj ? "pasa" : min === obj ? "justo" : "falta";
      const on = String(P.sel) === String(w.id);
      return `<button type="button" class="horp-per ${on ? "on" : ""}" data-horp-per="${w.id}" aria-pressed="${on}"
        aria-label="${esc(nombre(w))}: ${esc(horas(min))}${obj != null ? " de " + esc(horas(obj)) : ""}. Toca para elegir, mantén pulsado para ver su semana"${horTono((P.caps?.data || []).find((x) => String(x.id) === String(w.id))?.principal)}>
        <span>${esc(nombre(w))}</span><span class="horp-h ${est}">${esc(horas(min).replace(" h", ""))}${obj != null ? "/" + esc(horas(obj)) : " h"}</span></button>`;
    }).join("");
    return `
      <div class="horp-ayuda ${a.cls}" role="status">${esc(a.txt)}</div>
      <div class="horp-fila"><span class="horp-et">Tipo</span>${tipos}
        <span class="horp-esp"></span>
        <button type="button" class="btn sm horp-rellenar" data-horp="rellenar">${P.prop ? "Otra propuesta" : "Rellenar huecos"}</button></div>
      ${P.prop ? `<div class="horp-prop">
        <span>${esc(textoPropuesta())}</span><span class="horp-esp"></span>
        <button type="button" class="btn sm" data-horp="prop-descartar">Descartar</button>
        <button type="button" class="btn sm primary" data-horp="prop-aceptar" ${P.prop.length ? "" : "disabled"}>Aceptar propuesta</button></div>` : ""}
      ${P.tipo !== "turno" ? linea() : ""}
      <div class="horp-fila"><span class="horp-et">Equipo</span><div class="horp-gente">${gente || '<span class="mut">No hay nadie en la plantilla de este local.</span>'}</div>
        ${P.pila.length ? '<button type="button" class="btn sm" data-horp="deshacer">↶ Deshacer</button>' : ""}
        <button type="button" class="horp-goma ${P.sel === "__goma" ? "on" : ""}" data-horp="goma" aria-pressed="${P.sel === "__goma"}">Borrar</button></div>`;
  }

  // La línea del tiempo de partidos y refuerzos: se arrastran los puntos o se toca la línea.
  function linea() {
    const [lo, hi] = rango();
    const pct = (v) => ((v - lo) / (hi - lo)) * 100;
    const segs = P.tipo === "refuerzo" ? [P.refuerzo] : P.partido;
    const barras = segs.map(([f, e]) => `<div class="horp-barra" style="left:${pct(f)}%;width:${pct(e) - pct(f)}%"></div>`).join("");
    const puntos = segs.flatMap(([f, e]) => [f, e]).map((v, i) =>
      `<div class="horp-punto" data-i="${i}" style="left:${pct(v)}%"><span>${i % 2 ? hFin(v) : hhmm(v)}</span></div>`).join("");
    const marcas = [];
    for (let h = lo; h <= hi; h += 60) marcas.push(`<span style="left:${pct(h)}%">${(h / 60) % 24 === 0 ? "00" : (h / 60) % 24}</span>`);
    const total = segs.reduce((n, [f, e]) => n + e - f, 0);
    return `<div class="horp-linea-wrap">
      <div class="horp-linea-txt">${P.tipo === "refuerzo" ? "Refuerzo" : "Partido"} ${esc(segs.map(([f, e]) => franja(f, e)).join(" + "))} · ${esc(horas(total))}
        <span class="mut">· arrastra los puntos o toca la línea</span></div>
      <div class="horp-linea" data-horp-linea>${'<div class="horp-riel"></div>' + barras + puntos}<div class="horp-marcas">${marcas.join("")}</div></div></div>`;
  }

  function repintarBandeja() {
    const el = document.getElementById("horPincel");
    if (el) el.innerHTML = bandeja();
    decorar();
  }

  // Lo que falta en cada casilla, sacado de los avisos «bajo mínimo» del servidor: los mismos
  // números que salen en «Cosas a tener en cuenta», puestos donde se ven.
  function faltas() {
    const out = new Map();
    const c = HOR.conflictos;
    if (!c) return out;
    for (const x of [...(c.bloquean || []), ...(c.avisan || [])]) {
      if (x.tipo !== "bajo_minimo" || x.area_id == null || !(Number(x.falta) > 0)) continue;
      let tramoId = x.tramo_id;
      if (x.refuerzo) {
        const ini = x.refuerzo.ventana_inicio_min;
        tramoId = tramoDe([ini, ini + x.refuerzo.duracion_min])?.id;
      }
      const k = `${x.dia}|${tramoId}|${x.area_id}`;
      const o = out.get(k) || { t: 0, r: 0, refs: [] };
      if (x.refuerzo) { o.r += Number(x.falta); o.refs.push(x.refuerzo); } else o.t += Number(x.falta);
      out.set(k, o);
    }
    return out;
  }

  // ── Retoques sobre la rejilla ya pintada ─────────────────────────────────
  function decorar() {
    const raiz = document.getElementById("view");
    if (!raiz || !document.getElementById("horPincel")) return;
    raiz.classList.toggle("horp-activo", !!P.sel);
    const sel = P.sel && P.sel !== "__goma" ? P.sel : null;
    const quien = P.mirar || sel;
    const suyos = quien ? new Set(turnosDe(quien).map((a) => `${a.dia}|${a.tramo_id}|${a.area_id}`)) : null;
    const huecos = faltas();
    raiz.querySelectorAll("[data-horcell][data-tramo]").forEach((c) => {
      const clave = `${c.dataset.dia}|${c.dataset.tramo}|${c.dataset.area}`;
      c.querySelectorAll(".horp-falta").forEach((n) => n.remove());
      const f = huecos.get(clave);
      c.classList.toggle("horp-hueco", !!f);
      if (f) {
        const t = document.createElement("span");
        t.className = "horp-falta";
        t.textContent = "falta " + [f.t ? String(f.t) : "", f.r ? f.r + "R" : ""].filter(Boolean).join(" + ");
        c.appendChild(t);
      }
      c.classList.toggle("horp-suyo", !!suyos && suyos.has(clave));
      c.classList.toggle("horp-apagado", !!P.mirar && !suyos.has(clave));
      c.classList.toggle("horp-nopuede", !!sel && !P.mirar && !puede(sel, c.dataset.area));
      const aus = sel ? ausente(sel, c.dataset.dia) : null;
      c.classList.toggle("horp-ausente", !!aus);
      if (aus) c.setAttribute("data-horp-aus", cap(aus.tipo || "ausencia")); else c.removeAttribute("data-horp-aus");
    });
    // Los nombres de la propuesta, con borde discontinuo, en su casilla.
    raiz.querySelectorAll("[data-horp-prop-caja]").forEach((n) => n.remove());
    (P.prop || []).forEach((a, i) => {
      const t = a.tramo_id ?? tramoDe([+a.inicio_min, +a.fin_min])?.id;
      const c = raiz.querySelector(`[data-horcell][data-dia="${a.dia}"][data-tramo="${t}"][data-area="${a.area_id}"]`);
      if (!c) return;
      const tramo = tramosTurno().find((x) => String(x.id) === String(t));
      const otraHora = !tramo || +tramo.inicio_min !== +a.inicio_min || +tramo.fin_min !== +a.fin_min;
      const caja = document.createElement("span");
      caja.className = "horp-propc";
      caja.setAttribute("data-horp-prop-caja", "");
      caja.innerHTML = `<button type="button" class="horp-prop-chip" data-horp-prop="${i}"${horTono(a.area_id)}
          title="${esc(a.porque || "")}" aria-label="Fijar a ${esc(a.nombre || "")}">${otraHora ? `<span class="hf">${esc(hhmm(a.inicio_min) + "–" + hFin(a.fin_min))}</span>` : ""}${esc(a.nombre || "")}</button><button type="button" class="horp-prop-x" data-horp-prop="${i}" data-horp-quitar aria-label="Quitar la propuesta de ${esc(a.nombre || "")}">×</button>`;
      c.insertBefore(caja, c.querySelector(".hormas, .horp-falta"));
    });
    // La etiqueta de la fila: tachada si la persona elegida no hace ese puesto.
    raiz.querySelectorAll(".hortramo:not(.desc) .horarea").forEach((lbl) => {
      const sig = lbl.nextElementSibling;
      const area = sig?.dataset?.area;
      lbl.classList.toggle("horp-fila-nopuede", !!sel && !!area && !puede(sel, area));
      lbl.classList.toggle("horp-fila-toque", !!sel && !!area);
    });
  }

  // ── Escribir en el servidor ──────────────────────────────────────────────
  const destino = () => (HOR.semana?.id ? { semana_id: HOR.semana.id } : { local: HOR.local, lunes: (HOR.dias || [])[0] });
  const idReal = (id) => { let x = id; while (P.idNuevo.has(String(x))) x = P.idNuevo.get(String(x)); return x; };

  async function crear(datos) {
    const r = await apiSend("POST", "/api/horarios/asignacion", { ...destino(), tipo: "turno", ...datos });
    if (r.semana) HOR.semana = r.semana;
    if (r.aviso?.mensaje) P.aviso = r.aviso.mensaje;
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
      HOR = { ...HOR, ...j, conflictos: null };
      const v = document.getElementById("view");
      const y = window.scrollY;
      v.innerHTML = renderHorarios();
      window.scrollTo(0, y);
      if (HOR.semana && typeof horConflictos === "function") horConflictos(true);
    } catch (e) { if (e.message !== "noauth") toast("No se pudo actualizar: " + e.message); }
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

  async function ponerEn(dia, tramoId, areaId, workerId, deshacer) {
    const tramo = tramosTurno().find((t) => String(t.id) === String(tramoId));
    if (!tramo) return;
    // Un refuerzo en una casilla que tiene uno pendiente entra justo en las horas que pide
    // («falta 1R»): cuenta como cubierto si dura lo configurado y cae dentro de su horquilla.
    const pend = P.tipo === "refuerzo" ? (faltas().get(`${dia}|${tramoId}|${areaId}`)?.refs || [])[0] : null;
    const segs = P.tipo === "turno" ? [[+tramo.inicio_min, +tramo.fin_min]]
      : P.tipo === "refuerzo" ? [pend ? [pend.ventana_inicio_min, pend.ventana_inicio_min + pend.duracion_min] : P.refuerzo.slice()]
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
    P.aviso = "";
    const enCelda = (HOR.asignaciones || []).filter((a) => a.dia === dia && String(a.tramo_id) === String(tramoId)
      && String(a.area_id) === String(areaId) && (a.tipo || "turno") === "turno");
    const deshacer = [];
    P.ocupado = true;
    try {
      if (P.sel === "__goma") {
        for (const a of enCelda) { await borrar(a.id); deshacer.push({ op: "crear", datos: copia(a), id: a.id }); }
      } else {
        const aus = ausente(P.sel, dia);
        if (aus) { P.aviso = `${nombre(persona(P.sel) || {})} no está disponible ese día (${aus.tipo || "ausencia"}).`; repintarBandeja(); return; }
        const mios = enCelda.filter((a) => String(a.worker_id) === String(P.sel));
        if (mios.length) for (const a of mios) { await borrar(a.id); deshacer.push({ op: "crear", datos: copia(a), id: a.id }); }
        else await ponerEn(dia, tramoId, areaId, P.sel, deshacer);
      }
    } catch (e) { if (e.message !== "noauth") P.aviso = e.message; }
    finally {
      P.ocupado = false;
      if (deshacer.length) P.pila.push(deshacer.reverse());
      if (P.pila.length > 30) P.pila.shift();
      await refrescar();
    }
  }

  // Tocar el nombre de una fila: la persona elegida, los 7 días en ese puesto y turno.
  async function llenarFila(tramoId, areaId) {
    if (P.ocupado || !P.sel || P.sel === "__goma") return;
    P.aviso = "";
    const deshacer = [];
    let saltados = 0;
    P.ocupado = true;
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
      if (saltados) P.aviso = `Puesto toda la semana. ${saltados === 1 ? "Se ha saltado 1 día" : `Se han saltado ${saltados} días`} en que no está disponible.`;
    } catch (e) { if (e.message !== "noauth") P.aviso = e.message; }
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
      P.aviso = "Cambio deshecho.";
    } catch (e) { if (e.message !== "noauth") P.aviso = "No se pudo deshacer: " + e.message; }
    finally { P.ocupado = false; await refrescar(); }
  }

  // ── Rellenar huecos ──────────────────────────────────────────────────────
  // Pide al generador SOLO lo que falta (respeta lo ya puesto) y lo enseña en la rejilla con
  // borde discontinuo. Nada se guarda hasta fijar un nombre o aceptar la propuesta. Volver a
  // pedir intenta no repetir a la misma persona en el mismo sitio.
  function textoPropuesta() {
    const n = P.prop.length, f = P.propInfo?.faltan || 0;
    return `Propuesta: ${n} ${n === 1 ? "turno" : "turnos"} (borde discontinuo). Toca un nombre para fijarlo, la × para quitarlo.`
      + (f ? ` Quedan ${f} ${f === 1 ? "hueco" : "huecos"} sin nadie posible.` : n ? " Cubre todos los mínimos." : "");
  }
  async function rellenar() {
    if (P.ocupado) return;
    P.ocupado = true; P.aviso = "Buscando a quién poner…"; repintarBandeja();
    const evitar = (P.prop || []).map((a) => `${a.dia}|${a.area_id}|${a.worker_id}`).concat(P.propInfo?.evitar || []);
    try {
      const j = await apiSend("POST", "/api/horarios/generar", { local: HOR.local, lunes: HOR.lunes, rellenar: true, evitar });
      P.prop = j.asignaciones || [];
      P.propInfo = { faltan: (j.sinCubrir || []).filter((x) => x.obligatorio).length, evitar, quitadas: 0, capacidad: j.resumen?.capacidad?.mensaje || "" };
      P.aviso = P.propInfo.capacidad || "";
      if (!P.prop.length && !P.propInfo.faltan) { P.prop = null; P.aviso = "No hay huecos por cubrir: los mínimos ya están puestos."; }
    } catch (e) { if (e.message !== "noauth") P.aviso = e.message; }
    finally { P.ocupado = false; repintarBandeja(); }
  }
  async function fijarPropuesta(i) {
    const a = P.prop?.[i];
    if (!a || P.ocupado) return;
    P.ocupado = true;
    try {
      const n = await crear({ worker_id: a.worker_id, dia: a.dia, area_id: a.area_id, tramo_id: a.tramo_id ?? tramoDe([a.inicio_min, a.fin_min])?.id,
        inicio_min: a.inicio_min, fin_min: a.fin_min });
      P.prop.splice(i, 1);
      if (n) P.pila.push([{ op: "borrar", id: n.id }]);
    } catch (e) { if (e.message !== "noauth") P.aviso = e.message; }
    finally { P.ocupado = false; await refrescar(); }
  }
  async function aceptarPropuesta() {
    if (!P.prop?.length || P.ocupado) return;
    P.ocupado = true;
    const antes = new Set((HOR.asignaciones || []).map((a) => String(a.id)));
    try {
      const r = await apiSend("POST", "/api/horarios/generar/aceptar", { local: HOR.local, lunes: HOR.lunes, reemplazar: false,
        // Un refuerzo llega sin tramo: se le pone el de sus horas para que salga en su fila.
        asignaciones: P.prop.map((a) => ({ ...a, tramo_id: a.tramo_id ?? tramoDe([+a.inicio_min, +a.fin_min])?.id ?? null })) });
      P.prop = null; P.propInfo = null;
      P.aviso = r.mensaje || "Propuesta guardada en el borrador.";
    } catch (e) { if (e.message !== "noauth") P.aviso = e.message; }
    finally {
      P.ocupado = false;
      await refrescar();
      const nuevos = (HOR.asignaciones || []).filter((a) => !antes.has(String(a.id)));
      if (nuevos.length) { P.pila.push(nuevos.map((a) => ({ op: "borrar", id: a.id }))); repintarBandeja(); }
    }
  }

  // ── Eventos ──────────────────────────────────────────────────────────────
  // En captura: con alguien elegido, el toque en una casilla es del pincel y no abre el
  // diálogo de siempre. Sin nadie elegido no se toca nada y la rejilla va como antes.
  document.addEventListener("click", (e) => {
    if (!document.getElementById("horPincel") || !P.sel) return;
    if (e.target.closest("[data-horp-prop]")) return;
    const celda = e.target.closest("#view [data-horcell][data-tramo]");
    if (celda) {
      e.preventDefault(); e.stopPropagation();
      tocarCelda(celda.dataset.dia, celda.dataset.tramo, celda.dataset.area);
      return;
    }
    const fila = e.target.closest("#view .hortramo:not(.desc) .horarea");
    if (fila && P.sel !== "__goma") {
      const sig = fila.nextElementSibling;
      if (sig?.dataset?.tramo) { e.preventDefault(); e.stopPropagation(); llenarFila(sig.dataset.tramo, sig.dataset.area); }
    }
  }, true);

  document.addEventListener("click", (e) => {
    const caja = e.target.closest("#horPincel");
    if (!caja) return;
    const per = e.target.closest("[data-horp-per]");
    if (per) {
      if (P.largo) { P.largo = false; return; }
      const id = per.getAttribute("data-horp-per");
      P.sel = String(P.sel) === id ? null : id; P.aviso = "";
      return repintarBandeja();
    }
    const tipo = e.target.closest("[data-horp-tipo]");
    if (tipo) { P.tipo = tipo.getAttribute("data-horp-tipo"); P.aviso = ""; return repintarBandeja(); }
    const acc = e.target.closest("[data-horp]");
    if (!acc) return;
    const k = acc.getAttribute("data-horp");
    if (k === "goma") { P.sel = P.sel === "__goma" ? null : "__goma"; P.aviso = ""; repintarBandeja(); }
    else if (k === "deshacer") deshacerUltimo();
    else if (k === "rellenar") rellenar();
    else if (k === "prop-descartar") { P.prop = null; P.propInfo = null; P.aviso = ""; repintarBandeja(); }
    else if (k === "prop-aceptar") aceptarPropuesta();
  });

  // Los nombres propuestos, dentro de la rejilla: tocar el nombre lo fija; la × lo quita.
  document.addEventListener("click", (e) => {
    const b = e.target.closest("#view [data-horp-prop]");
    if (!b || !P.prop) return;
    e.preventDefault(); e.stopPropagation();
    const i = Number(b.getAttribute("data-horp-prop"));
    if (b.hasAttribute("data-horp-quitar")) { P.prop.splice(i, 1); P.propInfo.quitadas++; repintarBandeja(); }
    else fijarPropuesta(i);
  }, true);

  // Mantener pulsado un nombre: se resalta su semana mientras se mantiene.
  let reloj = null;
  document.addEventListener("pointerdown", (e) => {
    const per = e.target.closest("#horPincel [data-horp-per]");
    if (!per) return;
    clearTimeout(reloj);
    P.largo = false;
    reloj = setTimeout(() => { P.largo = true; P.mirar = per.getAttribute("data-horp-per"); repintarBandeja(); }, 450);
  });
  const soltar = () => { clearTimeout(reloj); if (P.mirar) { P.mirar = null; repintarBandeja(); } };
  document.addEventListener("pointerup", soltar);
  document.addEventListener("pointercancel", soltar);
  document.addEventListener("contextmenu", (e) => { if (e.target.closest("#horPincel [data-horp-per]")) e.preventDefault(); });

  // La línea del tiempo: el punto más cercano al dedo sigue al dedo, de 15 en 15 minutos.
  let arrastre = null;
  function valorEn(linea, x) {
    const [lo, hi] = rango();
    const r = linea.getBoundingClientRect();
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
    // Durante el arrastre solo se mueven las piezas: repintar la bandeja rompería el gesto.
    const caja = document.querySelector("#horPincel .horp-linea-wrap");
    if (!caja) return;
    const tmp = document.createElement("div");
    tmp.innerHTML = linea();
    caja.querySelector(".horp-linea-txt").innerHTML = tmp.querySelector(".horp-linea-txt").innerHTML;
    const nueva = tmp.querySelector(".horp-linea");
    const vieja = caja.querySelector(".horp-linea");
    vieja.querySelectorAll(".horp-barra,.horp-punto").forEach((n) => n.remove());
    nueva.querySelectorAll(".horp-barra,.horp-punto").forEach((n) => vieja.insertBefore(n, vieja.querySelector(".horp-marcas")));
    const a = document.querySelector("#horPincel .horp-ayuda");
    if (a) a.textContent = ayuda().txt;
  }
  document.addEventListener("pointerdown", (e) => {
    const l = e.target.closest("#horPincel [data-horp-linea]");
    if (!l) return;
    e.preventDefault();
    const v = valorEn(l, e.clientX);
    const p = puntos();
    let i = 0;
    p.forEach((x, k) => { if (Math.abs(x - v) < Math.abs(p[i] - v)) i = k; });
    arrastre = { linea: l, i };
    try { l.setPointerCapture(e.pointerId); } catch { /* sin captura también funciona */ }
    fijar(i, v); pintarLinea();
  });
  document.addEventListener("pointermove", (e) => { if (arrastre) { fijar(arrastre.i, valorEn(arrastre.linea, e.clientX)); pintarLinea(); } });
  const finArrastre = () => { if (arrastre) { arrastre = null; repintarBandeja(); } };
  document.addEventListener("pointerup", finArrastre);
  document.addEventListener("pointercancel", finArrastre);

  // Cambiar de local o de semana suelta a la persona elegida: es de otro cuadrante.
  let ultimo = "";
  setInterval(() => {
    const k = `${HOR?.local}|${HOR?.lunes}`;
    if (k !== ultimo) { ultimo = k; P.sel = null; P.mirar = null; P.pila = []; P.idNuevo.clear(); P.aviso = ""; }
  }, 1000);
})();
