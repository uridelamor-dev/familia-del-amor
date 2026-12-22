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

/** Nóminas → cada trabajador, las suyas. Solo Dirección. */
async function nominasRepartoPintar() {
  const caja = document.getElementById("nominasReparto"); if (!caja) return;
  let d; try { d = (await apiRaw("/api/rrhh/nominas/reparto")).data; } catch { return; }
  if (!caja.isConnected) return;
  const uno = d.nuevas === 1;
  caja.innerHTML = `<section class="card nominas-bloque"><div class="ch"><h2>Nóminas en Mi app</h2><div class="acts">${d.nuevas ? `<button class="btn sm primary" type="button" data-reparto>Repartir ${num(d.nuevas)}</button>` : ""}</div></div>
    <p class="mut">${d.nuevas ? `${num(d.nuevas)} ${uno ? "recibo" : "recibos"} de ${num(d.personas)} ${d.personas === 1 ? "persona" : "personas"} sin repartir. ` : "Todo repartido. "}${d.ya ? `Ya ven ${num(d.ya)}. ` : ""}Cada uno ve solo las suyas.</p>
    ${d.sinFicha.length ? `<details><summary>${num(d.sinFicha.length)} ${d.sinFicha.length === 1 ? "persona se queda" : "personas se quedan"} sin recibirlas</summary><ul>${d.sinFicha.map((x) => `<li>${esc(x.nombre)} · ${esc(x.motivo)}</li>`).join("")}</ul></details>` : ""}</section>`;
  caja.querySelector("[data-reparto]")?.addEventListener("click", async (e) => {
    const meses = Object.keys(d.meses).sort();
    if (!await confirmModal(`${num(d.nuevas)} ${uno ? "recibo" : "recibos"}, de ${fechaMesLargo(meses[0]).toLowerCase()} a ${fechaMesLargo(meses.at(-1)).toLowerCase()}. Cada persona verá los suyos en Mi app, por DNI exacto. No se manda ningún aviso.`, { ok: "Repartir" })) return;
    e.target.disabled = true;
    try { const r = (await apiSend("POST", "/api/rrhh/nominas/reparto", {})).data; toast(`${num(r.repartidas)} nóminas repartidas`); } catch (err) { toast(err.message); }
    nominasRepartoPintar();
  });
}
