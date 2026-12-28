/* Contabilidad → Productos → «Precios» (28 dic 2026). Qué proveedor ha subido, qué local paga más y dónde sale más barato.
   Una cifra arriba, una línea por proveedor y el detalle en una ventana. Las cuentas las hace el servidor. */
const PCO = { vista: "todo", d: null, duda: 0, turno: 0 };
const pcoNombre = (p) => String(p || "").replace(/,?\s*\b(S\.?\s?L\.?\s?U?\.?|S\.?\s?A\.?\s?U?\.?|S\.?\s?C\.?\s?P\.?)\s*$/i, "").trim() || String(p || "");
const pcoLocal = (l) => nombreCortoLocal(l).replace(/ - .*$/, "");
const pcoDia = (iso) => new Intl.DateTimeFormat("es-ES", { day: "numeric", month: "short" }).format(new Date(iso + "T12:00:00")).replace(".", "");
const pcoMes = (n) => (n >= 1 ? `+${eur(n)}/mes` : "menos de 1 €/mes");
const pcoY = (l) => l.length < 2 ? l.join("") : l.slice(0, -1).join(", ") + " y " + l.at(-1);

const pcoPestanas = () => mandaContaFE() ? `<div class="seg pco-seg" role="group" aria-label="Qué ver"><button type="button" class="${PCO.vista === "todo" ? "on" : ""}" data-pco="vista" data-v="todo">Todo lo comprado</button><button type="button" class="${PCO.vista === "precios" ? "on" : ""}" data-pco="vista" data-v="precios">Precios</button></div>` : "";
const pcoFila = (accion, i, titulo, sub, dcha, dsub) => `<button type="button" class="qsv-f" data-pco="${accion}" data-i="${i}"><span><strong>${titulo}</strong><small>${sub}</small></span><span class="qsv-d"><b>${dcha}</b><small>${dsub || ""}</small></span></button>`;

