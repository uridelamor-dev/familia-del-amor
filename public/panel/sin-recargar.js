// VALIDAR, GUARDAR O BORRAR NO «RECARGA» LA PANTALLA (Uriel, dic 2026).
//
// Casi todas las pantallas, después de guardar, vuelven a pedir sus datos: primero se vaciaban
// («Cargando…» o los bloques grises), y al volver se había perdido el sitio y se habían cerrado los
// desplegables. Los datos se tienen que volver a pedir —es lo que asegura que se ve lo guardado de
// verdad—, pero sin vaciar nada: lo de antes se queda a la vista y se cambia de golpe por lo nuevo.
//
// Va en UN SOLO SITIO y no pantalla por pantalla: mira lo que pasa justo después de que el servidor
// confirme un guardado. Las pantallas no tienen que saber nada de esto, tampoco las futuras.
//  · Entrar en una pantalla, cambiar de pestaña o filtrar sigue enseñando «Cargando…».
//  · El botón que se acaba de pulsar se queda bloqueado hasta que llega lo nuevo: no se guarda dos veces.
//  · Si se guarda otra cosa mientras llega una lectura, esa lectura ya es vieja y se repite.
(() => {
  const ESPERA_INICIO = 700, ESPERA_LECTURA = 15000, ESPERA_RESTO = 2500;
  const AVISO = /^(Cargando|Recalculando|Calculando)\b/;
  const AMBITO = "#view details, .modal details";
  let escrituras = 0, hasta = 0, foto = null, pulsado = null, fin = 0, alto = 0;

  // ── Cómo estaba todo: desplegables abiertos y listas desplazadas ─────────────────────────
  const limpio = (t) => String(t || "").replace(/[\d.,€%+\-–—·()/:]+/g, " ").replace(/\s+/g, " ").trim().slice(0, 80);
  const claveDe = (d) => d.id || limpio(d.querySelector(":scope > summary")?.textContent);
  // Los pasos de un asistente se abren y se cierran solos: ahí manda la pantalla.
  const vale = (d) => !d.name && !d.classList.contains("promo-step");
  function desplegables() {
    const m = new Map(), rep = new Set();
    for (const d of document.querySelectorAll(AMBITO)) {
      const k = vale(d) && claveDe(d); if (!k) continue;
      if (m.has(k)) rep.add(k); else m.set(k, d);
    }
    for (const k of rep) m.delete(k);   // dos que se llaman igual: no se adivina cuál era
    return m;
  }
  const marcaDe = (e) => e.id ? "#" + e.id : typeof e.className === "string" && e.className ? e.tagName + "." + e.className : "";
  const pantalla = () => location.hash + "|" + limpio(document.querySelector("#view h1")?.textContent);
  function fotografiar() {
    const view = document.getElementById("view"), movidos = new Map(), fuera = [];
    if (view) {
      for (const e of view.querySelectorAll("*")) if ((e.scrollTop || e.scrollLeft) && marcaDe(e)) { movidos.set(marcaDe(e), [e.scrollTop, e.scrollLeft]); e.dataset.puesto = "1"; }
      for (let e = view.parentElement; e; e = e.parentElement) if (e.scrollTop) fuera.push([marcaDe(e), e.scrollTop]);
    }
    return { pantalla: pantalla(), abiertos: new Set([...desplegables()].filter(([, d]) => d.open).map(([k]) => k)),
      movidos, fuera, alto: view?.offsetHeight || 0 };
  }
  function reponer() {
    if (!foto) return;
    const view = document.getElementById("view");
    if (pantalla() !== foto.pantalla) {   // guardar ha llevado a OTRA pantalla: se empieza por arriba
      for (let e = view?.parentElement; e; e = e.parentElement) if (e.scrollTop) e.scrollTop = 0;
      return terminar();
    }
    for (const [k, d] of desplegables()) if (!d.open && foto.abiertos.has(k)) d.open = true;
    for (const [k, [y, x]] of foto.movidos) {
      const e = [...(view?.querySelectorAll(k[0] === "#" ? "#" + CSS.escape(k.slice(1)) : k.split(".")[0]) || [])].find((n) => marcaDe(n) === k);
      if (e && !e.dataset.puesto) { e.scrollTop = y; e.scrollLeft = x; e.dataset.puesto = "1"; }
    }
  }

  // ── Volver a poner lo que había donde iba el «Cargando…» ─────────────────────────────────
  const esAviso = (e) => !e.closest("button,select") && e.children.length <= 2 && !e.querySelector("input,select,textarea,button") && e.textContent.length < 90 && (AVISO.test(e.textContent.trim()) || /(…|\.\.\.)$/.test(e.textContent.trim()));
  const esHueco = (e) => e.id === "view" && !!e.querySelector(":scope > .grid .sk") && !e.textContent.trim();
  const buscar = (nodos, id) => { for (const n of nodos) if (n.nodeType === 1) { const e = n.id === id ? n : n.querySelector("#" + CSS.escape(id)); if (e) return e; } return null; };
  function rellenar(destino, nodos) {
    destino.replaceChildren(...nodos);
    destino.classList.remove("enter");
    // Al sacarlas y volverlas a poner, las listas con desplazamiento propio vuelven a su sitio.
    for (const e of destino.querySelectorAll("[data-puesto]")) { const p = foto?.movidos.get(marcaDe(e)); if (p) { e.scrollTop = p[0]; e.scrollLeft = p[1]; } }
    hasta = Date.now() + ESPERA_LECTURA;
    // Lo que se ve es lo de antes: el botón pulsado (y los de al lado) no se pueden volver a pulsar.
    if (pulsado?.isConnected && destino.contains(pulsado)) {
      const grupo = pulsado.parentElement && pulsado.parentElement !== destino && pulsado.parentElement.querySelectorAll("button").length < 5 ? pulsado.parentElement : pulsado;
      grupo.inert = true; setTimeout(() => { grupo.inert = false; }, 8000);
    }
  }
  const obs = new MutationObserver((cambios) => {
    if (Date.now() > fin) return terminar();
    let pintado = false;
    const callar = Date.now() < hasta;
    // Algunas pantallas se rehacen dos veces seguidas: lo de antes puede haberlo sacado la primera.
    const sacados = cambios.flatMap((c) => [...c.removedNodes]).filter((n) => !n.isConnected);
    for (const c of cambios) {
      const t = c.target; if (t.nodeType !== 1 || !t.isConnected) continue;
      const quitados = [...c.removedNodes].filter((n) => !n.isConnected);
      if (quitados.some((n) => n.nodeType === 1)) {
        if (callar && (esHueco(t) || esAviso(t))) {
          if (!quitados.some((n) => n.nodeType === 1 && (n.matches(".sk") || n.querySelector?.(".sk")))) rellenar(t, quitados);
          continue;
        }
        if (callar) for (const n of c.addedNodes) {
          if (n.nodeType !== 1 || !n.isConnected) continue;
          for (const h of [n, ...n.querySelectorAll("[id]")]) {
            if (!h.id || !(esHueco(h) || esAviso(h))) continue;
            const viejo = buscar(sacados, h.id);
            if (viejo?.textContent.trim() && !esAviso(viejo) && (h.id !== "view" || location.hash === foto?.pantalla.split("|")[0])) { rellenar(h, [...viejo.childNodes]); if (h.id === "view") subir(h); }
          }
        }
      }
      if (c.addedNodes.length && t.closest("#view, .modal")) pintado = true;
    }
    if (!pintado) return;
    if (hasta > Date.now()) hasta = Math.min(hasta, Date.now() + ESPERA_RESTO);
    // Que la página no encoja un instante y pierda el sitio mientras acaba de pintarse.
    const view = document.getElementById("view");
    if (view && foto && pantalla() === foto.pantalla) { view.style.minHeight = foto.alto + "px"; clearTimeout(alto); alto = setTimeout(() => { view.style.minHeight = ""; }, 1200); }
    reponer();
  });
  // Cuando se rehace también el marco, el desplazamiento vive en un elemento nuevo.
  function subir(view) { for (let e = view.parentElement; e; e = e.parentElement) { const f = foto?.fuera.find(([k]) => k && k === marcaDe(e)); if (f && !e.scrollTop) e.scrollTop = f[1]; } }
  function terminar() { obs.disconnect(); foto = null; hasta = 0; }

  function guardado() {
    escrituras++;
    for (const e of document.querySelectorAll("[data-puesto]")) delete e.dataset.puesto;
    foto = fotografiar(); hasta = Date.now() + ESPERA_INICIO; fin = Date.now() + ESPERA_LECTURA + ESPERA_RESTO;
    obs.observe(document.body, { childList: true, subtree: true });
  }

  // Una pulsación nueva ya no es «lo que pasa después de guardar»: vuelve lo normal.
  document.addEventListener("pointerdown", (e) => { hasta = 0; pulsado = e.target.closest?.("button,[data-act],a") || null; }, true);
  document.addEventListener("keydown", (e) => { if (e.key === "Enter" || e.key === " ") { hasta = 0; pulsado = document.activeElement; } }, true);
  // Lo que se abre o se cierra a mano mientras tanto también cuenta.
  document.addEventListener("toggle", (e) => {
    if (!foto || e.target.tagName !== "DETAILS" || !e.target.isConnected) return;
    const k = claveDe(e.target); if (k) foto.abiertos[e.target.open ? "add" : "delete"](k);
  }, true);

  document.addEventListener("scroll", (e) => {
    const t = e.target; if (foto && t.dataset?.puesto && t.isConnected && foto.movidos.has(marcaDe(t))) foto.movidos.set(marcaDe(t), [t.scrollTop, t.scrollLeft]);
  }, true);

  const pedir = window.fetch.bind(window);
  window.fetch = async (url, opt) => {
    const ruta = typeof url === "string" ? url : "", metodo = String(opt?.method || "GET").toUpperCase();
    if (!ruta.startsWith("/api/")) return pedir(url, opt);
    if (metodo !== "GET") { const r = await pedir(url, opt); if (r.ok) guardado(); return r; }
    for (let i = 0; ; i++) {
      const antes = escrituras, r = await pedir(url, opt);
      // Se ha guardado algo mientras venía: lo que trae puede ser de antes de guardarlo.
      if (antes === escrituras || i >= 2 || !r.ok || !(r.headers.get("content-type") || "").includes("json")) return r;
    }
  };
})();
