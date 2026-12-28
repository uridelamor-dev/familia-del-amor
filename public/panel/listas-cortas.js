/* Móvil: pantallas cortas (auditoría, trabajo 14; 28 dic 2026). Clientes ocupaba 76 pantallas de teléfono. En el móvil, Clientes,
   Reseñas, Informes de Analítica y Proveedores salen en filas de 20 en 20 (reseñas, de 10 en 10) con «Ver más»; en el ordenador
   siguen las tablas enteras. Aquí solo se corta lo que se PINTA: buscador, filtros, totales y envíos cuentan todo. */
const LC_MOVIL = matchMedia("(max-width:760px)");
const LC = { ver: {}, firma: {}, pintar: {} };
/** Las que tocan ahora. Si cambian los filtros (`firma`), se vuelve a empezar por arriba. */
function lcTrozo(clave, filas, firma, pintar, paso = 20) {
  if (LC.firma[clave] !== firma) { LC.firma[clave] = firma; LC.ver[clave] = paso; }
  LC.pintar[clave] = pintar;
  return filas.slice(0, LC.ver[clave]);
}
const lcSumar = (clave, paso = 20) => { LC.ver[clave] = (LC.ver[clave] || 0) + paso; };
const lcMas = (clave, total, paso = 20, contar = true) => total > LC.ver[clave] ? `<button class="btn lc-mas" type="button" data-lc-mas="${clave}" data-paso="${paso}">Ver más${contar ? ` (${num(total - LC.ver[clave])})` : ""}</button>` : "";
document.addEventListener("click", (e) => {
  const b = e.target.closest?.("[data-lc-mas]"); if (!b) return;
  lcSumar(b.dataset.lcMas, Number(b.dataset.paso)); LC.pintar[b.dataset.lcMas]?.();
});
/** Girar el teléfono o cambiar el ancho: la misma pantalla, en su otra forma. */
LC_MOVIL.addEventListener?.("change", () => { const c = { clientes: "clientes", reviews: "reviews", analitica: "analitica", proveedores: "proveedores" }[CURRENT]; if (c) go(c); });

function lcClientes(rows) {
  const trozo = lcTrozo("clientes", rows, cliQS(), () => { const b = document.getElementById("cliBody"); if (b) { b.innerHTML = cliActionsBar(CLI_TOTAL) + cliTable(rows); cliPintarGasto(); } });
  return `<div class="card p0">${trozo.map((c) => {
    const tel = c.telefono || "", nom = ((c.nombre || "") + " " + (c.apellidos || "")).trim() || "Sin nombre", baja = c.baja === 1 || c.baja === true;
    const texto = `<strong>${esc(nom)}${baja ? ' <span class="pill bad">Baja</span>' : ""}</strong><small>${esc([tel, c.poblacion].filter(Boolean).join(" · ") || c.correo || "")}</small><small data-gasto="${esc(String(tel).replace(/\D/g, "").slice(-9))}"></small>`;
    return `<div class="lc-f">${tel ? `<button class="lc-t" type="button" data-act="cli-ficha" data-tel="${esc(tel)}">${texto}</button><button class="btn lc-ic" type="button" data-act="cli-wa" data-tel="${esc(tel)}" data-nombre="${esc(nom)}" aria-label="Escribir a ${esc(nom)}">${ic("chat", 18)}</button>`
      : `<span class="lc-t">${texto}</span>${c.correo ? `<a class="btn lc-ic" href="mailto:${esc(c.correo)}" aria-label="Escribir un email a ${esc(nom)}">@</a>` : ""}`}</div>`;
  }).join("")}</div>${lcMas("clientes", rows.length)}`;
}
/** Escribir a todos los filtrados no es lo primero que se busca en el móvil: plegado, con el recuento a la vista. */
const lcClientesAcciones = (total, botones) => `<details class="lc-pl"><summary><b>${num(total)} ${total === 1 ? "cliente" : "clientes"}</b><span>Escribirles</span></summary>${botones}</details>`;

/** Informe del TPV en filas: el nombre, el importe a la derecha y lo demás debajo. */
function lcInforme(data, cols, rows, sort, totales) {
  const numerica = (c) => ["eur", "num", "pct"].includes(c.tipo), nombre = cols.find((c) => c.tipo === "texto") || cols[0];
  const fuerte = cols.find((c) => c.key === sort?.key && numerica(c)) || cols.find((c) => c.tipo === "eur") || cols.find(numerica);
  const resto = cols.filter((c) => c !== nombre && c !== fuerte);
  const trozo = lcTrozo("analitica", rows, JSON.stringify([ANAL.tipo, ANAL.range, ANAL.q, ANAL.sort, ANAL.local, data.generado]), () => { const b = document.getElementById("analBody"); if (b) b.innerHTML = renderAnaliticaTabla(ANAL.data); });
  const valor = (c, f) => c.tipo === "texto" || !numerica(c) ? esc(f[c.key] == null ? "" : String(f[c.key])) : `${esc(c.label)} ${fmtCelda(f[c.key], c.tipo)}`;
  const orden = cols.map((c) => `<option value="${esc(c.key)}" ${sort?.key === c.key ? "selected" : ""}>${esc(c.label)}</option>`).join("");
  return `<div class="lc-cab"><span>${num(rows.length)} ${rows.length === 1 ? "fila" : "filas"}${fuerte && totales(fuerte) != null ? ` · <b>${fmtCelda(totales(fuerte), fuerte.tipo)}</b>` : ""}</span><label>Ordenar<select data-lc-orden>${orden}</select></label></div>
    <div class="card p0">${trozo.map((f) => `<div class="lc-f"><span class="lc-t"><strong>${esc(f[nombre.key] == null || f[nombre.key] === "" ? "—" : String(f[nombre.key]))}</strong><small>${resto.map((c) => valor(c, f)).filter(Boolean).join(" · ")}</small></span>${fuerte ? `<b class="lc-n">${fmtCelda(f[fuerte.key], fuerte.tipo)}</b>` : ""}</div>`).join("")}</div>${lcMas("analitica", rows.length)}`;
}
document.addEventListener("change", (e) => {
  if (!e.target.matches?.("[data-lc-orden]")) return;
  const c = (ANAL.data?.columnas || []).find((x) => x.key === e.target.value);
  ANAL.sort = { key: e.target.value, dir: c?.tipo === "texto" ? "asc" : "desc" };
  const b = document.getElementById("analBody"); if (b) b.innerHTML = renderAnaliticaTabla(ANAL.data);
});

