/* Fichajes → Tablets → «Música»: con qué Spotify suena cada tablet y qué se puede poner (solo Dirección). */
const MUS_NOMBRES = ["Desayunos", "Vermut", "Mediodía", "Tarde", "Noche"];
const MUS_VUELTA = "musicaTablet";

/** ¿Se vuelve de dar permiso en Spotify? Devuelve la tablet, una sola vez si `gastar`. */
function musVuelta(gastar) {
  try { const id = sessionStorage.getItem(MUS_VUELTA); if (gastar) sessionStorage.removeItem(MUS_VUELTA); return id; } catch { return null; }
}

async function ficTabletMusica(d) {
  const ruta = `/api/fichajes/dispositivos/${d.id}/musica`;
  const ov = modal("Música en " + d.nombre, `<div class="mus"><p class="mut">Cargando…</p></div>`);
  const cuerpo = ov.querySelector(".mus");
  let j;
  try { j = await apiRaw(ruta); } catch (e) { cuerpo.innerHTML = `<p>${esc(e.message || "No se ha podido cargar")}</p>`; return; }

  if (!j.configurado || !j.puedeGuardar) {
    cuerpo.innerHTML = `<p>Falta un paso en Replit, en Secrets:</p>
      <ul class="db-lista">${j.configurado ? "" : "<li>SPOTIFY_CLIENT_ID</li><li>SPOTIFY_CLIENT_SECRET</li>"}${j.puedeGuardar ? "" : "<li>DATA_ENC_KEY</li>"}</ul>
      <p>Y en la app de Spotify, esta dirección en «Redirect URIs»:</p><p class="fic-nota mus-dir">${esc(j.redirect)}</p>`;
    return;
  }
  const conectar = async (e) => {
    e.target.disabled = true;
    try {
      const r = await apiSend("POST", ruta + "/conectar", {});
      try { sessionStorage.setItem(MUS_VUELTA, String(d.id)); } catch { /* sin memoria: se abre a mano al volver */ }
      location.href = r.url;
    } catch (err) { e.target.disabled = false; toast(err.message); }
  };
  if (!j.conectada) {
    cuerpo.innerHTML = `<p>${j.cuenta ? `El permiso de <b>${esc(j.cuenta)}</b> ha caducado. Tus listas siguen guardadas.` : "Entra con la cuenta de Spotify de esta tablet, no con la tuya personal."}</p>
      <button class="btn primary" data-con>Conectar Spotify</button>`;
    cuerpo.querySelector("[data-con]").onclick = conectar;
    return;
  }

  const disp = j.disponibles || [];
  const opciones = (elegida, soloPropias) => {
    const l = disp.filter((p) => !soloPropias || p.propia);
    // Lo guardado no se pierde por no salir hoy en la lista (Spotify sin responder, lista quitada).
    const falta = elegida && !l.some((p) => p.id === elegida) ? `<option value="${esc(elegida)}" selected>La que había</option>` : "";
    return `<option value="">Ninguna</option>${falta}${l.map((p) => `<option value="${esc(p.id)}" ${p.id === elegida ? "selected" : ""}>${esc(p.nombre)}</option>`).join("")}`;
  };
  const aparatos = [...new Set([...(j.aparatos || []), ...(j.aparato ? [j.aparato] : [])])];
  // Las guardadas conservan su nombre; los huecos se rellenan con los nombres que falten.
  const libres = MUS_NOMBRES.filter((n) => !j.listas.some((l) => l.nombre === n));
  const filas = [...j.listas];
  while (filas.length < 5) filas.push({ nombre: libres.shift() || "", id: "" });
  const orden = (n) => { const i = MUS_NOMBRES.indexOf(n); return i < 0 ? 9 : i; };
  filas.sort((a, b) => orden(a.nombre) - orden(b.nombre));

  cuerpo.innerHTML = `
    <div class="mus-cuenta"><span>Conectada: <b>${esc(j.cuenta)}</b></span><button class="btn sm danger" data-des>Desconectar</button></div>
    ${j.aviso ? `<p class="fic-nota">${esc(j.aviso)}</p>` : ""}
    ${j.dias <= 30 ? `<p class="fic-nota">El permiso de Spotify caduca ${j.dias > 0 ? `en ${j.dias} día${j.dias === 1 ? "" : "s"}` : "ya"}. <button class="btn sm" data-con>Renovar</button></p>` : ""}
    <h4>Botones de la tablet</h4>
    <div class="mus-filas">${filas.map((l, i) => `<div class="mus-fila">
      <input class="inp" data-nom maxlength="16" value="${esc(l.nombre)}" aria-label="Nombre del botón ${i + 1}">
      <select class="inp" data-lis aria-label="Lista del botón ${i + 1}">${opciones(l.id)}</select></div>`).join("")}</div>
    <label>Buscador: lista con las peticiones<select class="inp" data-pet>${opciones(j.peticiones, true)}</select></label>
    <label>Dónde suena<select class="inp" data-apa><option value="">Donde esté abierto Spotify</option>${aparatos.map((a) => `<option ${a === j.aparato ? "selected" : ""}>${esc(a)}</option>`).join("")}</select></label>
    <div class="mus-pie"><button class="btn" data-close>Cancelar</button><button class="btn primary" data-ok>Guardar</button></div>`;
  const con = cuerpo.querySelector("[data-con]"); if (con) con.onclick = conectar;
  cuerpo.querySelector("[data-des]").onclick = async () => {
    if (!await confirmModal("La música dejará de salir en esta tablet. Fichar sigue igual.", { ok: "Desconectar", danger: true })) return;
    try { await apiSend("DELETE", ruta); ov.remove(); toast("Spotify desconectado"); } catch (e) { toast(e.message); }
  };
  cuerpo.querySelector("[data-ok]").onclick = async (e) => {
    const listas = [...cuerpo.querySelectorAll(".mus-fila")].map((f) => ({ nombre: f.querySelector("[data-nom]").value.trim(), id: f.querySelector("[data-lis]").value })).filter((l) => l.id);
    if (listas.some((l) => !l.nombre)) return toast("Ponle nombre a cada botón");
    e.target.disabled = true;
    try {
      await apiSend("PUT", ruta, { listas, peticiones: cuerpo.querySelector("[data-pet]").value, aparato: cuerpo.querySelector("[data-apa]").value });
      ov.remove(); toast("Guardado");
    } catch (err) { e.target.disabled = false; toast(err.message); }
  };
}