function pcoCuerpo(d) {
  const total = d.subidas.reduce((s, p) => s + p.alMes, 0), n = d.subidas.length;
  const suben = d.subidas.map((p, i) => pcoFila("prov", i, esc(pcoNombre(p.proveedor)), `${p.productos.length === 1 ? esc(p.productos[0].nombre) : `${num(p.productos.length)} productos`} · ${p.productos.length === 1 ? "desde el" : "la última, el"} ${pcoDia(p.desde)}`, pcoMes(p.alMes))).join("");
  const locales = d.locales.map((x, i) => pcoFila("local", i, `${esc(pcoY(x.caros.map((c) => pcoLocal(c.local))))} ${x.caros.length > 1 ? "pagan" : "paga"} más`, esc(x.nombre), `${eur2(Math.max(...x.caros.map((c) => c.precio)))}`, `${esc(pcoLocal(x.barato.local))}, ${eur2(x.barato.precio)}`)).join("");
  const otros = d.proveedores.map((x, i) => pcoFila("otro", i, esc(x.nombre), `Más barato en ${esc(pcoNombre(x.barato.proveedor))}${x.sinConfirmar ? " · por confirmar" : ""}`, eur2(x.barato.precio), `${esc(pcoNombre(x.caros[0].proveedor))}, ${eur2(x.caros[0].precio)}`)).join("");
  const q = d.dudas[PCO.duda], lado = (x) => `<div><strong>${esc(x.nombre)}</strong><small>${esc(pcoNombre(x.proveedor))}</small><b>${eur2(x.precio)}</b></div>`;
  return `<div class="card pco-res">${n ? `<small>Os han subido los precios</small><strong>Unos ${eur(total)} más al mes</strong><span>${n === 1 ? "Un proveedor" : `${num(n)} proveedores`}, en los últimos tres meses</span>` : `<strong>Ningún precio nuevo</strong><span>No hay subidas sin mirar en los últimos tres meses</span>`}</div>
    ${n ? `<h3 class="pco-h">Han subido</h3><div class="card p0">${suben}</div>` : ""}
    ${locales ? `<h3 class="pco-h">Un local paga más que otro</h3><div class="card p0">${locales}</div>` : ""}
    ${otros ? `<h3 class="pco-h">Más barato en otro proveedor</h3><div class="card p0">${otros}</div>` : ""}
    ${q ? `<h3 class="pco-h">¿Es lo mismo?</h3><div class="card pco-duda"><div class="pco-par">${lado(q.a)}${lado(q.b)}</div><div class="pco-b"><button type="button" class="btn primary" data-pco="igual" data-v="1">Sí</button><button type="button" class="btn" data-pco="igual" data-v="0">No</button><button type="button" class="linkbtn" data-pco="saltar">No lo sé</button></div></div>` : ""}
    ${d.raras.length || d.hablados.length ? `<details class="pco-mas"><summary>Lo que no se cuenta</summary>
      ${d.raras.map((x) => `<p>${esc(x.nombre)} (${esc(pcoNombre(x.proveedor))}): de ${eur2(x.antes)} a ${eur2(x.ahora)}. Es tanto que puede estar mal leído. <button type="button" class="linkbtn" data-pco="factura" data-v="${x.factura_id}">Ver la factura</button></p>`).join("")}
      ${d.hablados.map((x) => `<p>${esc(pcoNombre(x.proveedor))}: ${x.n === 1 ? "un precio ya visto" : `${num(x.n)} precios ya vistos`}. <button type="button" class="linkbtn" data-pco="deshacer" data-v="${esc(x.proveedor)}">Volver a enseñar</button></p>`).join("")}</details>` : ""}`;
}
const pcoTabla = (filas) => `<div class="pco-t">${filas.map((f) => `<button type="button" data-pco="producto" data-v="${esc(f.clave)}" data-n="${esc(f.nombre)}"><span><strong>${esc(f.nombre)}</strong><small>${f.sub}</small></span><span><b>${f.dcha}</b><small>${f.dsub}</small></span></button>`).join("")}</div>`;
function pcoProveedor(p) {
  const ov = modal(esc(pcoNombre(p.proveedor)), `<p class="pco-tot">Unos <b>${eur(p.alMes)}</b> más al mes, por lo que soléis comprar.</p>
    ${pcoTabla(p.productos.map((x) => ({ clave: x.clave, nombre: x.nombre, sub: `Desde el ${pcoDia(x.desde)} · ${esc(pcoY(x.locales.map(pcoLocal)))}`, dcha: `${eur2(x.antes)} → ${eur2(x.ahora)}`, dsub: `+${num(x.pct)} % · ${pcoMes(x.alMes)}` })))}
    <button type="button" class="btn primary pco-ok" data-pco="visto" data-v="${esc(p.proveedor)}">Ya lo he hablado</button><p class="mut">Deja de salir. Si vuelve a subir, te vuelvo a avisar.</p>`);
  ov.addEventListener("click", pcoClic); return ov;
}
function pcoLocales(x) {
  const ov = modal(esc(x.nombre), `<p class="pco-tot">${esc(pcoNombre(x.proveedor))} cobra distinto a cada local. ${x.alMes >= 1 ? `Son unos <b>${eur(x.alMes)}</b> al mes.` : ""}</p>
    ${pcoTabla([x.barato, ...x.caros].map((c) => ({ clave: x.clave, nombre: pcoLocal(c.local), sub: "", dcha: eur2(c.precio), dsub: c === x.barato ? "el más bajo" : `+${num(Math.round((c.precio / x.barato.precio - 1) * 1000) / 10)} %` })))}`);
  ov.querySelectorAll(".pco-t button").forEach((b) => { b.dataset.n = x.nombre; }); ov.addEventListener("click", pcoClic); return ov;
}
function pcoOtro(x) {
  const ov = modal(esc(x.nombre), `<p class="pco-tot">${x.sinConfirmar ? `El precio de ${esc(pcoNombre(x.barato.proveedor))} es del ${pcoDia(x.barato.ultima)}, de antes de la última subida. <b>Pregúntales si también han subido.</b>` : x.alMes >= 1 ? `Comprándolo todo al más barato, unos <b>${eur(x.alMes)}</b> menos al mes.` : "La diferencia es pequeña."}</p>
    <div class="pco-t">${[x.barato, ...x.caros].map((c) => `<div><span><strong>${esc(pcoNombre(c.proveedor))}</strong><small>Última compra, ${pcoDia(c.ultima)}</small></span><span><b>${eur2(c.precio)}</b><small>${x.unidad ? "por " + esc(x.unidad) : ""}</small></span></div>`).join("")}</div><p class="mut">Precios sin IVA, según las facturas. No cuentan regalos ni descuentos de final de año.</p>`);
  return ov;
}
async function pcoCargar({ callada = false } = {}) {
  const caja = document.getElementById("pcoRes"); if (!caja) return;
  const turno = ++PCO.turno; if (!callada) caja.innerHTML = '<p class="mut">Comparando precios…</p>';
  try { const d = await apiRaw("/api/facturas/precios"); if (turno !== PCO.turno) return; PCO.d = d; if (PCO.duda >= d.dudas.length) PCO.duda = 0; caja.innerHTML = pcoCuerpo(d); }
  catch (e) { if (turno === PCO.turno) caja.innerHTML = `<div class="card">${esc(e.message)} <button type="button" class="btn sm" data-pco="otra">Volver a intentar</button></div>`; }
}
/** Se pinta en lugar de la lista de productos: aquí se miran todos los locales a la vez, que es de lo que se trata. */
function pcoPintar() {
  document.getElementById("view").innerHTML = `<div class="pco"><div class="ph"><div class="eyebrow">Contabilidad</div>${contabilidadTitulo("Precios", "Productos")}<div class="sub">Todos los locales, según las facturas</div></div>${pcoPestanas()}<div id="pcoRes"></div></div>`;
  return pcoCargar();
}
async function pcoClic(e) {
  const b = e.target.closest?.("[data-pco]"); if (!b || b.disabled) return;
  e.stopPropagation();
  const a = b.dataset.pco, v = b.dataset.v, i = Number(b.dataset.i), d = PCO.d;
  if (a === "vista") { PCO.vista = v; return go("productos"); }
  if (a === "otra") return pcoCargar();
  if (a === "prov") return pcoProveedor(d.subidas[i]);
  if (a === "local") return pcoLocales(d.locales[i]);
  if (a === "otro") return pcoOtro(d.proveedores[i]);
  if (a === "producto") return comprasHistorial(v, b.dataset.n, false, true);
  if (a === "factura") return comprasVerFactura(Number(v));
  if (a === "saltar") { PCO.duda = (PCO.duda + 1) % Math.max(1, d.dudas.length); if (d.dudas.length < 2) return toast("No hay más por ahora"); document.getElementById("pcoRes").innerHTML = pcoCuerpo(d); return; }
  b.disabled = true;
  try {
    if (a === "visto") { await apiSend("POST", "/api/facturas/precios/visto", { proveedor: v }); b.closest(".modal-ov")?.remove(); toast("Hecho. Si vuelve a subir, te aviso."); }
    if (a === "deshacer") await apiSend("POST", "/api/facturas/precios/visto", { proveedor: v, deshacer: true });
    if (a === "igual") { const q = d.dudas[PCO.duda]; await apiSend("POST", "/api/facturas/precios/igual", { a: q.a.clave, b: q.b.clave, igual: v === "1" }); }
    await pcoCargar({ callada: true });
  } catch (err) { toast(err.message); } finally { b.disabled = false; }
}
document.addEventListener("click", pcoClic);