function lcProveedores(provs) {
  const trozo = lcTrozo("proveedores", provs, JSON.stringify([PROVF, PROV_RANGE, localActualFE()]), () => pintarProveedores());
  return `<div class="lc-lista">${trozo.map((p) => {
    const cats = p.categorias.length ? p.categorias.map((c) => parTxt(c)).join(" · ") : "";
    const falta = cats ? "" : p.sugerencia ? `<div class="lc-ac"><span>¿${p.sugerencia.categorias.map((c) => esc(parTxt(c))).join(" · ")}?</span><button type="button" class="btn sm" data-act="fac-cat-confirmar" data-prov="${esc(p.proveedor)}">Confirmar</button><button type="button" class="btn sm" data-act="fac-cat-editar" data-prov="${esc(p.proveedor)}">Cambiar</button></div>`
      : `<div class="lc-ac"><button type="button" class="btn sm" data-act="fac-cat-editar" data-prov="${esc(p.proveedor)}">Asignar categoría</button></div>`;
    return `<div class="lc-f"><button class="lc-t" type="button" data-act="fac-prov-ficha" data-prov="${esc(p.proveedor)}"><strong>${esc(p.proveedor)}</strong><small>${num(p.facturas)} ${p.facturas === 1 ? "factura" : "facturas"}${cats ? " · " + esc(cats) : ""}</small></button><b class="lc-n">${eur(p.gasto)}</b>${falta}</div>`;
  }).join("") || '<p class="mut">No hay proveedores con estos filtros.</p>'}</div>${lcMas("proveedores", provs.length)}`;
}

/** Reseñas: primero cuántas piden respuesta; lo de la sincronización, plegado salvo que falle. */
function lcResenasCabecera(st, banner, notas) {
  const mal = st && (!st.connected || st.last_error);
  const seg = [["", "Todas", REV_CONT.total], ["pendientes", "Por responder", REV_CONT.pendientes]].map(([v, t, n]) => `<button type="button" class="${REVF.estado === v ? "on" : ""}" data-lc-estado="${v}">${t} · ${num(n)}</button>`).join("");
  return `${mal ? banner : ""}<div class="seg lc-seg">${seg}</div>${!mal || notas ? `<details class="lc-pl"><summary><span>Cómo funciona</span></summary>${mal ? "" : banner}${notas}</details>` : ""}`;
}
document.addEventListener("click", (e) => {
  const b = e.target.closest?.("[data-lc-estado]"); if (!b || REVF.estado === b.dataset.lcEstado) return;
  REVF.estado = b.dataset.lcEstado; loadReviews(false);
});
const lcResenas = (rows) => lcTrozo("reviews", rows, JSON.stringify([REVF, localActualFE()]), () => { const v = document.getElementById("view"); if (v && CURRENT === "reviews") v.innerHTML = renderReviews(); }, 10);
function lcResena(r) {
  const estado = r.publicada ? "" : r.reply ? '<span class="badge">Borrador</span>' : r.historica ? "" : '<span class="badge warn">Por responder</span>';
  const contestada = r.google_reply || r.reply;
  return `<div class="card revcard lc-rev ${r.negativa ? "neg" : ""}"><div class="lc-rev-c"><span class="stars">${"★".repeat(r.rating)}<span class="mut">${"★".repeat(5 - r.rating)}</span></span><b>${esc(r.author)}</b>${estado}</div>
    <small>${esc(r.fecha)}${viendoVarios() ? " · " + esc(nombreCortoLocal(r.local)) : ""}${r.text ? "" : " · solo estrellas"}</small>
    ${r.text ? (r.text.length > 170 ? `<details class="lc-txt"><summary>${esc(r.text)}</summary></details>` : `<p>${esc(r.text)}</p>`) : ""}${reviewTranslation(r)}
    ${contestada ? `<details class="lc-pl"><summary><span>${r.google_reply ? "Contestada en Google" : "Borrador sin publicar"}</span></summary><p>${esc(contestada)}</p>${r.google_reply && r.reply && r.reply !== r.google_reply ? `<p><b>Borrador sin publicar:</b> ${esc(r.reply)}</p>` : ""}${revPuedeResponder() ? `<button class="btn sm" data-act="rev-responder" data-id="${esc(r.id)}">Editar respuesta</button>` : ""}</details>`
      : revPuedeResponder() ? `<div class="lc-ac"><button class="btn sm" data-act="rev-responder" data-id="${esc(r.id)}">Responder</button></div>` : ""}</div>`;
}