/* Inicio → «Música»: qué suena en cada local (solo Dirección, solo mirar). Sigue el filtro de
   establecimientos de la barra. Se pide cada 15 s y solo con la pantalla a la vista. */
const MUS_ESTADOS = { pausa: "En pausa", nada: "Sin música", sin_datos: "Sonando", caducada: "Hay que volver a conectar", sin_respuesta: "Spotify no responde" };
function musInicioHtml(filas) {
  const cuantas = {};
  for (const f of filas) cuantas[f.local] = (cuantas[f.local] || 0) + 1;
  return `<div class="ch"><h3 id="dash-musica-t">Música</h3></div><ul class="dm-filas">${filas.map((f) => {
    const suena = f.estado === "sonando" || f.estado === "sin_datos";
    const nota = f.estado === "sin_datos" ? "Sin datos: cierra y abre Spotify en el iPad"
      : f.estado === "caducada" ? "En Fichajes, Tablets, Música"
      : [f.estado === "pausa" ? "En pausa" : "", f.artista].filter(Boolean).join(" · ");
    return `<li class="dm-fila${suena ? " suena" : ""}">
      <span class="dm-ondas" aria-hidden="true"><i></i><i></i><i></i></span>
      <span class="dm-local"><b>${esc(nombreCortoLocal(f.local))}</b>${cuantas[f.local] > 1 ? `<small>${esc(f.tablet)}</small>` : ""}</span>
      <span class="dm-que"><b>${esc(f.titulo || MUS_ESTADOS[f.estado] || "Sin música")}</b>${nota ? `<small>${esc(nota)}</small>` : ""}</span>
      ${f.lista ? `<span class="dm-lista">${esc(f.lista)}</span>` : ""}</li>`;
  }).join("")}</ul>`;
}
function musInicio(view, q, vigente) {
  let filas = null, html = "";
  const pintar = () => {
    const caja = view.querySelector("#dash-musica");
    if (!caja) return;
    caja.hidden = !filas?.length;
    const nuevo = filas?.length ? musInicioHtml(filas) : "";
    if (nuevo !== html || !caja.firstChild) caja.innerHTML = html = nuevo;   // igual que antes: no se toca
  };
  const mirar = async () => {
    if (!vigente()) return;
    if (document.visibilityState !== "hidden") {
      const datos = await apiDashboard("/api/dashboard/musica" + (q ? "?" + q : ""));
      if (!vigente()) return;
      if (Array.isArray(datos)) { filas = datos; pintar(); }   // un fallo suelto deja lo que había
    }
    setTimeout(mirar, 15000);
  };
  return { pintar, empezar: mirar };
}
