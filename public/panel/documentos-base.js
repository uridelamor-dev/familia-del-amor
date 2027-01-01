/* Documentos base (Equipo) y reparto de nóminas a Mi app (Nóminas). Usa las ayudas de app.js. */
async function rrDocsBase(aviso = "") {
  let j; try { j = await apiRaw("/api/rrhh/documentos-base"); } catch (e) { return toast(e.message); }
  document.getElementById("docsBase")?.closest(".modal-ov")?.remove();
  const n = (x, uno, varios) => `${num(x)} ${x === 1 ? uno : varios}`;
  const alDia = j.estado.filter((p) => !p.faltan).length;
  const ov = modal("Documentos base", `<div id="docsBase" class="db">
    <p class="mut">Lo que tiene que tener todo el equipo. Cada uno lo recibe con su nombre y su empresa, y lo firma en Mi app.</p>
    ${!j.porFirmar ? "" : `<div class="db-res"><div><strong>${num(alDia)} de ${num(j.estado.length)}</strong><span>lo tienen todo firmado</span></div>${alDia < j.estado.length ? `<button class="btn" data-db-todos>Ver quién falta</button>` : ""}</div>`}
    ${j.data.map((d) => `<article class="db-doc"><div class="db-txt"><b>${esc(d.nombre)}</b><span class="mut">${!d.repartidos ? "Sin repartir" : d.firma ? `${num(d.firmados)} de ${num(d.repartidos)} firmados` : `Lo tienen ${n(d.repartidos, "persona", "personas")}`}${d.repartidos && d.faltan ? ` · le falta a ${num(d.faltan)}` : ""}</span></div>
      <div class="db-acc"><button class="btn sm" data-db-ver="${d.id}">Ver</button><button class="btn sm" data-db-editar="${d.id}">Editar</button>${d.pendientes.length ? `<button class="btn sm" data-db-quien="${d.id}">Quién falta</button>` : ""}${d.faltan ? `<button class="btn sm primary" data-db-repartir="${d.id}">Repartir a ${num(d.faltan)}</button>` : ""}</div></article>`).join("")}
    <button class="btn" data-db-nuevo>+ Añadir documento</button>
    ${j.sinEmpresa.length ? `<p class="fic-nota">${n(j.sinEmpresa.length, "persona no lo recibe", "personas no lo reciben")} porque no tienen local en su ficha: ${esc(j.sinEmpresa.join(", "))}.</p>` : ""}
  </div>`);
  if (aviso) toast(aviso);
  const doc = (id) => j.data.find((d) => String(d.id) === String(id));
  ov.addEventListener("click", async (e) => {
    const b = e.target.closest("button"); if (!b) return;
    const k = b.dataset;
    if (k.dbVer) return dbVer(doc(k.dbVer), j.locales);
    if (k.dbEditar) return dbEditar(doc(k.dbEditar));
    if ("dbNuevo" in k) return dbEditar(null);
    if ("dbTodos" in k) {
      const pend = j.estado.filter((p) => p.faltan), locales = [...new Set(pend.map((p) => p.local))].sort();
      return void modal("Les falta firmar", `<p class="mut">Solo quien trabaja ahora. Las bajas no salen.</p>${locales.map((l) => { const g = pend.filter((p) => p.local === l);
        return `<details class="otra-p" ${locales.length < 3 ? "open" : ""}><summary><b>${esc(l)}</b><span>${num(g.length)}</span></summary>${g.map((p) => `<p>${esc(p.nombre)} <span class="mut">· ${p.faltan === j.porFirmar ? "ninguno firmado" : `le ${p.faltan === 1 ? "falta 1" : "faltan " + p.faltan} de ${j.porFirmar}`}</span></p>`).join("")}</details>`; }).join("")}`);
    }
    if (k.dbQuien) return void modal("Sin firmar · " + doc(k.dbQuien).nombre, `<ul class="db-lista">${doc(k.dbQuien).pendientes.map((x) => `<li>${esc(x)}</li>`).join("")}</ul>`);
    if (!k.dbRepartir) return;
    const d = doc(k.dbRepartir);
    if (!await confirmModal(`«${d.nombre}» les saldrá en Mi app a ${n(d.faltan, "persona", "personas")}${d.firma ? ", pendiente de firmar" : ""}. No se manda ningún WhatsApp. ¿Está revisado el texto?`, { ok: "Sí, repartir" })) return;
    b.disabled = true; b.textContent = "Repartiendo…";
    try {
      let r, total = 0;
      do { r = await apiSend("POST", `/api/rrhh/documentos-base/${d.id}/repartir`, { version: d.version }); total += r.repartidos; b.textContent = `${num(total)} de ${num(d.faltan)}…`; } while (r.quedan);
      r.repartidos = total;
      rrDocsBase(`Repartido a ${n(r.repartidos, "persona", "personas")}${r.fallos.length ? `. Han fallado ${r.fallos.length}: vuelve a pulsar` : ""}`); }
    catch (err) { toast(err.message); rrDocsBase(); }
  });
}
async function dbVer(d, locales) {
  const ov = modal(d.nombre, `<label class="db-local">Cómo sale en <select class="inp">${locales.map((l) => `<option>${esc(l)}</option>`).join("")}</select></label><div class="db-pdf">Cargando…</div>`);
  ov.querySelector(".modal").classList.add("db-ancho");
  const sel = ov.querySelector("select"), caja = ov.querySelector(".db-pdf"); let visor = null;
  const pinta = async () => { try { const m = await import("/panel/pdf-firma.js"); visor?.destroy?.(); caja.textContent = "Cargando…";
    visor = await m.visorPdf(caja, await rrPdfBytes(`/api/rrhh/documentos-base/${d.id}/ver?local=${encodeURIComponent(sel.value)}`), {}); } catch (e) { caja.textContent = e.message; } };
  sel.onchange = pinta; pinta();
}
function dbEditar(d) {
  const subido = d?.subido;
  const ov = modal(d ? "Editar documento" : "Añadir documento", `<form class="db-form">
    <label>Nombre<input class="inp" name="nombre" maxlength="120" required value="${esc(d?.nombre || "")}"></label>
    ${d ? "" : `<label>PDF (si ya lo tienes hecho)<input class="inp" type="file" name="archivo" accept="application/pdf"></label>`}
    ${subido ? `<p class="mut">Es un PDF subido. Para cambiar el contenido, quítalo y añade el nuevo.</p>` : `<label>${d ? "Texto" : "O escribe el texto"}<textarea class="inp" name="texto" rows="14">${esc(d?.texto || "")}</textarea></label>
    <p class="mut">«# » delante hace un título y «- » un punto. {empresa}, {nif}, {local} y {nombre} se rellenan solos.</p>`}
    <label class="db-check"><input type="checkbox" name="firma" ${!d || d.firma ? "checked" : ""}> Tienen que firmarlo</label>
    ${d?.repartidos ? `<p class="fic-nota">Ya lo tienen ${num(d.repartidos)}. Si lo cambias, habrá que repartirlo y firmarlo otra vez. Lo firmado se conserva.</p>` : ""}
    <div class="db-pie">${d ? `<button type="button" class="btn danger" data-quitar>Quitar</button>` : "<span></span>"}<button class="btn primary">Guardar</button></div></form>`);
  const f = ov.querySelector("form");
  f.onsubmit = async (e) => {
    e.preventDefault(); const b = f.querySelector(".primary"); b.disabled = true;
    try {
      const datos = { nombre: f.nombre.value, texto: f.texto?.value || "", firma: f.firma.checked };
      if (d) await apiSend("PUT", "/api/rrhh/documentos-base/" + d.id, datos);
      else { const fd = new FormData(); fd.append("nombre", datos.nombre); fd.append("texto", datos.texto); fd.append("firma", datos.firma ? "1" : "0"); if (f.archivo.files[0]) fd.append("archivo", f.archivo.files[0]);
        const r = await fetch("/api/rrhh/documentos-base", { method: "POST", headers: { Authorization: "Bearer " + token() }, body: fd }), x = await r.json(); if (!x.ok) throw Error(x.error); }
      ov.remove(); rrDocsBase("Guardado");
    } catch (err) { b.disabled = false; toast(err.message); }
  };
  f.querySelector("[data-quitar]")?.addEventListener("click", async () => {
    if (!await confirmModal(`¿Quitar «${d.nombre}» de la lista? Quien ya lo tiene lo conserva.`, { ok: "Quitar", danger: true })) return;
    try { await apiSend("POST", `/api/rrhh/documentos-base/${d.id}/archivar`, {}); ov.remove(); rrDocsBase("Quitado"); } catch (err) { toast(err.message); }
  });
}

/** Nóminas → cada trabajador, las suyas. Nada sale sin visto bueno (Dirección o Nerea): se miran, se marcan y se envían.
 *  Lo enviado por error se retira y deja de verse en el acto. */
const NOM_REP = { marcadas: new Set(), q: "", ver: 30 };
async function nominasRepartoPintar(datos) {
  const caja = document.getElementById("nominasReparto"); if (!caja) return;
  let d = datos;
  if (!d) { try { d = (await apiRaw("/api/rrhh/nominas/reparto")).data; } catch (e) { caja.innerHTML = errorCard(e.message); return; } }
  if (!caja.isConnected || !Array.isArray(d.nuevas)) return;
  const vivas = new Set(d.nuevas.map((x) => x.k)); for (const k of NOM_REP.marcadas) if (!vivas.has(k)) NOM_REP.marcadas.delete(k);
  const n = d.nuevas.length, m = NOM_REP.marcadas.size, plano = (t) => String(t || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
  const quien = (x) => `<b>${esc(x.persona)}</b><small>${esc(fechaMesLargo(x.periodo))}${x.empresa ? " · " + esc(x.empresa) : ""}</small>${x.otra ? '<span class="pill warn">Hay otra de este mes</span>' : ""}${x.retirada ? '<span class="pill">Retirada antes</span>' : ""}${{ sube: '<span class="pill warn">Cobra bastante más que otros meses</span>', baja: '<span class="pill warn">Cobra bastante menos que otros meses</span>', primera: '<span class="pill">Su primera nómina</span>', blanco: '<span class="pill warn">En blanco</span>' }[NOMC.d?.avisos?.[x.k]] || ""}`;
  const fila = (x) => `<div class="nomr"><label><input type="checkbox" value="${esc(x.k)}" ${NOM_REP.marcadas.has(x.k) ? "checked" : ""}><span>${quien(x)}</span></label><button class="btn sm" type="button" data-nomr-ver="${esc(x.k)}">Ver</button></div>`;
  const q = plano(NOM_REP.q), hay = d.enviadas.filter((x) => plano(`${x.persona} ${fechaMesLargo(x.periodo)}`).includes(q));
  const abierto = caja.querySelector(".nomr-env")?.open, sitio = caja.querySelector(".nomr-lista")?.scrollTop || 0;
  caja.innerHTML = `<section class="card nominas-bloque"><div class="ch"><h2>Visto bueno de las nóminas</h2></div>
    <p class="mut">${n ? `${num(n)} ${n === 1 ? "espera" : "esperan"} tu visto bueno. Nadie ve la suya hasta que la marques y la envíes.` : "No hay ninguna esperando."}</p>
    ${n ? `<div class="nomr-lista">${d.nuevas.slice().sort((a, b) => b.periodo.localeCompare(a.periodo) || a.persona.localeCompare(b.persona, "es")).map(fila).join("")}</div>
      <div class="toolbar nomr-pie"><button class="btn sm" type="button" data-nomr-todas>${m === n ? "Quitar todas" : "Marcar todas"}</button><button class="btn primary" type="button" data-nomr-enviar ${m ? "" : "disabled"}>Dar el visto bueno${m ? ` a ${num(m)}` : ""}</button></div>` : ""}
    <details class="nomr-env" ${abierto ? "open" : ""}><summary>Ya enviadas <span class="mut">${num(d.enviadas.length)}</span></summary>
      <input type="search" placeholder="Buscar nombre o mes…" aria-label="Buscar en las enviadas" value="${esc(NOM_REP.q)}">
      ${hay.slice(0, NOM_REP.ver).map((x) => `<div class="nomr"><span>${quien(x)}</span><button class="btn sm" type="button" data-nomr-ver="${esc(x.k)}">Ver</button><button class="btn sm" type="button" data-nomr-retirar="${esc(x.k)}">Retirar</button></div>`).join("") || '<p class="mut">Ninguna con esa búsqueda.</p>'}
      ${hay.length > NOM_REP.ver ? `<button class="btn sm" type="button" data-nomr-mas>Ver más (${num(hay.length - NOM_REP.ver)})</button>` : ""}</details>
    ${d.sinFicha.length ? `<details><summary>${num(d.sinFicha.length)} ${d.sinFicha.length === 1 ? "persona se queda" : "personas se quedan"} sin recibirlas</summary><ul>${d.sinFicha.map((x) => `<li>${esc(x.nombre)} · ${esc(x.motivo)}</li>`).join("")}</ul></details>` : ""}</section>`;
  if (sitio && caja.querySelector(".nomr-lista")) caja.querySelector(".nomr-lista").scrollTop = sitio; // marcar no mueve la lista
  const accion = async (b, url, recibos, dicho) => {
    b.disabled = true;
    try { const r = (await apiSend("POST", url, { recibos })).data; toast(dicho(r)); } catch (e) { toast(e.message); }
    nominasRepartoPintar();
  };
  caja.onchange = (e) => { if (e.target.type !== "checkbox") return; NOM_REP.marcadas[e.target.checked ? "add" : "delete"](e.target.value); nominasRepartoPintar(d); };
  caja.oninput = (e) => {
    if (e.target.type !== "search") return;
    NOM_REP.q = e.target.value; NOM_REP.ver = 30; nominasRepartoPintar(d);
    const i = caja.querySelector(".nomr-env input"); i.focus(); i.setSelectionRange(i.value.length, i.value.length);
  };
  caja.onclick = async (e) => {
    const b = e.target.closest("button"); if (!b) return;
    if (b.dataset.nomrVer) return nominasRepartoVer(b.dataset.nomrVer);
    if ("nomrMas" in b.dataset) { NOM_REP.ver += 60; return nominasRepartoPintar(d); }
    if ("nomrTodas" in b.dataset) { if (m === n) NOM_REP.marcadas.clear(); else d.nuevas.forEach((x) => NOM_REP.marcadas.add(x.k)); return nominasRepartoPintar(d); }
    if ("nomrEnviar" in b.dataset) {
      const van = d.nuevas.filter((x) => NOM_REP.marcadas.has(x.k)), dobles = van.filter((x) => x.otra).length;
      if (!await confirmModal(`${num(van.length)} ${van.length === 1 ? "nómina" : "nóminas"}. Cada persona verá la suya en Mi app en cuanto aceptes.${dobles ? ` Ojo: ${num(dobles)} ${dobles === 1 ? "tiene" : "tienen"} otra del mismo mes.` : ""} No se manda ningún aviso.`, { ok: "Dar el visto bueno" })) return;
      return accion(b, "/api/rrhh/nominas/reparto", van.map((x) => x.k), (r) => `${num(r.repartidas)} ${r.repartidas === 1 ? "enviada" : "enviadas"}`);
    }
    if (b.dataset.nomrRetirar) {
      const x = d.enviadas.find((y) => y.k === b.dataset.nomrRetirar);
      if (!await confirmModal(`${x.persona} dejará de ver su nómina de ${fechaMesLargo(x.periodo).toLowerCase()}. Si ya la había descargado, la seguirá teniendo.`, { ok: "Retirar", danger: true })) return;
      return accion(b, "/api/rrhh/nominas/reparto/retirar", [x.k], () => "Retirada: ya no la ve");
    }
  };
}
async function nominasRepartoVer(k) {
  const ov = modal("Nómina", '<div class="nominas-pdf" aria-live="polite">Cargando…</div>'), hueco = ov.querySelector(".nominas-pdf");
  try {
    const r = await fetch(`/api/rrhh/nominas/reparto/pdf/${k.split(":").map(Number).join("/")}`, { headers: { Authorization: "Bearer " + token() }, cache: "no-store" });
    if (!r.ok) throw Error("No se ha podido abrir la nómina.");
    const blob = await r.blob(); if (hueco.isConnected) facVistaDocumento(hueco, URL.createObjectURL(blob), "application/pdf");
  } catch (e) { if (hueco.isConnected) hueco.textContent = e.message; }
}
