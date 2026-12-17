"use strict";
/* Horarios · Vacaciones en calendario.
 *
 * Como el calendario que hacen los encargados a mano: se elige a una persona y se tocan (o se
 * arrastran) los días en el calendario. Seis meses a la vista, cada persona con su color.
 *
 * Guarda con los endpoints de siempre, sin tablas nuevas:
 *   añadir días → POST /api/horarios/ausencia (nace aprobada; la pone un responsable)
 *   quitar días → DELETE /api/horarios/ausencia/:id, que NO borra: cancela y deja histórico.
 *     Si se quitan días del medio de unas vacaciones, se cancela la ausencia y se vuelven a
 *     crear los trozos que quedan a cada lado, con el mismo motivo.
 * Tocar un día que la persona ya tiene lo quita; tocar uno libre lo añade. Arrastrando se hace
 * lo mismo con todo el tramo, según cómo esté el primer día que se toca.
 */
(function () {
  const DOW = ["LUN", "MAR", "MIÉ", "JUE", "VIE", "SÁB", "DOM"];
  const MESES = ["enero", "febrero", "marzo", "abril", "mayo", "junio", "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre"];
  const TIPOS = { vacaciones: "Vacaciones", asuntos_propios: "Asuntos propios", permiso: "Permiso", baja: "Baja" };
  const PALETA = ["#F28B7D", "#8FD3E8", "#7ED9A8", "#F5CF5B", "#3CC8D2", "#9DB8F2", "#F6B07F", "#D7B4F4", "#5B83E3", "#F29AB8", "#E5534B", "#A8D672", "#C9A27A", "#7FB3B0"];

  const V = window.HOR_VAC = { abierto: false, local: "", equipo: [], aus: [], desde: "", sel: null, tipo: "vacaciones", ocupado: false, error: "", arrastre: null };

  const esc2 = (s) => (typeof esc === "function" ? esc(s) : String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c])));
  const iso = (d) => d.toISOString().slice(0, 10);
  const masDias = (f, n) => { const d = new Date(f + "T12:00:00Z"); d.setUTCDate(d.getUTCDate() + n); return iso(d); };
  const pila = (w) => { const n = String(w?.nombre || w?.username || "").trim().split(/\s+/)[0] || "—"; return n.charAt(0).toUpperCase() + n.slice(1).toLowerCase(); };
  const color = (id) => { const i = V.equipo.findIndex((w) => String(w.id) === String(id)); return PALETA[(i < 0 ? 0 : i) % PALETA.length]; };
  const activas = () => V.aus.filter((a) => a.estado === "aprobada" || a.estado === "pendiente");
  const deDia = (dia) => activas().filter((a) => a.desde <= dia && a.hasta >= dia);
  const tiene = (id, dia) => activas().some((a) => String(a.worker_id) === String(id) && a.desde <= dia && a.hasta >= dia);

  // Seis meses: de enero a junio o de julio a diciembre, como el calendario de papel.
  function semestreDe(fecha) { const [y, m] = fecha.split("-").map(Number); return `${y}-${m <= 6 ? "01" : "07"}-01`; }
  function meses() { const [y, m] = V.desde.split("-").map(Number); return Array.from({ length: 6 }, (_, i) => { const mm = m + i; return { y: y + Math.floor((mm - 1) / 12), m: ((mm - 1) % 12) + 1 }; }); }
  function finSemestre() { const ms = meses(), u = ms[5]; return iso(new Date(Date.UTC(u.y, u.m, 0, 12))); }

  async function cargar() {
    V.ocupado = true; pintar();
    try {
      const [pl, au] = await Promise.all([
        apiRaw(`/api/horarios/plantilla?local=${encodeURIComponent(V.local)}`),
        apiRaw(`/api/horarios/ausencias?local=${encodeURIComponent(V.local)}&desde=${V.desde}`),
      ]);
      V.equipo = (pl.equipo || []).slice().sort((a, b) => pila(a).localeCompare(pila(b), "es"));
      V.aus = (au.data || au.ausencias || []).filter((a) => a.desde <= finSemestre());
      V.error = "";
    } catch (e) { V.error = e.message; }
    V.ocupado = false; pintar();
  }

  async function abrir() {
    V.abierto = true; V.local = HOR.local; V.sel = null; V.error = "";
    V.desde = semestreDe(HOR.lunes || (typeof todayStr === "function" ? todayStr() : iso(new Date())));
    await cargar();
  }

  // ── Pintar ─────────────────────────────────────────────────────────────────
  function pintar() {
    const v = document.getElementById("view");
    if (!v || !V.abierto) return;
    const ms = meses();
    const nombreLocal = String(V.local).split(" - ").pop();
    const etiqueta = `${MESES[ms[0].m - 1]} – ${MESES[ms[5].m - 1]} ${ms[5].y}`;
    const gente = V.equipo.map((w) => {
      const on = String(V.sel) === String(w.id);
      const dias = diasDe(w.id);
      return `<button type="button" class="hv-per ${on ? "on" : ""}" data-hv-per="${w.id}" aria-pressed="${on}" style="--c:${color(w.id)}">
        <i></i><span>${esc2(pila(w))}</span>${dias ? `<small>${dias} d</small>` : ""}</button>`;
    }).join("");
    const goma = `<button type="button" class="hv-per goma ${V.sel === "__goma" ? "on" : ""}" data-hv-per="__goma" aria-pressed="${V.sel === "__goma"}"><i></i><span>Borrar</span></button>`;
    const tipos = Object.entries(TIPOS).map(([k, t]) => `<button type="button" class="${V.tipo === k ? "on" : ""}" data-hv-tipo="${k}" aria-pressed="${V.tipo === k}">${t}</button>`).join("");
    const aviso = V.error ? `<div class="hv-aviso mal">${esc2(V.error)}</div>`
      : V.sel === "__goma" ? `<div class="hv-aviso">Borrando: toca o arrastra sobre un día para quitar a todos los que estén ese día.</div>`
      : V.sel ? `<div class="hv-aviso sel" style="--c:${color(V.sel)}">Poniendo a <b>${esc2(pila(V.equipo.find((w) => String(w.id) === String(V.sel))))}</b> · ${esc2(TIPOS[V.tipo])} · toca un día o arrastra sobre varios (otra vez = quitar)</div>`
      : `<div class="hv-aviso">1 · Elige a una persona. 2 · Toca o arrastra los días en el calendario.</div>`;
    const hoy = typeof todayStr === "function" ? todayStr() : iso(new Date());
    const calendarios = ms.map(({ y, m }) => {
      const primero = new Date(Date.UTC(y, m - 1, 1, 12));
      const hueco = (primero.getUTCDay() + 6) % 7;
      const nDias = new Date(Date.UTC(y, m, 0, 12)).getUTCDate();
      const celdas = [];
      for (let i = 0; i < hueco; i++) celdas.push(`<div class="hv-d vacio"></div>`);
      for (let d = 1; d <= nDias; d++) {
        const dia = `${y}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
        const quien = deDia(dia);
        const dow = (hueco + d - 1) % 7;
        const fondo = quien.length === 1 ? `background:${color(quien[0].worker_id)}` : quien.length > 1
          ? `background:linear-gradient(135deg,${quien.slice(0, 3).map((a, i, l) => `${color(a.worker_id)} ${i / l.length * 100}% ${(i + 1) / l.length * 100}%`).join(",")})` : "";
        const nombres = quien.slice(0, 3).map((a) => {
          const w = V.equipo.find((x) => String(x.id) === String(a.worker_id));
          return `<span class="${a.estado === "pendiente" ? "pend" : ""}">${esc2(w ? pila(w) : a.nombre || "?")}${a.tipo !== "vacaciones" ? "·" + esc2((TIPOS[a.tipo] || a.tipo).slice(0, 4)) : ""}</span>`;
        }).join("") + (quien.length > 3 ? `<span>+${quien.length - 3}</span>` : "");
        const marca = V.sel && V.sel !== "__goma" && tiene(V.sel, dia) ? " suyo" : "";
        celdas.push(`<div class="hv-d${dow >= 5 ? " finde" : ""}${quien.length ? " lleno" : ""}${dia === hoy ? " hoy" : ""}${marca}" data-hv-dia="${dia}" style="${fondo}"
          role="button" tabindex="0" aria-label="${d} de ${MESES[m - 1]}${quien.length ? ": " + quien.map((a) => pila(V.equipo.find((x) => String(x.id) === String(a.worker_id)) || a)).join(", ") : ", libre"}">
          <b>${d}</b>${nombres}</div>`);
      }
      return `<section class="hv-mes"><h3>${MESES[m - 1].toUpperCase()} <span>${y}</span></h3>
        <div class="hv-sem">${DOW.map((x) => `<span>${x}</span>`).join("")}</div>
        <div class="hv-dias">${celdas.join("")}</div></section>`;
    }).join("");
    const html = `<div class="hv hc">
      <div class="hc-cab">
        <button type="button" class="hc-b" data-hv="volver" aria-label="Volver al cuadrante">‹ Cuadrante</button>
        <h1 class="hc-tit">Vacaciones<span class="hc-tit-l"> · ${esc2(nombreLocal)}</span></h1>
        <div class="hc-sem">
          <button type="button" class="hc-b hc-cuad" data-hv="prev" aria-label="Seis meses antes">‹</button>
          <span class="hc-semtxt">${esc2(etiqueta)}</span>
          <button type="button" class="hc-b hc-cuad" data-hv="next" aria-label="Seis meses después">›</button>
        </div>
        ${V.ocupado ? '<span class="hv-cargando">Guardando…</span>' : ""}
      </div>
      <div class="hv-barra">
        <div class="hv-gente">${gente}${goma}</div>
        <div class="hv-tipos hc-vistas" role="group" aria-label="Motivo">${tipos}</div>
      </div>
      ${aviso}
      <div class="hv-meses ${V.sel ? "pintando" : ""}">${calendarios}</div>
    </div>`;
    if (typeof window.HOR_PONER_HTML === "function") window.HOR_PONER_HTML(v, html); else v.innerHTML = html;
  }

  function diasDe(id) {
    const fin = finSemestre();
    let n = 0;
    for (const a of activas()) {
      if (String(a.worker_id) !== String(id) || a.tipo !== "vacaciones") continue;
      const d = a.desde < V.desde ? V.desde : a.desde, h = a.hasta > fin ? fin : a.hasta;
      if (h >= d) n += Math.round((Date.parse(h) - Date.parse(d)) / 86400000) + 1;
    }
    return n;
  }

  // ── Guardar un tramo ───────────────────────────────────────────────────────
  // poner=true: añade los días del tramo que la persona no tenga. poner=false: se los quita.
  async function aplicar(id, desde, hasta, poner) {
    if (hasta < desde) [desde, hasta] = [hasta, desde];
    V.ocupado = true; V.error = ""; pintar();
    try {
      if (poner) {
        // Solo los huecos: los días que ya tiene se dejan como están.
        let ini = null;
        for (let d = desde; d <= masDias(hasta, 1); d = masDias(d, 1)) {
          const libre = d <= hasta && !tiene(id, d);
          if (libre && !ini) ini = d;
          if (!libre && ini) { await apiSend("POST", "/api/horarios/ausencia", { worker_id: Number(id), tipo: V.tipo, desde: ini, hasta: masDias(d, -1) }); ini = null; }
        }
      } else {
        const tocadas = activas().filter((a) => String(a.worker_id) === String(id) && a.desde <= hasta && a.hasta >= desde);
        for (const a of tocadas) {
          await apiSend("DELETE", `/api/horarios/ausencia/${a.id}`);
          // Lo que queda a cada lado del tramo quitado se vuelve a poner igual que estaba.
          const cuerpo = { worker_id: Number(id), tipo: a.tipo, estado: a.estado === "pendiente" ? "pendiente" : "aprobada", motivo: a.motivo || undefined };
          if (a.desde < desde) await apiSend("POST", "/api/horarios/ausencia", { ...cuerpo, desde: a.desde, hasta: masDias(desde, -1) });
          if (a.hasta > hasta) await apiSend("POST", "/api/horarios/ausencia", { ...cuerpo, desde: masDias(hasta, 1), hasta: a.hasta });
        }
      }
    } catch (e) { V.error = e.message; }
    await cargar();
  }

  async function borrarDia(desde, hasta) {
    if (hasta < desde) [desde, hasta] = [hasta, desde];
    const ids = [...new Set(activas().filter((a) => a.desde <= hasta && a.hasta >= desde).map((a) => String(a.worker_id)))];
    for (const id of ids) await aplicar(id, desde, hasta, false);
  }

  // ── Tocar y arrastrar ──────────────────────────────────────────────────────
  const diaEn = (x, y) => document.elementFromPoint(x, y)?.closest?.("#view .hv [data-hv-dia]");
  function marcarTramo() {
    const t = V.arrastre; if (!t) return;
    const [a, b] = [t.desde, t.hasta].sort();
    document.querySelectorAll("#view .hv [data-hv-dia]").forEach((c) => c.classList.toggle("tramo", c.dataset.hvDia >= a && c.dataset.hvDia <= b));
  }
  document.addEventListener("pointerdown", (e) => {
    const c = e.target.closest?.("#view .hv [data-hv-dia]");
    if (!c || !V.abierto || !V.sel || V.ocupado) return;
    e.preventDefault();
    const dia = c.dataset.hvDia;
    V.arrastre = { desde: dia, hasta: dia, poner: V.sel !== "__goma" && !tiene(V.sel, dia) };
    marcarTramo();
  });
  document.addEventListener("pointermove", (e) => {
    if (!V.arrastre) return;
    const c = diaEn(e.clientX, e.clientY);
    if (c && c.dataset.hvDia !== V.arrastre.hasta) { V.arrastre.hasta = c.dataset.hvDia; marcarTramo(); }
  });
  const soltar = () => {
    const t = V.arrastre; V.arrastre = null;
    if (!t) return;
    if (V.sel === "__goma") borrarDia(t.desde, t.hasta);
    else aplicar(V.sel, t.desde, t.hasta, t.poner);
  };
  document.addEventListener("pointerup", soltar);
  document.addEventListener("pointercancel", () => { V.arrastre = null; marcarTramo(); });
  document.addEventListener("keydown", (e) => {
    const c = e.target.closest?.("#view .hv [data-hv-dia]");
    if (!c || !V.sel || (e.key !== "Enter" && e.key !== " ")) return;
    e.preventDefault();
    const d = c.dataset.hvDia;
    if (V.sel === "__goma") borrarDia(d, d); else aplicar(V.sel, d, d, !tiene(V.sel, d));
  });

  document.addEventListener("click", (e) => {
    const abre = e.target.closest?.('#view .hc [data-act="hor-vacaciones"]');
    if (abre) { e.preventDefault(); e.stopPropagation(); abrir(); return; }
    if (!V.abierto) return;
    const p = e.target.closest?.("#view .hv [data-hv-per]");
    if (p) { V.sel = String(V.sel) === p.dataset.hvPer ? null : p.dataset.hvPer; pintar(); return; }
    const t = e.target.closest?.("#view .hv [data-hv-tipo]");
    if (t) { V.tipo = t.dataset.hvTipo; pintar(); return; }
    const b = e.target.closest?.("#view .hv [data-hv]");
    if (!b) return;
    const k = b.dataset.hv;
    if (k === "volver") { V.abierto = false; loadHorarios(); return; }
    if (k === "prev" || k === "next") {
      const [y, m] = V.desde.split("-").map(Number);
      const d = new Date(Date.UTC(y, m - 1 + (k === "next" ? 6 : -6), 1, 12));
      V.desde = iso(d); cargar();
    }
  }, true);
})();
