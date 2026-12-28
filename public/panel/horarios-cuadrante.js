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
    fac: null, facClave: "", facNo: false, facEditar: false,   // personal según ventas (horarios-personal.js)
    dia: null,              // móvil: el día que se está mirando
    money: false,           // «€ Facturación»: apagado, el cuadrante queda limpio para planificar (Uriel, 28 dic 2026)
  };

  try { P.money = localStorage.getItem("hor_facturacion") === "1"; } catch { /* sin almacenamiento */ }

  // ── Cuándo se pinta ──────────────────────────────────────────────────────
  const activo = () => !clasica && !window.HOR_AJUSTES?.abierto && !window.HOR_VAC?.abierto && typeof CURRENT !== "undefined" && CURRENT === "horarios" && HOR && HOR.local
    && HOR.periodo === "semana" && (HOR.vista === "areas" || HOR.vista === "personas");
  const porPersona = () => HOR.vista === "personas";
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
    if (P.money && !P.facNo && P.facClave !== `${HOR.local}|${HOR.lunes}`) { if (P.facClave) P.fac = null; setTimeout(cargarFacturacion, 0); }
    return pantalla();
  };

  // Los avisos llegan después de pintar: app.js los mete en #horAvisos con horAvisosHtml().
  if (typeof horAvisosHtml === "function") {
    const avisos = horAvisosHtml;
    window.horAvisosHtml = function (j) { return activo() ? avisosHtml(j) : avisos.apply(this, arguments); };
  }

  // ── Datos ─────────────────────────────────────────────────────────────────
  const tramosTurno = () => (HOR.tramos || []).filter((t) => String(t.tipo || "turno") !== "descanso");
  // En el cuadrante se usa el nombre de pila («Ana»), que cabe en la casilla. Si dos personas del
  // equipo se llaman igual, se añade la inicial del apellido («Maria P.», «Maria F.»).
  const nombreCompleto = (w) => w?.nombre || w?.username || "—";
  const pila = (t) => String(t || "").trim().split(/\s+/)[0] || "—";
  const nombre = (w) => {
    const n = nombreCompleto(w), p = pila(n);
    const iguales = (HOR.equipo || []).filter((x) => pila(nombreCompleto(x)).toLowerCase() === p.toLowerCase());
    if (iguales.length < 2) return p;
    const resto = n.trim().split(/\s+/).slice(1).find((x) => /^[\p{L}]/u.test(x) && x.length > 2);
    return resto ? `${p} ${resto[0].toUpperCase()}.` : n;
  };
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

  // Cada persona, su color: la paleta del diseño (fondo, texto y su tono para el modo oscuro),
  // por orden en el equipo del local; pasadas las diez, un tono calculado.
  const PALETA = [["#FCE3D6", "#8A3B12", 20], ["#DCEBFB", "#1D4E80", 210], ["#DDF1E2", "#1F5C33", 135], ["#F4E1F5", "#6E2A72", 295],
    ["#FFF0C2", "#6B4E00", 45], ["#E1E6FA", "#2E3D84", 230], ["#FBDDE3", "#8A1F38", 345], ["#DCF2F0", "#145953", 175],
    ["#EDE7DC", "#4F4434", 35], ["#E8F3D2", "#3F5A12", 85]];
  const TONOS = [260, 0, 120, 320, 190, 60];
  function colorPersona(id) {
    const i = (HOR.equipo || []).findIndex((w) => String(w.id) === String(id));
    if (i >= 0 && i < PALETA.length) { const [f, t, h] = PALETA[i]; return `--h:${h};--pf:${f};--pt:${t}`; }
    const n = Math.abs(Number(id) || String(id).split("").reduce((s, c) => s + c.charCodeAt(0), 0));
    const h = TONOS[n % TONOS.length];
    return `--h:${h};--pf:hsl(${h} 70% 91%);--pt:hsl(${h} 55% 27%)`;
  }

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
    // Cada local empieza con los mismos turnos: partido 12–16 + 20–00 y refuerzo 13–16. Lo que se
    // arrastró en otro local no se arrastra a este.
    P.refuerzo = [13 * 60, 16 * 60];
    P.partido = partidoDeCasa();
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

  // Donde no se cena (la Oficina, 8 a 16) un partido no es 12–16 + 20–00, sino mañana y tarde.
  const cierraPronto = () => rango()[1] <= 20 * 60;
  const partidoDeCasa = () => (cierraPronto() ? [[Math.min(rango()[0], 12 * 60), 13 * 60], [15 * 60, 18 * 60]] : [[12 * 60, 16 * 60], [20 * 60, 24 * 60]]);
  // La línea del partido llega siempre más allá del cierre: si no, la segunda franja quedaba fuera
  // y no se veía (22 dic 2026, Oficina). No depende de los puntos: la escala no baila al arrastrar.
  function rangoLinea() {
    const [lo, hi] = rango();
    if (P.tipo !== "partido") return [Math.min(lo, 13 * 60), Math.max(hi, 16 * 60)];
    return [Math.min(lo, 8 * 60), Math.max(hi, 24 * 60)]; // de 8 a 00 en todos los locales (Uriel)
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
  // Se cuentan aquí, de lo que hay en pantalla (guardado + propuesto): así cambian al momento.
  function minutosDe(id) {
    return todos().filter((a) => String(a.worker_id) === String(id)).reduce((s, a) => s + (+a.fin_min - +a.inicio_min), 0);
  }
  function contratoBase(id) {
    const b = balance(id);
    const h = (b?.horas_contrato || []).map(Number).filter((x) => x > 0);
    return h.length ? Math.max(...h) * 60 : null;
  }
  // Los días de vacaciones, asuntos propios, permiso o baja de esta semana. Salen del mismo
  // calendario de ausencias que la pantalla de Vacaciones: aquí no se guarda nada aparte.
  function ausSemana(id) {
    const dias = (HOR.dias || []).filter((d) => ausente(id, d));
    const tipos = [...new Set(dias.map((d) => ausente(id, d).tipo || "ausencia"))];
    return { n: dias.length, tipo: tipos.length === 1 ? tipos[0] : "ausencia" };
  }
  const TIPO_CORTO = { vacaciones: "Vacaciones", asuntos_propios: "Asuntos propios", permiso: "Permiso", baja: "Baja", ausencia: "Ausente" };
  // El objetivo de la semana descuenta los días fuera, a partes iguales de la semana (días
  // naturales, como cuentan las vacaciones en los locales): una semana entera fuera = 0 h.
  function contratoMin(id) {
    const base = contratoBase(id);
    if (base == null) return null;
    const n = ausSemana(id).n, tot = (HOR.dias || []).length || 7;
    // En la Oficina un festivo en día de trabajo es descanso pagado y ya viene del servidor en
    // minutos. Si ese día la persona ya está fuera, no se descuenta dos veces.
    const fest = (balance(id)?.festivos || []).filter((f) => !ausente(id, f.dia)).reduce((s, f) => s + f.min, 0);
    return Math.max(0, (n ? Math.round(base * Math.max(0, tot - n) / tot / 15) * 15 : base) - fest);
  }
  const libraFestivo = (id, dia) => (balance(id)?.festivos || []).some((f) => f.dia === dia);
  function marcaAus(id) {
    const a = ausSemana(id), tot = (HOR.dias || []).length || 7;
    if (!a.n) return "";
    const t = TIPO_CORTO[a.tipo] || "Ausente";
    return `<span class="hc-vac ${a.n >= tot ? "toda" : ""}" title="${esc(t)}: ${a.n} ${a.n === 1 ? "día" : "días"} esta semana">${esc(a.n >= tot ? t : t.split(" ")[0].slice(0, 3) + ". " + a.n + " d")}</span>`;
  }
  const fueraSemana = (id) => ausSemana(id).n >= ((HOR.dias || []).length || 7);

  // ── La pantalla ──────────────────────────────────────────────────────────
  function pantalla() {
    P.vista = `${HOR.local}|${HOR.lunes}`;
    const ed = editable();
    const d = HOR.dias || [];
    const nT = (HOR.asignaciones || []).length;
    const est = !HOR.semana || !nT ? "" : HOR.semana.estado === "borrador"
      ? ""
      : `<span class="hc-estado ok" title="Versión ${HOR.semana.version}">${HOR.semana.estado === "cerrado" ? "Cerrado" : "Publicado"}</span>`;
    const minSemana = (HOR.asignaciones || []).filter(esTurno).reduce((s, a) => s + (+a.fin_min - +a.inicio_min), 0);
    const etiqueta = d.length ? rangoFechas(d[0], d[6]) : "";

    const cab = `<div class="hc-cab">
      <h1 class="hc-tit">Horarios<span class="hc-tit-l"> · ${esc(localCorto())}</span></h1>
      <button type="button" class="hc-b hc-ajustes" data-act="hor-config">Ajustes</button>
      <button type="button" class="hc-b hc-ajustes" data-act="hor-vacaciones">Vacaciones</button>
      <div class="hc-vistas" role="group" aria-label="Cómo ver la semana">
        <button type="button" class="${porPersona() ? "" : "on"}" data-act="hor-vista" data-v="areas" aria-pressed="${!porPersona()}"><span class="hc-vl">Por </span>puesto</button>
        <button type="button" class="${porPersona() ? "on" : ""}" data-act="hor-vista" data-v="personas" aria-pressed="${porPersona()}"><span class="hc-vl">Por </span>persona</button></div>
      <div class="hc-sem">
        <button type="button" class="hc-b hc-cuad" data-act="hor-prev" aria-label="Semana anterior">‹</button>
        <button type="button" class="hc-semtxt" data-act="hor-hoy" title="Ir a esta semana">${esc(etiqueta)}</button>
        <button type="button" class="hc-b hc-cuad" data-act="hor-next" aria-label="Semana siguiente">›</button>
        ${est}
      </div>
      <div id="horAvisos" class="hc-avisos-cab">${avisosHtml(HOR.conflictos)}</div>
      ${bloquePersonal(minSemana)}
      <div class="hc-acc">
      ${ed && !porPersona() ? `<button type="button" class="hc-b hc-rellenar" data-hc="rellenar" ${P.ocupado ? "disabled" : ""}>${P.prop ? "Otra propuesta" : "Rellenar huecos"}</button>` : ""}
      ${menuMas(ed)}
      ${ed ? `<button type="button" class="hc-b hc-pub" data-act="hor-publicar" ${nT ? "" : "disabled"}>Publicar</button>`
        : `<button type="button" class="hc-b hc-pub" data-act="hor-nueva-version">Cambiar horario</button>`}
    </div></div>`;

    // Los avisos van en la cabecera, junto a la semana: entre el cuadrante y el equipo se comían
    // una fila entera de altura.
    if (porPersona()) {
      return `<div class="hc hc-personas">${cab}${hctFranja()}
        <div class="hc-franja">${ed ? "Así queda la semana de cada uno. Toca un turno para cambiarlo; para poner turnos nuevos, vuelve a «Por puesto»." : "Así queda la semana de cada uno. Toca un turno para verlo."}</div>
        ${formPersonal()}${rejillaPersonas()}
        <div class="hc-movil">${semanaMovil()}${listaPersonasMovil()}${pieMovil(ed)}</div></div>`;
    }
    return `<div class="hc ${P.sel ? "hc-con-sel" : ""}">${cab}${hctFranja()}${franjaEstado()}${formPersonal()}${rejilla()}
      ${fueraDeRejilla()}
      ${ed ? `<div class="hc-bandeja" id="hcBandeja">${bandeja()}</div>` : ""}
      <div class="hc-movil">${semanaMovil()}${diaMovil(ed)}${pieMovil(ed)}</div></div>`;
  }

  function rangoFechas(a, b) {
    const f = (s) => Number(s.slice(-2));
    const mes = (s) => new Date(s + "T12:00:00Z").toLocaleDateString("es-ES", { month: "short", timeZone: "UTC" }).replace(".", "");
    return a.slice(0, 7) === b.slice(0, 7) ? `${f(a)} – ${f(b)} ${mes(b)}` : `${f(a)} ${mes(a)} – ${f(b)} ${mes(b)}`;
  }

  function menuMas(ed, delante = "") {
    const it = (label, hint, attrs, cls = "") => `<button type="button" class="hc-mi ${cls}" ${attrs}><b>${esc(label)}</b><span>${esc(hint)}</span></button>`;
    const hayTurnos = (HOR.asignaciones || []).some(esTurno);
    const pdfOk = (HOR.asignaciones || []).length && HOR.semana;
    const items = ed ? [
      it("Semana tipo", "Aplicar la guardada o guardar esta como base", 'data-act="hor-plantillas"'),
      it("Copiar otra semana", "Trae los turnos de una semana anterior", 'data-act="hor-copiar"'),
      it("Proponer la semana entera", "El generador hace un borrador desde cero", 'data-act="hor-generar"'),
      it("Imprimir o PDF", "Para colgar en el tablón", `data-act="hor-pdf" ${pdfOk ? "" : "disabled"}`),
      it("Ver un día o el mes", "Otras vistas del calendario", 'data-act="hor-periodo" data-periodo="mes"'),
      it("Vista clásica", "La pantalla de antes, con todo", 'data-hc="clasica"'),
      hayTurnos ? it("Vaciar la semana", "Quita todos los turnos", 'data-act="hor-vaciar"', "peligro") : "",
    ] : [
      it("Versiones", "Lo que se publicó y cuándo", 'data-act="hor-historico"'),
      it("Imprimir o PDF", "Para colgar en el tablón", `data-act="hor-pdf" ${pdfOk ? "" : "disabled"}`),
      HOR.semana?.estado !== "cerrado" ? it("Mandar al grupo", "El horario por WhatsApp", 'data-act="hor-wa"') : "",
      it("Vista clásica", "La pantalla de antes, con todo", 'data-hc="clasica"'),
    ];
    return `<details class="hor-menu hc-mas"><summary class="hc-b">Más ▾</summary><div class="hc-menu">${delante}${items.join("")}</div></details>`;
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
        + (quedan ? ` Quedan ${quedan} ${quedan === 1 ? "hueco" : "huecos"}: no hay más gente disponible sin pasar de su contrato (más 2 h de margen) o romper descansos.` : " Todo cubierto.");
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

  // Cabecera de un día. Un festivo sale en rojo con su nombre: no cambia nada del cuadrante
  // (ni la bolsa), solo avisa a quien lo hace de que ese día puede haber más o menos faena.
  function cabDia(dia, i, hoy) {
    const f = (HOR.festivos || []).filter((x) => x.dia === dia);
    const nom = f.map((x) => x.nombre).join(" · ");
    return `<div class="hc-dia ${dia === hoy ? "hoy" : ""} ${f.length ? "fest" : ""}"${f.length ? ` title="Festivo: ${esc(nom)}"` : ""}>${WD[i].toUpperCase()} ${Number(dia.slice(-2))}${f.length ? `<small class="hc-fest">${esc(nom)}</small>` : ""}</div>`;
  }

  // ── Por persona: una fila por persona, con sus turnos de cada día y sus horas ─────────────
  // Mismo estilo que el cuadrante por puesto (mismas casillas, mismos colores por persona).
  function rejillaPersonas() {
    const dias = HOR.dias || [], hoy = todayStr();
    const areaN = (id) => cap(String((HOR.areas || []).find((x) => String(x.id) === String(id))?.nombre || "").toLowerCase());
    const cab = `<div class="hc-fila hc-cabdias"><div class="hc-esq">Persona</div>${dias.map((dia, i) =>
      cabDia(dia, i, hoy)).join("")}</div>`;
    const asig = HOR.asignaciones || [];
    const gente = [...(HOR.equipo || [])];
    if (asig.some((a) => a.worker_id == null && esTurno(a))) gente.push({ id: null, nombre: "Sin asignar" });
    const filas = gente.map((w) => {
      const min = w.id == null ? 0 : minutosDe(w.id), obj = w.id == null ? null : contratoMin(w.id);
      const est = obj == null ? "" : min > obj ? "pasa" : min === obj ? "justo" : "";
      const celdas = dias.map((dia) => {
        const suyos = asig.filter((a) => String(a.worker_id ?? "") === String(w.id ?? "") && a.dia === dia)
          .sort((a, b) => +a.inicio_min - +b.inicio_min);
        const aus = w.id != null ? ausente(w.id, dia) : null;
        const fichas = suyos.map((a) => {
          if (!esTurno(a)) return `<span class="hc-falta gris">${esc(cap(a.tipo))}</span>`;
          const zona = areaN(a.area_id);
          return `<button type="button" class="hc-ficha ${aus ? "choca" : ""}"${w.id == null ? "" : ` style="${colorPersona(w.id)}"`} data-act="hor-editar" data-id="${a.id}"
            aria-label="${esc(nombreCompleto(w))} ${esc(diaCorto(dia))}: ${esc(horFranja(a.inicio_min, a.fin_min, a.fin_abierto))}${zona ? " en " + esc(zona) : ""}">${esc(segTxt([[+a.inicio_min, +a.fin_min]]))}${zona ? `<span class="hc-sub">${esc(zona)}</span>` : ""}</button>`;
        }).join("");
        const vacio = !suyos.length ? (aus ? `<span class="hc-falta gris">${esc(cap(aus.tipo || "no disponible"))}</span>` : `<span class="hc-libre">${w.id != null && libraFestivo(w.id, dia) ? "festivo" : "libre"}</span>`) : "";
        return `<div class="hc-celda ${aus ? "ausente" : ""}">${fichas}${vacio}</div>`;
      }).join("");
      return `<div class="hc-fila ${w.id != null && fueraSemana(w.id) ? "fuera" : ""}"><div class="hc-puesto hc-persona"${w.id == null ? "" : ` style="${colorPersona(w.id)}"`} title="${esc(nombreCompleto(w))}">
          <span class="hc-pn">${esc(w.id == null ? "Sin asignar" : nombre(w))}</span>${w.id == null ? "" : marcaAus(w.id)}
          ${w.id == null ? "" : `<span class="hc-pp hc-h ${est}">${decH(min)}${obj != null ? "/" + decH(obj) : ""} h</span>`}</div>${celdas}</div>`;
    }).join("");
    return `<div class="hc-tabla">${cab}${filas || '<div class="hc-vacio">No hay nadie en la plantilla de este local.</div>'}</div>`;
  }

  // En el móvil la tabla no cabe: una tarjeta por persona con sus días de trabajo.
  function listaPersonasMovil() {
    const asig = HOR.asignaciones || [];
    const areaN = (id) => cap(String((HOR.areas || []).find((x) => String(x.id) === String(id))?.nombre || "").toLowerCase());
    return (HOR.equipo || []).map((w) => {
      const min = minutosDe(w.id), obj = contratoMin(w.id);
      const est = obj == null ? "" : min > obj ? "pasa" : min === obj ? "justo" : "";
      const dias = (HOR.dias || []).map((dia) => {
        const suyos = asig.filter((a) => String(a.worker_id) === String(w.id) && a.dia === dia && esTurno(a)).sort((a, b) => +a.inicio_min - +b.inicio_min);
        const aus = ausente(w.id, dia);
        if (!suyos.length && !aus) return "";
        const que = suyos.length
          ? suyos.map((a) => `<button type="button" class="hc-ficha" style="${colorPersona(w.id)}" data-act="hor-editar" data-id="${a.id}">${esc(segTxt([[+a.inicio_min, +a.fin_min]]))}${areaN(a.area_id) ? " · " + esc(areaN(a.area_id)) : ""}</button>`).join("")
          : `<span class="hc-falta gris">${esc(cap(aus.tipo || "no disponible"))}</span>`;
        return `<div class="hc-pm-d"><span>${esc(diaCorto(dia))} ${Number(dia.slice(-2))}</span><div>${que}</div></div>`;
      }).join("");
      return `<div class="hc-pm ${fueraSemana(w.id) ? "fuera" : ""}"><div class="hc-pm-n" style="${colorPersona(w.id)}"><b>${esc(nombreCompleto(w))}</b>${marcaAus(w.id)}
        <span class="hc-h ${est}">${decH(min)}${obj != null ? "/" + decH(obj) : ""} h</span></div>${dias || '<p class="hc-libre">Sin turnos esta semana</p>'}</div>`;
    }).join("");
  }

  // ── El móvil: UN DÍA CADA VEZ (Uriel, 28 dic 2026: «cuesta mucho de entender») ─────────────
  // Arriba la semana y sus siete días; se toca uno y sale quién trabaja, puesto a puesto. «+» pone a alguien
  // con un toque; tocar un nombre abre su turno. Lo demás, abajo, en «Más». Nada de siete días hacia abajo.
  const diaElegido = () => {
    const dias = HOR.dias || [];
    // Al pasar de semana se sigue en el mismo día: quien repasa los sábados no vuelve a buscarlo cada vez.
    if (!dias.includes(P.dia)) P.dia = P.dia && dias.length === 7 ? dias[(new Date(P.dia + "T12:00:00Z").getUTCDay() + 6) % 7] : dias.includes(todayStr()) ? todayStr() : dias[0];
    return P.dia;
  };
  const nombreDia = (dia) => cap(new Date(dia + "T12:00:00Z").toLocaleDateString("es-ES", { weekday: "long", timeZone: "UTC" })) + " " + Number(dia.slice(-2));
  const enCasilla = (dia, tramo, area) => todos().filter((a) => a.dia === dia && String(a.tramo_id ?? tramoDe([+a.inicio_min, +a.fin_min])?.id) === String(tramo.id) && String(a.area_id) === String(area.id))
    .sort((a, b) => +a.inicio_min - +b.inicio_min);

  function semanaMovil() {
    const d = HOR.dias || [], hay = (HOR.asignaciones || []).length;
    const estado = !HOR.semana || !hay ? "Sin turnos todavía" : HOR.semana.estado === "borrador" ? "Sin publicar" : HOR.semana.estado === "cerrado" ? "Cerrado" : "Publicado";
    const sem = `<div class="hcm-sem"><button type="button" data-act="hor-prev" aria-label="Semana anterior">‹</button>
      <button type="button" class="hcm-rango" data-act="hor-hoy" title="Ir a esta semana"><b>${esc(d.length ? rangoFechas(d[0], d[6]) : "")}</b><small class="${estado === "Publicado" ? "ok" : ""}">${estado}</small></button>
      <button type="button" data-act="hor-next" aria-label="Semana siguiente">›</button></div>`;
    if (porPersona()) return sem;
    const sel = diaElegido(), m = medir(), huecos = faltas(), hoy = todayStr();
    return sem + `<div class="hcm-dias" role="group" aria-label="Día de la semana">${d.map((dia, i) => {
      const faltan = [...huecos].some(([k, o]) => k.startsWith(dia + "|") && o.t + o.r > 0);
      const color = m[i] ? (hpMal(m[i]) ? "no" : "ok") : "";
      return `<button type="button" class="${dia === sel ? "on" : ""} ${color} ${dia === hoy ? "hoy" : ""}" data-hc="dia" data-dia="${dia}" aria-pressed="${dia === sel}" aria-label="${esc(nombreDia(dia))}${faltan ? ", falta gente" : ""}">
        <small>${esc(WD[i])}</small><b>${Number(dia.slice(-2))}</b><i class="${faltan ? "falta" : ""}"></i></button>`;
    }).join("")}</div>`;
  }

  function diaMovil(ed) {
    const dia = diaElegido(), i = (HOR.dias || []).indexOf(dia), huecos = faltas(), d = medir()[i];
    if (!dia) return "";
    const fest = (HOR.festivos || []).filter((f) => f.dia === dia).map((f) => f.nombre).join(" · ");
    const dinero = !hayVentas() ? "" : `<button type="button" class="hcm-dinero ${d ? (hpMal(d) ? "no" : "ok") : ""}" ${d ? `data-hc="pers-dia" data-i="${i}"` : "disabled"}>
      <span>${P.fac.vendido?.[i] != null ? "Vendido" : "Se suele vender"} <b class="tnum">${ventaDia(i) > 0 ? esc(hpEur(ventaDia(i))) : "—"}</b></span>${d ? `<em>${esc(cap(hpEstado(d)))} ›</em>` : ""}</button>`;
    const turnos = tramosTurno().map((tramo) => `<section class="hcm-turno"><h3>${esc(cap(String(tramo.nombre).toLowerCase()))} <span>${esc(corto(+tramo.inicio_min))} a ${esc(corto(+tramo.fin_min, true))}</span></h3>
      ${(HOR.areas || []).map((area) => {
        const f = huecos.get(`${dia}|${tramo.id}|${area.id}`), n = f ? f.t + f.r : 0, gente = enCasilla(dia, tramo, area);
        return `<div class="hcm-puesto"><span class="hcm-area">${esc(cap(String(area.nombre).toLowerCase()))}</span><div class="hcm-gente">${gente.map((a) => ficha(a, tramo, area)).join("")}
          ${n ? `<span class="hcm-falta">falta${n > 1 ? "n" : ""} ${n}</span>` : !gente.length && !ed ? '<span class="hcm-nadie">Nadie</span>' : ""}</div>
          ${ed ? `<button type="button" class="hcm-mas" data-hc="poner" data-dia="${dia}" data-tramo="${tramo.id}" data-area="${area.id}" aria-label="Poner a alguien en ${esc(area.nombre)}, ${esc(tramo.nombre)}">+</button>` : ""}</div>`;
      }).join("")}</section>`).join("");
    const trabajan = new Set(todos().filter((a) => a.dia === dia).map((a) => String(a.worker_id)));
    const libran = (HOR.equipo || []).filter((w) => !trabajan.has(String(w.id)) && !(w.fecha_alta && w.fecha_alta > dia) && !(w.fecha_baja && w.fecha_baja < dia));
    const atras = P.pila.length && ed ? '<button type="button" data-hc="deshacer">Deshacer</button>' : "";
    return `<div class="hcm-cab"><h2 class="hcm-dia">${esc(nombreDia(dia))}${fest ? ` <small>Festivo · ${esc(fest)}</small>` : ""}</h2>${atras}</div>${dinero}
      ${turnos || '<p class="mut">Este local aún no tiene turnos ni puestos. Ponlos en Más → Ajustes.</p>'}
      ${libran.length ? `<p class="hcm-libran"><b>Libran</b> ${libran.map((w) => { const a = ausente(w.id, dia); return esc(nombre(w)) + (a ? ` (${esc(String(a.tipo || "ausencia").replace("_", " "))})` : ""); }).join(", ")}</p>` : ""}`;
  }

  function pieMovil(ed) {
    const nT = (HOR.asignaciones || []).length, av = avisosLista().length;
    const it = (t, attrs) => `<button type="button" class="hc-mi" ${attrs}><b>${esc(t)}</b></button>`;
    const delante = it(porPersona() ? "Ver por día" : "Ver por persona", `data-act="hor-vista" data-v="${porPersona() ? "areas" : "personas"}"`)
      + (av ? it(`${av} ${av === 1 ? "aviso" : "avisos"}`, 'data-hc="avisos-mv"') : "") + it("Vacaciones", 'data-act="hor-vacaciones"') + it("Ajustes", 'data-act="hor-config"')
      + (P.money && P.fac?.puedeEditar ? it("Coste por hora y objetivo", 'data-hc="fac-editar"') : "");
    return `<div class="hcm-pie">${porPersona() ? "" : botonFacturacion()}${menuMas(ed, delante)}
      ${ed ? `<button type="button" class="hc-b hc-pub" data-act="hor-publicar" ${nT ? "" : "disabled"}>Publicar</button>` : `<button type="button" class="hc-b hc-pub" data-act="hor-nueva-version">Cambiar horario</button>`}</div>`;
  }

  // Tocar un nombre: quitarlo o cambiarlo. El formulario entero solo hace falta para lo segundo.
  function tocarNombre(id) {
    const a = buscar(id); if (!a) return;
    const donde = (HOR.areas || []).find((x) => String(x.id) === String(a.area_id))?.nombre, quien = a.worker_id == null ? "Sin asignar" : nombreCompleto(persona(a.worker_id));
    const ov = modal(quien, `<p class="hcm-que">${esc(nombreDia(a.dia))}, ${esc(franja(+a.inicio_min, +a.fin_min))}${donde ? ` · ${esc(cap(String(donde).toLowerCase()))}` : ""}</p>
      <div class="hcm-dos"><button type="button" class="btn danger" data-que="quitar">Quitar del turno</button><button type="button" class="btn" data-que="cambiar">Cambiar horas o puesto</button></div>`);
    ov.querySelector(".modal-b").onclick = (e) => {
      const que = e.target.closest("[data-que]")?.dataset.que; if (!que) return;
      ov.remove();
      if (que === "cambiar") return horEditar(a.id);
      quitarLocal(a); guardarDeshacer([{ op: "crear", datos: copia(a), id: a.id }]); pintar();
    };
  }

  // Horas que descansaría entre su último turno de ayer, este y el primero de mañana, si son menos de 12.
  function descansoCorto(id, dia, tramo) {
    const dias = HOR.dias || [], i = dias.indexOf(dia), de = (d) => turnosDe(id).filter((a) => a.dia === d);
    const ayer = de(dias[i - 1]), man = de(dias[i + 1]), h = [];
    if (ayer.length) h.push(1440 + +tramo.inicio_min - Math.max(...ayer.map((a) => +a.fin_min)));
    if (man.length) h.push(1440 + Math.min(...man.map((a) => +a.inicio_min)) - +tramo.fin_min);
    const min = Math.min(...h);
    return min < 12 * 60 ? min : null;
  }
  // «+»: la gente que puede, primero quien menos horas lleva. Un toque y queda puesta, con el turno entero.
  function elegirPersona(dia, tramoId, areaId) {
    const tramo = tramosTurno().find((t) => String(t.id) === String(tramoId)), area = (HOR.areas || []).find((x) => String(x.id) === String(areaId));
    if (!tramo || !area) return;
    const ya = new Set(enCasilla(dia, tramo, area).map((a) => String(a.worker_id)));
    const filas = (HOR.equipo || []).filter((w) => !ya.has(String(w.id))).map((w) => {
      const aus = ausente(w.id, dia), otro = turnosDe(w.id).filter((a) => a.dia === dia), min = minutosDe(w.id), obj = contratoMin(w.id);
      const pisa = otro.some((a) => +a.inicio_min < +tramo.fin_min && +a.fin_min > +tramo.inicio_min);
      const corto12 = aus ? null : descansoCorto(w.id, dia, tramo), pasa = obj != null && min + (+tramo.fin_min - +tramo.inicio_min) > obj;
      const nota = aus ? cap(String(aus.tipo || "no disponible").replace("_", " ")) : pisa ? "ya trabaja a esa hora" : otro.length ? `ya hace ${segTxt(otro.map((a) => [+a.inicio_min, +a.fin_min]))}` : !puede(w.id, area.id) ? "no es su puesto"
        : corto12 != null ? `solo descansaría ${decH(corto12)} h` : pasa ? "se pasa de su contrato" : "";
      return { w, aus: aus || pisa, min, obj, nota, orden: (aus || pisa ? 4 : 0) + (!puede(w.id, area.id) ? 2 : 0) + (otro.length || corto12 != null ? 1 : 0) + (pasa ? 0.5 : 0) };
    }).sort((a, b) => a.orden - b.orden || a.min - b.min);
    const ov = modal(`${cap(String(area.nombre).toLowerCase())} · ${nombreDia(dia)}, ${String(tramo.nombre).toLowerCase()}`, `<div class="hcm-lista">${filas.map(({ w, aus, min, obj, nota }) => `<button type="button" data-w="${w.id}" ${aus ? "disabled" : ""}>
        <i style="${colorPersona(w.id)}"></i><b>${esc(nombreCompleto(w))}${nota ? `<small>${esc(nota)}</small>` : ""}</b><span class="tnum">${decH(min)}${obj != null ? ` de ${decH(obj)}` : ""} h</span></button>`).join("")}</div>
      <button type="button" class="btn hcm-otras" data-otras>Con otras horas</button>`);
    ov.querySelector(".modal-b").onclick = (e) => {
      const b = e.target.closest("[data-w]");
      if (e.target.closest("[data-otras]")) { ov.remove(); return horModal(null, { dia, tramo: tramoId, area: areaId }); }
      if (!b) return;
      ov.remove();
      const tipo = P.tipo; P.tipo = "turno"; P.sel = b.dataset.w;
      tocarCelda(dia, tramoId, areaId);
      P.tipo = tipo; P.sel = null; pintar();
    };
  }

  function rejilla() {
    const dias = HOR.dias || [], hoy = todayStr();
    const ed = editable();
    const sel = P.sel && P.sel !== "__goma" ? P.sel : null;
    const quien = P.mirar;
    const huecos = faltas();
    const lista = todos();
    const cab = `<div class="hc-fila hc-cabdias">${botonFacturacion() || "<div></div>"}${dias.map((dia, i) =>
      cabDia(dia, i, hoy)).join("")}</div>`;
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
    return `<div class="hc-tabla">${cab}${secciones || '<div class="hc-vacio">Este local aún no tiene turnos ni puestos. Ponlos en <b>Ajustes</b>.</div>'}${filaPersonal()}</div>`;
  }

  // ── Personal según ventas ────────────────────────────────────────────────
  // Solo al pulsar «€ Facturación», y lo ven dirección, RR. HH. y el encargado (a él no se le dice lo que cuesta la hora). La cuenta se hace aquí con lo que
  // hay en pantalla: cambia en cuanto se toca una casilla. Las fórmulas, en horarios-personal.js.
  const eur = (v) => Math.round(v).toLocaleString("es-ES") + " €";
  const objetivoP = () => Number(P.fac?.objetivo_pct) || 35;
  // La Oficina no vende: allí no hay tanto por ciento que enseñar.
  const hayVentas = () => P.money && !!P.fac && !P.facNo && [...(P.fac.prevision || []).map((x) => x.mediana), ...(P.fac.vendido || [])].some((v) => v > 0);
  const medible = () => hayVentas() && P.fac.coste_hora > 0;
  const minutosDia = (dia) => todos().filter((a) => a.dia === dia).reduce((s, a) => s + (+a.fin_min - +a.inicio_min), 0);
  const medir = () => (HOR.dias || []).map((dia, i) => (medible()
    ? hpDia({ min: minutosDia(dia), coste: P.fac.coste_hora, objetivo: objetivoP(), prev: P.fac.prevision?.[i], vendido: P.fac.vendido?.[i] }) : null));

  const veDinero = () => ["direccion", "rrhh", "encargado"].includes(USER?.rol) && !P.facNo;
  const botonFacturacion = () => (veDinero() ? `<button type="button" class="hc-eur ${P.money ? "on" : ""}" data-hc="money" aria-pressed="${P.money}">€ Facturación</button>` : "");
  const verGasto = () => USER?.rol !== "encargado";
  function bloquePersonal(minSemana) {
    const solo = `<div class="hc-coste"><span>Horas de la semana</span><b class="tnum">${esc(decH(minSemana))} h</b></div>`;
    if (!hayVentas()) return solo;
    if (!medible()) return P.fac.puedeEditar ? `<button type="button" class="hc-coste hc-pers" data-hc="fac-editar"><span>Personal según ventas</span><b>Poner coste por hora</b></button>` : solo;
    const sem = hpSemana(medir(), objetivoP(), P.fac.coste_hora);
    const tag = P.fac.puedeEditar ? "button" : "div";
    return `<${tag} class="hc-coste hc-pers ${hpMal(sem) ? "no" : ""}" ${P.fac.puedeEditar ? 'type="button" data-hc="fac-editar"' : ""} title="${esc(decH(minSemana))} h en la semana${sem ? ` · personal al ${sem.pct} %, objetivo ${objetivoP()} %` : ""}">
      <span>Esta semana</span><b class="tnum">${sem ? esc(cap(hpEstado(sem))) : "—"}</b></${tag}>`;
  }

  // Cada día, dos cosas: lo que se vende (lo vendido, si ya ha pasado) y si va bien o sobra gente.
  const ventaDia = (i) => P.fac.vendido?.[i] ?? P.fac.prevision?.[i]?.mediana;
  function celdaPersonal(d, i) {
    const real = P.fac.vendido?.[i] != null, v = ventaDia(i);
    const venta = `<b class="tnum" title="${real ? "Vendido" : "Lo que se suele vender ese día"}">${v > 0 ? esc(hpEur(v)) : "—"}</b>`;
    if (!d) return `<div class="hc-fac-d">${venta}</div>`;
    return `<button type="button" class="hc-fac-d ${hpMal(d) ? "no" : "ok"}" data-hc="pers-dia" data-i="${i}" aria-label="${esc(hpEstado(d))}. Ver el día hora a hora">${venta}<span class="est">${esc(hpEstado(d))}</span></button>`;
  }
  function filaPersonal() {
    if (!hayVentas()) return "";
    return `<div class="hc-fila hc-fac-total"><div class="hc-fac-l"><b>Se vende</b></div>${medir().map((d, i) => celdaPersonal(d, i)).join("")}</div>`;
  }
  // Un día hora a hora, en una ventana: el cuadrante no se mueve de sitio (Uriel, 28 dic 2026).
  function abrirDia(i) {
    const d = medible() ? medir()[i] : null;
    if (!d) return;
    const dia = HOR.dias[i], coste = P.fac.coste_hora, objetivo = objetivoP();
    const horas = hpHoras({ turnos: todos().filter((a) => a.dia === dia).map((a) => [+a.inicio_min, +a.fin_min]), venta: d.venta, horas: P.fac.horas?.[i], coste, objetivo });
    const nom = cap(new Date(dia + "T12:00:00Z").toLocaleDateString("es-ES", { weekday: "long", timeZone: "UTC" }));
    modal(`${nom} ${Number(dia.slice(-2))}`, hpDetalleHtml({ dia: d, horas, coste, objetivo, verGasto: verGasto() }));
  }
  function formPersonal() {
    if (!P.money || !P.facEditar || !P.fac?.puedeEditar) return "";
    const n = P.fac.nominas, coma = (v) => String(v).replace(".", ",");
    return `<form class="hc-fac-form" data-hc-fac-form>
      <label>Cuesta una hora <input name="coste_hora" type="number" inputmode="decimal" min="1" max="199" step="0.01" value="${P.fac.coste_hora ?? ""}" required> €</label>
      <label>Personal, como mucho el <input name="objetivo_pct" type="number" inputmode="numeric" min="5" max="80" step="1" value="${objetivoP()}" required> %</label>
      <button type="submit" class="hc-b hc-pub">Guardar</button><button type="button" class="hc-b" data-hc="fac-cancelar">Cancelar</button>
      <span class="hc-fac-nota">${n ? `Según las nóminas de ${n.personas} personas, una hora cuesta <b>${coma(n.coste_hora)} €</b> (Seguridad Social y vacaciones incluidas).${P.fac.a_mano ? ' <button type="button" class="hc-fac-edit" data-hc="fac-nominas">Usar el de las nóminas</button>' : " Es el que se está usando."}`
        : "Sueldo bruto + Seguridad Social de empresa, dividido por las horas. En este local las nóminas aún no traen el coste de empresa."}</span></form>`;
  }

  async function cargarFacturacion() {
    if (!P.money || P.facNo) return;
    const clave = `${HOR.local}|${HOR.lunes}`;
    if (P.facClave === clave || P.facCargando === clave) return;
    P.facCargando = clave;
    try {
      const j = await apiRaw(`/api/horarios/facturacion?local=${encodeURIComponent(HOR.local)}&lunes=${HOR.lunes}`);
      if (`${HOR.local}|${HOR.lunes}` !== clave) return;
      P.fac = j; P.facClave = clave;
    } catch (e) {
      // Sin permiso (encargado) la capa simplemente no existe para esa persona.
      if (/permis|403|acceso|autoriz/i.test(e.message || "")) P.facNo = true;
      else if (e.message !== "noauth") avisar("No se pudo calcular la previsión: " + e.message, "aviso");
    } finally { P.facCargando = ""; pintar(); }
  }

  function ficha(a, tramo, area) {
    const completo = +a.inicio_min === +tramo.inicio_min && +a.fin_min === +tramo.fin_min;
    const sub = completo ? "" : `<span class="hc-sub">${esc(segTxt([[+a.inicio_min, +a.fin_min]]))}</span>`;
    const nom = a.worker_id == null ? "Sin asignar" : nombre(persona(a.worker_id) || { nombre: a.nombre || horNombre(a.worker_id) });
    const aviso = a.worker_id != null && !puede(a.worker_id, area.id) ? "⚠ " : "";
    const tono = a.worker_id == null ? "" : ` style="${colorPersona(a.worker_id)}"`;
    if (a._prop) {
      const i = P.prop.indexOf(P.prop.find((x) => x.worker_id === a.worker_id && x.dia === a.dia && x.area_id === a.area_id && +x.inicio_min === +a.inicio_min));
      return `<span class="hc-propc"><button type="button" class="hc-ficha prop"${tono} data-hc-prop="${i}" title="${esc(a.porque || "")}" aria-label="Fijar a ${esc(nom)}">${esc(aviso + nom)}${sub}</button><button type="button" class="hc-x" data-hc-prop="${i}" data-hc-quitar aria-label="Quitar la propuesta de ${esc(nom)}">×</button></span>`;
    }
    const choca = a.worker_id != null ? ausente(a.worker_id, a.dia) : null;
    return `<button type="button" class="hc-ficha ${completo ? "" : "parcial"} ${a.worker_id == null ? "vacante" : ""} ${choca ? "choca" : ""}"${tono} data-act="hor-editar" data-id="${a.id}" title="${esc(horFranja(a.inicio_min, a.fin_min, a.fin_abierto))}${choca ? " · ¡está de " + esc(String(choca.tipo || "ausencia").replace("_", " ")) + "! Quita este turno" : ""}">${esc((choca ? "⚠ " : aviso) + nom)}${sub}</button>`;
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
      ${P.verAvisos ? l.map((c) => `<span class="hc-av ${c.severidad === "bloquea" ? "bloq" : ""}">${esc(horAviso(c.mensaje))}</span>`).join("") : ""}</div>`;
  }

  // ── La bandeja de abajo ──────────────────────────────────────────────────
  function bandeja() {
    const comp = tramosTurno().map((t) => `${corto(+t.inicio_min)}–${corto(+t.fin_min, true)}`).join(" / ");
    const tipos = [["turno", "Completo", comp], ["partido", "Partido", segTxt(P.partido)], ["refuerzo", "Refuerzo", segTxt([P.refuerzo])]]
      .map(([k, n, det]) => `<button type="button" class="hc-tipo ${P.tipo === k ? "on" : ""}" data-hc-tipo="${k}" aria-pressed="${P.tipo === k}" title="${esc(det)}"><b>${n}</b></button>`).join("");
    // Quien ya tiene puestas las horas de su contrato se ve apagado y va al final: así a la vista
    // solo quedan los que aún faltan. El orden de los demás no cambia.
    const completo = (w) => { if (fueraSemana(w.id)) return true; const obj = contratoMin(w.id); return obj != null && minutosDe(w.id) >= obj; };
    const lista = (HOR.equipo || []).map((w, i) => ({ w, i, c: completo(w) })).sort((a, b) => (a.c - b.c) || (a.i - b.i));
    const gente = lista.map(({ w, c }) => {
      const min = minutosDe(w.id), obj = contratoMin(w.id);
      const est = obj == null ? "" : min > obj ? "pasa" : min === obj ? "justo" : "";
      const on = String(P.sel) === String(w.id);
      const fuera = fueraSemana(w.id);
      return `<button type="button" class="hc-per ${on ? "on" : ""} ${c ? "completo" : ""} ${fuera ? "fuera" : ""}" data-hc-per="${w.id}" aria-pressed="${on}" style="${colorPersona(w.id)}"
        title="${esc(nombreCompleto(w))}${fueraSemana(w.id) ? " · fuera toda la semana" : c ? " · ya tiene sus horas" : ""}" aria-label="${esc(nombreCompleto(w))}: ${esc(horas(min))}${obj != null ? " de " + esc(horas(obj)) : ""}${c ? ", ya tiene sus horas" : ""}. Toca para elegir, mantén pulsado para ver su semana">
        <span>${esc(nombre(w))}</span>${fuera ? marcaAus(w.id) : `${marcaAus(w.id)}<span class="hc-h ${est}">${decH(min)}${obj != null ? "/" + decH(obj) : ""} h</span>`}</button>`;
    }).join("");
    return `<div class="hc-bf">
        <span class="hc-et">TIPO DE TURNO</span>${tipos}
        ${P.tipo !== "turno" ? linea() : ""}</div>
      <div class="hc-bf">
        <span class="hc-et">EQUIPO</span>
        <div class="hc-gente">${gente || '<span class="mut">No hay nadie en la plantilla de este local.</span>'}</div>
        ${P.pila.length ? `<button type="button" class="hc-b hc-deshacer" data-hc="deshacer"><svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true"><path d="M5 3L2 6l3 3M2 6h7a4 4 0 0 1 0 8H6" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>Deshacer</button>` : ""}
        <button type="button" class="hc-b hc-goma ${P.sel === "__goma" ? "on" : ""}" data-hc="goma" aria-pressed="${P.sel === "__goma"}">Borrar</button></div>`;
  }

  // La línea del tiempo de partidos y refuerzos: se arrastran los puntos o se toca la línea.
  function linea() {
    const [lo, hi] = rangoLinea();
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

  // Repintar SIN cambiar el bloque de fuera. El panel anima todo lo que entra en la pantalla
  // (#view.enter > *: medio segundo desde transparente), y cambiar el bloque entero a cada
  // toque repetía esa animación: el parpadeo. Si ya hay un cuadrante (o Ajustes) en pantalla
  // se cambia solo lo de dentro y la animación no vuelve a saltar.
  function ponerHtml(v, html) {
    const actual = v.firstElementChild;
    const t = document.createElement("template");
    t.innerHTML = String(html).trim();
    const nuevo = t.content.firstElementChild;
    if (actual && nuevo && t.content.childElementCount === 1 && v.childElementCount === 1
        && actual.classList.contains("hc") && nuevo.classList.contains("hc")) {
      const alto = actual.classList.contains("alto");
      actual.className = nuevo.className;
      if (alto) actual.classList.add("alto");
      actual.innerHTML = nuevo.innerHTML;
      return;
    }
    v.innerHTML = html;
  }
  window.HOR_PONER_HTML = ponerHtml;

  window.HOR_CUADRANTE_PINTAR = () => pintar();
  function pintar() {
    if (!activo()) return;
    const v = document.getElementById("view");
    if (!v) return;
    const y = window.scrollY, sc = v.closest(".main, main")?.scrollTop;
    const cont = v.closest(".content");
    const sy = cont?.scrollTop;
    const tabla = v.querySelector(".hc-tabla")?.scrollTop;
    ponerHtml(v, renderHorarios());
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
  // Todo cambio se aplica primero en pantalla (al instante) y se guarda detrás, en una cola que
  // va de uno en uno y en orden. Un turno recién puesto lleva un id provisional («tmp-N») hasta
  // que el servidor contesta con el suyo. Cuando la cola se vacía se relee la semana para que
  // lo que se ve sea exactamente lo guardado. Si algo falla, se avisa y se relee: la pantalla
  // nunca se queda mintiendo.
  // La semana se fija al tocar, no al guardar: si mientras la cola trabaja se cambia de semana
  // o de local, cada turno va a la semana donde se puso. Con local + lunes el servidor usa el
  // borrador de esa semana (o lo crea), y se niega si está publicada.
  const destino = () => ({ local: HOR.local, lunes: (HOR.dias || [])[0] });
  const idReal = (id) => { let x = id; while (P.idNuevo.has(String(x))) x = P.idNuevo.get(String(x)); return x; };
  const cola = { p: Promise.resolve(), n: 0, error: false, ver: 0 };
  let tmpN = 0;

  function enCola(fn) {
    cola.n++;
    cola.p = cola.p
      .then(() => (cola.error ? null : fn()))
      .catch((e) => {
        cola.error = true;
        if (e.message !== "noauth") avisar(`No se ha podido guardar: ${e.message}. Vuelvo a cargar la semana tal como está guardada.`, "aviso");
      })
      .finally(() => {
        cola.n--;
        if (!cola.n) {
          if (cola.error) { P.pila = []; P.idNuevo.clear(); }
          cola.error = false;
          refrescar();
        }
      });
  }

  async function crearSrv(datos, dest) {
    const r = await apiSend("POST", "/api/horarios/asignacion", { ...dest, tipo: "turno", ...datos });
    if (r.semana && HOR.local === dest.local && HOR.lunes === dest.lunes) HOR.semana = r.semana;
    if (r.aviso?.mensaje) { avisar(horAviso(r.aviso.mensaje), "aviso"); pintar(); }
    return r.asignacion;
  }

  // En pantalla ya, en el servidor después.
  function ponerLocal(datos) {
    const a = { id: "tmp-" + (++tmpN), tipo: "turno", fin_abierto: false, ...datos };
    HOR.asignaciones = [...(HOR.asignaciones || []), a];
    cola.ver++;
    const dest = destino();
    enCola(async () => { const n = await crearSrv(datos, dest); if (n) P.idNuevo.set(String(a.id), String(n.id)); });
    return a;
  }
  function quitarLocal(a) {
    HOR.asignaciones = (HOR.asignaciones || []).filter((x) => x !== a && String(x.id) !== String(a.id));
    cola.ver++;
    enCola(() => apiSend("DELETE", `/api/horarios/asignacion/${encodeURIComponent(idReal(a.id))}`));
  }
  const buscar = (id) => { const r = String(idReal(id)); return (HOR.asignaciones || []).find((x) => String(x.id) === r || String(x.id) === String(id)); };
  const copia = (a) => ({ worker_id: a.worker_id, dia: a.dia, area_id: a.area_id, tramo_id: a.tramo_id,
    inicio_min: +a.inicio_min, fin_min: +a.fin_min, fin_abierto: !!a.fin_abierto, tipo: a.tipo || "turno", nota: a.nota || null });

  // Releer la semana sin esqueleto de carga. Si mientras tanto se ha tocado algo, la respuesta
  // ya es vieja y se descarta: la cola volverá a pedirla cuando acabe.
  async function refrescar() {
    const ver = cola.ver;
    try {
      const j = await apiRaw(`/api/horarios/semana?local=${encodeURIComponent(HOR.local)}&lunes=${HOR.lunes}`);
      if (CURRENT !== "horarios" || cola.n || ver !== cola.ver || j.lunes && j.lunes !== HOR.lunes) return;
      HOR = { ...HOR, ...j, conflictos: HOR.conflictos };
      cacheSem.set(claveSem(HOR.local, HOR.lunes), j);
      pintar();
      if (HOR.semana && typeof horConflictos === "function") horConflictos(true);
    } catch (e) { if (e.message !== "noauth") toast("No se pudo actualizar: " + e.message); }
  }

  function ponerEn(dia, tramoId, areaId, workerId, deshacer) {
    const tramo = tramosTurno().find((t) => String(t.id) === String(tramoId));
    if (!tramo) return;
    // Un refuerzo en una casilla que tiene uno pendiente entra justo en las horas que pide
    // («falta 1R»): cuenta como cubierto si dura lo configurado y cae dentro de su horquilla.
    const pend = P.tipo === "refuerzo" ? (faltas().get(`${dia}|${tramoId}|${areaId}`)?.refs || [])[0] : null;
    const segs = P.tipo === "turno" ? [[+tramo.inicio_min, +tramo.fin_min]]
      : P.tipo === "refuerzo" ? [pend ? [pend.ini, pend.ini + pend.dur] : P.refuerzo.slice()]
      : P.partido.map((x) => x.slice());
    // Nadie está en dos sitios a la vez: lo que choca con las horas nuevas ese día se quita.
    const choca = turnosDe(workerId).filter((a) => a.dia === dia && segs.some(([f, e]) => +a.inicio_min < e && f < +a.fin_min));
    for (const a of choca) { quitarLocal(a); deshacer.push({ op: "crear", datos: copia(a), id: a.id }); }
    for (const sg of segs) {
      const t = tramoDe(sg, tramo);
      const a = ponerLocal({ worker_id: Number(workerId), dia, area_id: Number(areaId), tramo_id: t ? t.id : Number(tramoId), inicio_min: sg[0], fin_min: sg[1] });
      deshacer.push({ op: "borrar", id: a.id });
    }
  }

  function guardarDeshacer(deshacer) {
    if (deshacer.length) P.pila.push(deshacer.reverse());
    if (P.pila.length > 30) P.pila.shift();
  }

  function tocarCelda(dia, tramoId, areaId) {
    if (!P.sel) { P.empujon = true; pintar(); return; }
    P.aviso = ""; P.empujon = false;
    if (P.sel !== "__goma") {
      const aus = ausente(P.sel, dia);
      if (aus) { avisar(`${nombre(persona(P.sel))} no está disponible ese día (${cap(String(aus.tipo || "ausencia").replace("_", " "))}).`, "aviso"); pintar(); return; }
    }
    const enCelda = (HOR.asignaciones || []).filter((a) => a.dia === dia && String(a.tramo_id) === String(tramoId)
      && String(a.area_id) === String(areaId) && esTurno(a));
    const deshacer = [];
    const quitar = (lista) => lista.forEach((a) => { quitarLocal(a); deshacer.push({ op: "crear", datos: copia(a), id: a.id }); });
    if (P.sel === "__goma") quitar(enCelda);
    else {
      const mios = enCelda.filter((a) => String(a.worker_id) === String(P.sel));
      if (mios.length) quitar(mios);
      else ponerEn(dia, tramoId, areaId, P.sel, deshacer);
    }
    guardarDeshacer(deshacer);
    pintar();
  }

  // Tocar el nombre de un puesto: la persona elegida, los 7 días en ese puesto y turno.
  function llenarFila(tramoId, areaId) {
    if (!P.sel || P.sel === "__goma") { P.empujon = true; pintar(); return; }
    P.aviso = ""; P.empujon = false;
    const deshacer = [];
    let saltados = 0;
    for (const dia of HOR.dias || []) {
      if (ausente(P.sel, dia)) { saltados++; continue; }
      const ya = turnosDe(P.sel).some((a) => a.dia === dia && String(a.tramo_id) === String(tramoId) && String(a.area_id) === String(areaId));
      if (!ya) ponerEn(dia, tramoId, areaId, P.sel, deshacer);
    }
    if (saltados) avisar(`Puesto toda la semana. ${saltados === 1 ? "Se ha saltado 1 día" : `Se han saltado ${saltados} días`} en que no está disponible.`, "ok");
    guardarDeshacer(deshacer);
    pintar();
  }

  function deshacerUltimo() {
    const ops = P.pila.pop();
    if (!ops) return;
    for (const o of ops) {
      if (o.op === "borrar") { const x = buscar(o.id); if (x) quitarLocal(x); }
      else { const a = ponerLocal(o.datos); if (o.id != null) P.idNuevo.set(String(o.id), String(a.id)); }
    }
    avisar("Cambio deshecho.");
    pintar();
  }

  // ── Cambiar de semana al instante ─────────────────────────────────────────
  // Cada semana leída se guarda en memoria, y al abrir una se leen también la anterior y la
  // siguiente. Así ‹ y › pintan al momento con lo último que se sabe y, detrás, se lee la
  // semana de nuevo: si ha cambiado algo, se repinta. Si mientras tanto se toca una casilla,
  // la lectura vieja se descarta (manda lo que se acaba de tocar).
  const cacheSem = new Map();
  const claveSem = (local, lunes) => `${local}|${lunes}`;
  const leerSemana = (local, lunes) => apiRaw(`/api/horarios/semana?local=${encodeURIComponent(local)}&lunes=${lunes}`)
    .then((j) => { cacheSem.set(claveSem(local, lunes), j); if (cacheSem.size > 24) cacheSem.delete(cacheSem.keys().next().value); return j; });
  const sumarSemanas = (lunes, n) => new Date(Date.parse(lunes + "T12:00:00Z") + n * 7 * 86400000).toISOString().slice(0, 10);
  function precargarVecinas(local, lunes) {
    for (const n of [-1, 1]) {
      const l = sumarSemanas(lunes, n);
      if (!cacheSem.has(claveSem(local, l))) leerSemana(local, l).catch(() => {});
    }
  }

  if (typeof loadHorarios === "function") {
    const cargaBase = loadHorarios;
    const cargar = async function () {
      if (typeof horScope === "function") horScope();
      if (!HOR.lunes && typeof resLunes === "function") HOR.lunes = resLunes(todayStr());
      if (clasica || HOR.periodo !== "semana" || !["areas", "personas"].includes(HOR.vista) || !HOR.local) return cargaBase.apply(this, arguments);
      const view = document.getElementById("view");
      const local = HOR.local, lunes = HOR.lunes, carga = ++HOR.carga;
      if (typeof horLimpiaDrag === "function") horLimpiaDrag();
      // Recargar la MISMA semana (tras publicar, editar un turno…) deja la pantalla como está
      // hasta que llega la respuesta: lo guardado en memoria podría ser de antes del cambio.
      const misma = !!view.querySelector(".hc") && P.vista === claveSem(local, lunes);
      const guardada = misma ? null : cacheSem.get(claveSem(local, lunes));
      if (window.HOR_AJUSTES?.abierto) window.HOR_AJUSTES.abierto = false;   // ir a una semana = salir de Ajustes
      if (window.HOR_VAC?.abierto) window.HOR_VAC.abierto = false;           // … y de Vacaciones
      if (guardada && !cola.n) { HOR = { ...HOR, ...guardada, conflictos: null }; ponerHtml(view, renderHorarios()); ajustarAlto(); }
      else if (!guardada && !misma) view.innerHTML = typeof skeleton === "function" ? skeleton() : "";
      const ver = cola.ver;
      try {
        const j = await leerSemana(local, lunes);
        if (carga !== HOR.carga || local !== HOR.local || lunes !== HOR.lunes || CURRENT !== "horarios") return;
        // Si mientras llegaba la semana se abrió Ajustes, no se le pinta el cuadrante encima:
        // se guarda lo leído y ya está (era el «parece que se recarga» de Ajustes).
        if (window.HOR_AJUSTES?.abierto || window.HOR_VAC?.abierto) { HOR = { ...HOR, ...j }; return; }
        if (!cola.n && ver === cola.ver) {
          HOR = { ...HOR, ...j, conflictos: guardada ? HOR.conflictos : null };
          ponerHtml(view, renderHorarios()); ajustarAlto();
        }
        if (HOR.semana && typeof horConflictos === "function") horConflictos(true);
        precargarVecinas(local, lunes);
      } catch (e) { if (e.message !== "noauth" && !guardada) view.innerHTML = errorCard(e.message); }
    };
    window.loadHorarios = cargar;
    try { if (typeof VIEWS === "object" && VIEWS) VIEWS.horarios = cargar; } catch { /* sin mapa de vistas */ }
  }

  // ── Rellenar huecos ──────────────────────────────────────────────────────
  // Pide al generador SOLO lo que falta (respeta lo ya puesto) y lo enseña en la rejilla con
  // borde discontinuo. Nada se guarda hasta fijar un nombre o aceptar la propuesta. Volver a
  // pedir intenta no repetir a la misma persona en el mismo sitio. Es lo único que espera al
  // servidor, porque la propuesta la calcula él; antes se vacía la cola para que vea lo último.
  async function rellenar() {
    if (P.ocupado) return;
    P.ocupado = true; P.sel = null; avisar("Buscando a quién poner…", "on"); pintar();
    const evitar = (P.prop || []).map((a) => `${a.dia}|${a.area_id}|${a.worker_id}`).concat(P.propInfo?.evitar || []);
    try {
      await cola.p;
      const j = await apiSend("POST", "/api/horarios/generar", { local: HOR.local, lunes: HOR.lunes, rellenar: true, evitar });
      P.prop = j.asignaciones || [];
      P.propInfo = { evitar };
      P.aviso = "";
      if (!P.prop.length) {
        P.prop = null;
        let quedan = 0; for (const o of faltas().values()) quedan += o.t + o.r;
        avisar(quedan ? "No hay nadie más disponible para los huecos que quedan sin pasar de su contrato (más 2 h de margen) o romper descansos." : "No hay huecos por cubrir: los mínimos ya están puestos.", quedan ? "aviso" : "ok");
      }
    } catch (e) { if (e.message !== "noauth") avisar(e.message, "aviso"); }
    finally { P.ocupado = false; pintar(); }
  }
  function fijarPropuesta(i) {
    const a = P.prop?.[i];
    if (!a) return;
    P.prop.splice(i, 1);
    if (!P.prop.length) P.prop = null;
    const n = ponerLocal({ worker_id: a.worker_id, dia: a.dia, area_id: a.area_id, tramo_id: a.tramo_id ?? tramoDe([+a.inicio_min, +a.fin_min])?.id,
      inicio_min: +a.inicio_min, fin_min: +a.fin_min });
    P.pila.push([{ op: "borrar", id: n.id }]);
    pintar();
  }
  function aceptarPropuesta() {
    if (!P.prop?.length) return;
    // Un refuerzo llega sin tramo: se le pone el de sus horas para que salga en su fila.
    const lista = P.prop.map((a) => ({ ...a, tramo_id: a.tramo_id ?? tramoDe([+a.inicio_min, +a.fin_min])?.id ?? null }));
    const n = lista.length;
    const temporales = lista.map((a) => ({ id: "tmp-" + (++tmpN), tipo: "turno", ...copia(a) }));
    HOR.asignaciones = [...(HOR.asignaciones || []), ...temporales];
    P.prop = null; P.propInfo = null;
    cola.ver++;
    avisar(`Propuesta guardada: ${n} ${n === 1 ? "turno" : "turnos"} en el borrador. Revísalo antes de publicar.`);
    pintar();
    const { local, lunes } = destino();
    const url = `/api/horarios/semana?local=${encodeURIComponent(local)}&lunes=${lunes}`;
    enCola(async () => {
      const antes = new Set(((await apiRaw(url)).asignaciones || []).map((a) => String(a.id)));
      await apiSend("POST", "/api/horarios/generar/aceptar", { local, lunes, reemplazar: false, asignaciones: lista });
      const j = await apiRaw(url);
      const nuevos = (j.asignaciones || []).filter((a) => !antes.has(String(a.id)));
      if (nuevos.length) P.pila.push(nuevos.map((a) => ({ op: "borrar", id: a.id })));
    });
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
    const nom = e.target.closest(".hcm-gente .hc-ficha[data-act]");
    if (nom && editable()) {
      e.preventDefault(); e.stopPropagation();
      if (String(nom.dataset.id).startsWith("tmp-")) return toast("Guardando ese turno… tócalo otra vez en un momento.");
      return tocarNombre(nom.dataset.id);
    }
    const celda = e.target.closest("[data-hc-celda]");
    if (celda && editable()) {
      const fichaGuardada = e.target.closest(".hc-ficha[data-act]");
      if (fichaGuardada && !P.sel) {
        // Abre el turno, como siempre; uno recién puesto espera a tener su id del servidor.
        if (String(fichaGuardada.dataset.id).startsWith("tmp-")) { e.preventDefault(); e.stopPropagation(); avisar("Guardando ese turno… tócalo otra vez en un momento."); pintar(); }
        return;
      }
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
      else if (k === "money") {
        P.money = !P.money; P.facEditar = false;
        try { localStorage.setItem("hor_facturacion", P.money ? "1" : "0"); } catch { /* sin almacenamiento */ }
        pintar();
      }
      else if (k === "dia") { P.dia = t.dataset.dia; P.aviso = ""; pintar(); }
      else if (k === "poner") elegirPersona(t.dataset.dia, t.dataset.tramo, t.dataset.area);
      else if (k === "avisos-mv") modal("Avisos de la semana", `<ul class="hcm-avisos">${avisosLista().map((c) => `<li class="${c.severidad === "bloquea" ? "bloq" : ""}">${esc(horAviso(c.mensaje))}</li>`).join("")}</ul>`);
      else if (k === "pers-dia") abrirDia(Number(t.dataset.i));
      else if (k === "fac-nominas") guardarPersonal(null, P.fac.objetivo_pct);
      else if (k === "fac-editar") { P.facEditar = true; pintar(); }
      else if (k === "fac-cancelar") { P.facEditar = false; pintar(); }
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

  document.addEventListener("submit", async (e) => {
    const f = e.target.closest?.("[data-hc-fac-form]");
    if (!f) return;
    e.preventDefault();
    const d = new FormData(f);
    guardarPersonal(String(d.get("coste_hora")).replace(",", "."), d.get("objetivo_pct"));
  });
  // Sin coste (null) se usa siempre el de las nóminas, que se pone al día solo.
  async function guardarPersonal(coste_hora, objetivo_pct) {
    // Si solo se cambia el objetivo y el coste venía de las nóminas, sigue viniendo de ellas.
    if (coste_hora != null && !P.fac.a_mano && Number(coste_hora) === Number(P.fac.coste_hora)) coste_hora = null;
    try {
      const r = await apiSend("PUT", "/api/horarios/facturacion", { local: HOR.local, coste_hora, objetivo_pct });
      P.fac = { ...P.fac, coste_hora: r.coste_hora, objetivo_pct: r.objetivo_pct, a_mano: r.a_mano };
      P.facEditar = false;
      avisar(`Guardado: ${String(r.coste_hora ?? "—").replace(".", ",")} € la hora y personal al ${r.objetivo_pct} %.`);
    } catch (err) { if (err.message !== "noauth") avisar(err.message, "aviso"); }
    pintar();
  }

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
    const [lo, hi] = rangoLinea();
    const r = l.getBoundingClientRect();
    const v = lo + Math.min(1, Math.max(0, (x - r.left) / r.width)) * (hi - lo);
    return Math.round(v / PASO) * PASO;
  }
  function puntos() { return P.tipo === "refuerzo" ? [...P.refuerzo] : P.partido.flat(); }
  function fijar(i, v) {
    const p = puntos();
    const lo = i === 0 ? rangoLinea()[0] : p[i - 1] + (i % 2 ? PASO : 0);
    const hi = i === p.length - 1 ? rangoLinea()[1] : p[i + 1] - (i % 2 ? 0 : PASO);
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

  // El menú lateral se queda como en el resto del panel (Uriel lo pidió así): Horarios no lo
  // pliega. Si la ventana cambia de tamaño, se reajusta la altura del cuadrante.
  window.addEventListener("resize", () => requestAnimationFrame(ajustarAlto));

  // Cambiar de local o de semana suelta a la persona elegida y la propuesta: son de otro cuadrante.
  let ultimo = "";
  // Entrar directamente por #horarios (o recargar) pintaba la vista CLÁSICA: el panel hace su
  // primer pintado antes de que este fichero haya sustituido renderHorarios (auditoría RR.HH.,
  // 18 dic 2026: 8 de 8 veces). Si toca el cuadrante y en pantalla no está, se repinta una vez.
  const asegurarCuadrante = () => {
    try {
      const v = document.getElementById("view");
      if (v && activo() && HOR.dias && HOR.dias.length && !v.querySelector("[data-hc]")) v.innerHTML = window.renderHorarios();
    } catch { /* sin datos aún: lo intentará la siguiente vuelta */ }
  };
  setTimeout(asegurarCuadrante, 0);
  setInterval(() => {
    asegurarCuadrante();
    const k = `${HOR?.local}|${HOR?.lunes}`;
    if (k !== ultimo) { ultimo = k; P.sel = null; P.mirar = null; P.pila = []; P.idNuevo.clear(); P.aviso = ""; P.prop = null; P.propInfo = null; P.empujon = false; }
  }, 1000);
})();
