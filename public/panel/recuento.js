/* Inventarios → «Contar» (28 dic 2026, pedido de Uriel). Un solo recuento por local, en el móvil y andando.
   Un producto en cada pantalla, teclado grande y «Siguiente». Cada número se guarda en el teléfono y se manda solo:
   en la cámara no hay cobertura. Las cuentas las hace el servidor (src/modules/inventario/recuento.js). */
const REC = { d: null, i: 0, orden: [], val: {}, campo: "g", txt: { g: "", p: "" }, avisado: null, turno: 0, r: null };
const REC_SITIOS = ["Barra", "Cámara", "Congelador", "Almacén", "Cocina"]; // solo sugerencias: cada local pone los suyos
const recDia = (iso) => new Intl.DateTimeFormat("es-ES", { weekday: "long", day: "numeric", month: "long" }).format(new Date(String(iso).slice(0, 10) + "T12:00:00"));
const recN = (x) => String(Math.round(x * 100) / 100).replace(".", ",");
const recNombre = (s) => { const t = String(s || "").replace(/\s+/g, " ").trim(), l = t.replace(/[^\p{L}]/gu, ""), M = l.replace(/[^\p{Lu}]/gu, "").length; return l && M / l.length > 0.7 ? t.charAt(0) + t.slice(1).toLowerCase() : t; };
const recProv = (s) => recNombre(String(s || "").replace(/,?\s*\b(S\.?\s?L\.?\s?U?\.?|S\.?\s?A\.?\s?U?\.?)\s*$/i, "").trim());
const REC_UNO = { cajas: "caja", botellas: "botella", latas: "lata", bolsas: "bolsa", barriles: "barril", docenas: "docena", kilos: "kilo", litros: "litro", unidades: "unidad", garrafas: "garrafa", botes: "bote", cubos: "cubo", packs: "pack", paquetes: "paquete", sueltas: "suelta", sueltos: "suelto", piezas: "pieza" };
const recU = (n, u) => (Number(n) === 1 ? REC_UNO[u] || u : u);
/** «4 cajas y 6 sueltas». La misma cuenta que `enPalabras` del servidor (hay test que las compara). */
function recPalabras(cant, contar, unidad) {
  if (cant == null) return "";
  if (!contar) return `${recN(cant)} ${recU(cant, unidad || "")}`;
  let g = Math.floor(cant / contar.g.v + 1e-6), p = Math.round((cant - g * contar.g.v) / contar.p.v * 10) / 10;
  if (Math.abs(p - Math.round(p)) < 0.06) p = Math.round(p);
  if (p * contar.p.v >= contar.g.v - 1e-6) { g += 1; p = 0; }
  return [g ? `${recN(g)} ${recU(g, contar.g.n)}` : "", p ? `${recN(p)} ${recU(p, contar.p.n)}` : ""].filter(Boolean).join(" y ") || `0 ${contar.g.n}`;
}
/** «Lo normal» es una estimación: sin decimales que parezcan exactos. */
const recMasOMenos = (x) => { const v = x.contar ? x.contar.g.v : 1; return recPalabras(x.normal >= 3 * v ? Math.round(x.normal / v) * v : Math.round(x.normal / v * 2) / 2 * v, x.contar, x.unidad); };
/** Lo tecleado → la cantidad que se guarda. null si no se ha puesto nada. */
function recCantidad(txt, contar) {
  const n = (t) => (t === "" ? null : Number(String(t).replace(",", "."))), g = n(txt.g), p = contar ? n(txt.p) : null;
  if (g == null && p == null) return null;
  return Math.round(((g || 0) * (contar ? contar.g.v : 1) + (p || 0) * (contar ? contar.p.v : 0)) * 1000) / 1000;
}
/** ¿Un número que no puede ser? Igual que en el servidor: cuatro veces lo de la última vez u ocho semanas de gasto. */
function recRaro(v, p) {
  const tope = Math.max(p.ultimo > 0 ? p.ultimo * 4 : 0, p.semana > 0 ? p.semana * 8 : 0);
  return v > 0 && tope > 0 && v > Math.max(tope, 3);
}

// ── Lo que aún no ha subido vive en el teléfono ──────────────────────────────
const recCola = { clave: (id) => `inv-recuento:${id}`, leer(id) { try { return JSON.parse(localStorage.getItem(this.clave(id)) || "{}"); } catch { return this.mem || {}; } },
  poner(id, x) { this.mem = x; try { Object.keys(x).length ? localStorage.setItem(this.clave(id), JSON.stringify(x)) : localStorage.removeItem(this.clave(id)); } catch { /* sin sitio: queda en memoria */ } } };
let recSubiendo = null;
/** Manda lo pendiente, uno a uno. Devuelve cuántos quedan. Un «no» del servidor (409, 404) no se reintenta: se dice. */
function recSubir() {
  if (recSubiendo) return recSubiendo;
  const id = REC.d?.abierto?.id; if (!id) return Promise.resolve(0);
  recSubiendo = (async () => {
    for (;;) {
      const cola = recCola.leer(id), k = Object.keys(cola)[0]; if (!k) break;
      const x = cola[k], [producto_id, sitio_id] = k.split(":").map(Number);
      try { await apiSend("PUT", `/api/inventario/recuento/${id}/linea`, { producto_id, sitio_id, ...x }); }
      catch (e) { if (!(e.status >= 400 && e.status < 500)) break; toast(e.message); }
      const ahora = recCola.leer(id); if (JSON.stringify(ahora[k]) === JSON.stringify(x)) { delete ahora[k]; recCola.poner(id, ahora); }
    }
    return Object.keys(recCola.leer(id)).length;
  })().finally(() => { recSubiendo = null; recRed(); });
  return recSubiendo;
}
function recRed() {
  const el = document.querySelector(".rec-red"), id = REC.d?.abierto?.id; if (!el || !id) return;
  const n = Object.keys(recCola.leer(id)).length, mal = n > 0 && !recSubiendo;
  el.hidden = !mal; if (mal) el.textContent = "Sin cobertura. Sigue contando: se guarda aquí y sube solo.";
}
window.addEventListener("online", () => recSubir());
setInterval(() => { if (REC.d?.abierto && Object.keys(recCola.leer(REC.d.abierto.id)).length) recSubir(); }, 15000);

// ── Inicio ───────────────────────────────────────────────────────────────────
async function loadRecuento() {
  const view = document.getElementById("view"), turno = ++REC.turno; view.innerHTML = invHeader("Inventario", esc(nombreCortoLocal(INV.local)), null, "contar") + '<p class="mut">Cargando…</p>';
  let d; try { d = await apiRaw("/api/inventario/recuento?local=" + encodeURIComponent(INV.local)); }
  catch (e) { if (turno === REC.turno && e.message !== "noauth") view.innerHTML = errorCard(e.message); return; }
  if (turno !== REC.turno) return;
  recPoner(d); recPintarInicio();
}
function recPoner(d) {
  REC.d = d; REC.val = {};
  if (d.abierto) { for (const l of d.abierto.lineas) REC.val[`${l.producto_id}:${l.sitio_id}`] = l.saltado ? { saltado: true } : { cantidad: l.cantidad }; Object.assign(REC.val, recCola.leer(d.abierto.id)); }
  recOrdenar();
}
/** Lo que hay que contar, sitio a sitio y en el orden en que se recorre. Un producto que está en dos sitios sale dos veces, una en cada uno. */
function recOrdenar() {
  const { sitios, puestos, productos } = REC.d, de = new Map(productos.map((p) => [p.id, p]));
  const punto = (p, s, ultimo) => Object.assign(Object.create(p), { key: `${p.id}:${s ? s.id : 0}`, sitio: s ? s.id : 0, zona: s ? s.nombre : "", ultimo: ultimo ?? null });
  REC.orden = sitios.flatMap((s) => puestos.filter((x) => x.sitio === s.id && de.has(x.producto)).map((x) => punto(de.get(x.producto), s, x.ultimo)));
  const con = new Set(REC.orden.map((p) => p.id)); REC.orden.push(...productos.filter((p) => !con.has(p.id)).map((p) => punto(p, null)));
}
const recHechos = () => REC.orden.filter((p) => p.key in REC.val).length;
const recSitiosDe = (id) => REC.d.puestos.filter((x) => x.producto === id).map((x) => x.sitio);
function recPonerPuestos(id, sitios) {
  const antes = REC.d.puestos; REC.d.puestos = [...antes.filter((x) => x.producto !== id || sitios.includes(x.sitio)), ...sitios.filter((s) => !antes.some((x) => x.producto === id && x.sitio === s)).map((sitio) => ({ producto: id, sitio, ultimo: null }))];
  recOrdenar();
}
function recPintarInicio() {
  const d = REC.d, n = d.productos.length, view = document.getElementById("view"), cab = invHeader("Inventario", esc(nombreCortoLocal(d.local)), null, "contar");
  if (!n) {
    view.innerHTML = `<div class="rec">${cab}<div class="card rec-hero"><strong>Aún no hay lista</strong><small>${d.gestiona ? "Sale sola de las facturas: los productos en los que se va el dinero." : "Dirección tiene que prepararla. Es un minuto."}</small>${d.gestiona ? '<button type="button" class="btn primary" data-rec="proponer">Preparar la lista</button>' : ""}</div></div>`; return;
  }
  const hechos = recHechos(), dias = d.ultimo ? Math.round((Date.parse(d.hoy) - Date.parse(d.ultimo.corte)) / 86400000) : null;
  const min = Math.max(5, Math.round(n / 3));
  view.innerHTML = `<div class="rec">${cab}<div class="card rec-hero">
    <strong>${d.abierto ? "Recuento a medias" : dias == null ? "El primer recuento" : dias >= 7 ? "Toca contar" : "Está al día"}</strong>
    <small>${d.abierto ? `Llevas ${num(hechos)} de ${num(REC.orden.length)}` : `${num(n)} productos, unos ${num(min)} minutos`}</small>
    <button type="button" class="btn primary" data-rec="empezar">${d.abierto ? "Seguir contando" : "Empezar a contar"}</button>
    ${d.abierto ? '<button type="button" class="linkbtn" data-rec="descartar">Empezar de cero</button>' : '<small style="margin-top:14px">Mejor antes de abrir o al cerrar.</small>'}</div>
    ${d.ultimo ? `<h3 class="rec-h">El último</h3><div class="card p0"><button type="button" class="rec-fila" data-rec="ver" data-id="${d.ultimo.id}"><span><strong>${esc(cap(recDia(d.ultimo.corte)))}</strong><small>Qué pedir y qué se ha gastado</small></span><b>Ver</b></button></div>` : ""}</div>`;
}

// ── La pantalla de contar ────────────────────────────────────────────────────
const recOv = () => document.querySelector(".rec-ov");
function recAbrir() { if (!recOv()) { const o = document.createElement("div"); o.className = "rec-ov"; o.setAttribute("role", "dialog"); o.setAttribute("aria-label", "Contar"); document.body.append(o); o.addEventListener("click", recClic); document.body.classList.add("rec-contando"); } return recOv(); }
function recCerrar() { recOv()?.remove(); document.body.classList.remove("rec-contando"); }
const recPrimeroPendiente = () => REC.orden.findIndex((p) => !(p.key in REC.val));
async function recEmpezar() {
  if (!REC.d.abierto) {
    try { const r = await apiSend("POST", "/api/inventario/recuento/empezar", { local: REC.d.local }); REC.d.abierto = { id: r.id, lineas: [] }; REC.val = {}; } catch (e) { return toast(e.message); }
  }
  return recSeguir();
}
/** Lo que toque: primero qué sitios hay en este local, después dónde está cada cosa (una sola vez) y luego contar. */
function recSeguir() {
  if (!REC.d.sitios.length) return recSitios();
  if (REC.orden.some((p) => !p.sitio)) return recSitio();
  const i = recPrimeroPendiente(); return i < 0 ? recLista(true) : recIr(i);
}
/** Los sitios de ESTE local, en el orden en que se recorren. `alAcabar`: adónde se vuelve (si no, a contar). */
function recSitios(alAcabar) { REC.sit = { lista: REC.d.sitios.map((x) => ({ ...x })), alAcabar }; recPintarSitios(); }
const recBase = (n) => String(n).normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().trim();
/** Añade «Congelador». Si ya hay uno, pasan a ser «Congelador 1» y «Congelador 2». */
function recOtroSitio(lista, base) {
  const suyos = lista.map((x) => ({ x, m: new RegExp(`^${recBase(base)}(?: (\\d+))?$`).exec(recBase(x.nombre)) })).filter((y) => y.m);
  if (!suyos.length) return [...lista, { nombre: base }];
  const solo = suyos.find((y) => !y.m[1]), n = Math.max(0, ...suyos.map((y) => Number(y.m[1]) || 0));
  if (solo && !n) return [...lista.map((x) => (x === solo.x ? { ...x, nombre: `${x.nombre} 1` } : x)), { nombre: `${base} 2` }];
  return [...lista, { nombre: `${base} ${n + 1}` }];
}
function recPintarSitios() {
  const { lista, alAcabar } = REC.sit, hay = (b) => lista.some((x) => new RegExp(`^${recBase(b)}(?: \\d+)?$`).test(recBase(x.nombre))), y = document.querySelector(".rec-lista")?.scrollTop || 0;
  recAbrir().innerHTML = `<div class="rec-top"><button type="button" data-rec="sitios-fuera" aria-label="Salir">✕</button><span></span><i style="width:44px"></i></div>
    <div class="rec-tit"><h2>¿En qué sitios guardáis cosas?</h2><p>En el orden en que los recorres al contar.</p></div>
    <div class="rec-lista">${lista.length ? `<div class="card">${lista.map((x, i) => `<div class="rec-fila rec-sit"><button type="button" data-rec="sit-nombre" data-i="${i}" aria-label="Cambiar el nombre de ${esc(x.nombre)}"><i>${i + 1}</i><strong>${esc(x.nombre)}</strong></button><span><button type="button" data-rec="sit-sube" data-i="${i}" aria-label="Subir ${esc(x.nombre)}" ${i ? "" : 'style="visibility:hidden"'}>↑</button><button type="button" data-rec="sit-quita" data-i="${i}" aria-label="Quitar ${esc(x.nombre)}">✕</button></span></div>`).join("")}</div>` : ""}
      <h3>Añadir</h3><div class="rec-mas">${REC_SITIOS.map((b) => `<button type="button" class="btn" data-rec="sit-mas" data-v="${b}">+ ${hay(b) ? `Otr${/a$/.test(b) ? "a" : "o"} ${b.toLowerCase()}` : b}</button>`).join("")}<button type="button" class="btn" data-rec="sit-otro">+ Escribir otro</button></div></div>
    <div class="rec-acc" style="grid-template-columns:1fr"><button type="button" class="btn primary" data-rec="sit-guardar" ${lista.length ? "" : "disabled"}>${alAcabar ? "Guardar" : "Siguiente"}</button></div>`;
  document.querySelector(".rec-lista").scrollTop = y;
}
async function recGuardarSitios(b) {
  const { lista, alAcabar } = REC.sit; b.disabled = true;
  try {
    const r = await apiSend("PUT", "/api/inventario/recuento/sitios", { local: REC.d.local, sitios: lista }), ids = new Set(r.sitios.map((x) => x.id));
    REC.d.sitios = r.sitios; REC.d.puestos = REC.d.puestos.filter((x) => ids.has(x.sitio)); recOrdenar(); REC.sit = null; (alAcabar || recSeguir)();
  } catch (e) { toast(e.message); b.disabled = false; }
}
/** Dónde está cada producto. Un toque y al siguiente; si está en varios sitios, se marcan todos. */
function recSitio(varios = null) {
  const faltan = REC.orden.filter((p) => !p.sitio), p = faltan[0], total = REC.d.productos.length;
  if (!p) return recSitiosHechos();
  REC.varios = varios;
  recAbrir().innerHTML = `<div class="rec-top"><button type="button" data-rec="salir" aria-label="Salir">✕</button><span><b>${num(total - faltan.length + 1)}</b> de ${num(total)}</span><i style="width:44px"></i></div>
    <div class="rec-barra"><i style="width:${(total - faltan.length) / total * 100}%"></i></div>
    <div class="rec-prod"><p>${varios ? "Marca todos los sitios donde hay." : "¿Dónde está? Solo se pregunta una vez."}</p><h2>${esc(recNombre(p.nombre))}</h2><p>${esc(recProv(p.proveedor))}</p></div>
    <div class="rec-sitios">${REC.d.sitios.map((x) => `<button type="button" class="btn ${varios?.includes(x.id) ? "on" : ""}" data-rec="${varios ? "marca" : "sitio"}" data-id="${p.id}" data-v="${x.id}" ${varios ? `aria-pressed="${varios.includes(x.id)}"` : ""}>${esc(x.nombre)}</button>`).join("")}</div>
    <div class="rec-acc" style="grid-template-columns:1fr">${varios ? `<button type="button" class="btn primary" data-rec="marcados" data-id="${p.id}" ${varios.length ? "" : "disabled"}>Siguiente</button>` : '<button type="button" class="btn" data-rec="varios">Está en más de un sitio</button>'}</div>
    <div class="rec-links"><button type="button" data-rec="sitios">Cambiar los sitios</button>${REC.d.gestiona ? `<button type="button" data-rec="quitar" data-id="${p.id}">No hace falta contarlo</button>` : ""}</div>`;
}
function recSitiosHechos() {
  recAbrir().innerHTML = `<div class="rec-top"><button type="button" data-rec="salir" aria-label="Salir">✕</button><span></span><i style="width:44px"></i></div>
    <div class="rec-prod"><h2>Ya sabemos dónde está todo</h2><p>Ahora se cuenta sitio a sitio.<br>Empiezas por: <b>${esc(REC.orden[0].zona)}</b>.</p></div><div class="rec-acc" style="grid-template-columns:1fr"><button type="button" class="btn primary" data-rec="contar">Empezar a contar</button></div>`;
}
async function recPonerSitio(id, sitios) {
  recPonerPuestos(id, sitios); recSitio();
  try { await apiSend("PUT", `/api/inventario/recuento/producto/${id}`, { sitios }); } catch (e) { recPonerPuestos(id, []); toast(e.message); recSitio(); }
}
function recIr(i) {
  REC.i = i; REC.avisado = null; REC.campo = "g"; REC.txt = { g: "", p: "" };
  const p = REC.orden[i], v = REC.val[p.key];
  if (v && v.cantidad != null) {
    if (!p.contar) REC.txt.g = recN(v.cantidad);
    else { const g = Math.floor(v.cantidad / p.contar.g.v + 1e-6), s = Math.round((v.cantidad - g * p.contar.g.v) / p.contar.p.v * 10) / 10; REC.txt = { g: String(g), p: s ? recN(s) : "" }; }
    REC.nuevo = true; // el primer número que se toque sustituye al que había
  } else REC.nuevo = false;
  recPintar();
}
function recPintar() {
  const p = REC.orden[REC.i], n = REC.orden.length, z = REC.orden.filter((x) => x.sitio === p.sitio), hechos = recHechos(), c = p.contar;
  const caja = (k, u) => { const t = REC.txt[k], on = !c || REC.campo === k; return `<button type="button" class="${on ? "on" : ""}" data-rec="campo" data-v="${k}"><b class="${t === "" ? "nada" : ""}">${esc(t === "" ? "0" : t)}</b><small>${esc(recU(t === "" ? 0 : t.replace(",", "."), u))}</small></button>`; };
  const dentro = c && (c.p.n === "sueltas" || c.p.n === "sueltos") ? Math.round(c.g.v / c.p.v) : 0;
  const ant = p.ultimo != null ? `La última vez: ${esc(recPalabras(p.ultimo, c, p.unidad))}` : dentro ? `${esc(cap(recU(1, c.g.n)))} de ${num(dentro)}` : `Se cuenta en ${esc(p.unidad || "unidades")}`;
  recAbrir().innerHTML = `<div class="rec-top"><button type="button" data-rec="salir" aria-label="Salir">✕</button><span><b>${esc(p.zona || "")}</b> · ${num(z.indexOf(p) + 1)} de ${num(z.length)}</span><button type="button" data-rec="lista">Lista</button></div>
    <div class="rec-barra"><i style="width:${hechos / n * 100}%"></i></div><div class="rec-red" hidden></div>
    <div class="rec-prod"><h2>${esc(recNombre(p.nombre))}</h2><p>${ant}</p></div>
    <div class="rec-val">${c ? caja("g", c.g.n) + caja("p", c.p.n) : caja("g", p.unidad || "unidades")}</div>
    <div class="rec-tec">${["1", "2", "3", "4", "5", "6", "7", "8", "9", ",", "0", "⌫"].map((t) => `<button type="button" data-rec="tecla" data-v="${t}" aria-label="${t === "⌫" ? "Borrar" : t === "," ? "Coma" : t}">${t}</button>`).join("")}</div>
    <div class="rec-acc"><button type="button" class="btn" data-rec="cero">No queda</button><button type="button" class="btn primary" data-rec="siguiente" ${recCantidad(REC.txt, c) == null ? "disabled" : ""}>Siguiente</button></div>
    <div class="rec-links"><button type="button" data-rec="atras" ${REC.i ? "" : 'style="visibility:hidden"'}>Atrás</button><button type="button" data-rec="ajustar">Cambiar algo</button><button type="button" data-rec="saltar">Saltar</button></div>`;
  recRed();
}
function recTecla(t) {
  const k = REC.campo; let v = REC.nuevo ? "" : REC.txt[k];
  if (REC.nuevo) { if (t !== "⌫") REC.txt = { g: "", p: "" }; REC.nuevo = false; if (t === "⌫") v = ""; }
  if (t === "⌫") v = v.slice(0, -1); else if (t === ",") { if (!v.includes(",")) v = (v || "0") + ","; } else if (v.replace(",", "").length < 6 && !/,\d\d$/.test(v)) v = v === "0" ? t : v + t;
  REC.txt[k] = v; REC.avisado = null; recPintar();
}
/** Guarda en el teléfono, lo manda por detrás y pasa al siguiente. */
function recGuardar(x) {
  const p = REC.orden[REC.i], id = REC.d.abierto.id, cola = recCola.leer(id); REC.val[p.key] = x; cola[p.key] = x; recCola.poner(id, cola); recSubir();
  const j = REC.orden.findIndex((q, k) => k > REC.i && !(q.key in REC.val)), i = j >= 0 ? j : recPrimeroPendiente();
  if (i < 0) return recLista(true);
  const cambia = REC.orden[i].sitio !== p.sitio; recIr(i); if (cambia) toast(`Ahora, ${REC.orden[i].zona}`);
}
function recSiguiente() {
  const p = REC.orden[REC.i], v = recCantidad(REC.txt, p.contar); if (v == null) return;
  if (recRaro(v, p) && REC.avisado !== v) {
    REC.avisado = v; const ov = modal("¿Seguro?", `<p style="margin:0 0 16px;font-size:16px;line-height:1.5">Has puesto <b>${esc(recPalabras(v, p.contar, p.unidad))}</b>${p.ultimo != null ? ` y la última vez había ${esc(recPalabras(p.ultimo, p.contar, p.unidad))}` : ", y es mucho más de lo que se suele comprar"}.</p><div class="rec-op"><button class="btn primary" data-si>Está bien</button><button class="btn" data-close>Corregir</button></div>`);
    ov.querySelector("[data-si]").onclick = () => { ov.remove(); recGuardar({ cantidad: v }); }; return;
  }
  recGuardar({ cantidad: v });
}
/** Todo de un vistazo, para repasar o saltar a uno. Al acabar es la pantalla de «Terminar». */
function recLista(fin = false) {
  const falta = REC.orden.length - recHechos(), saltados = REC.orden.filter((p) => REC.val[p.key]?.saltado).length;
  const fila = (p) => { const v = REC.val[p.key]; return `<button type="button" class="rec-fila" data-rec="ir" data-k="${p.key}"><span><strong>${esc(recNombre(p.nombre))}</strong></span><b>${!v ? '<span class="mut">Falta</span>' : v.saltado ? '<span class="pill warn">Saltado</span>' : esc(recPalabras(v.cantidad, p.contar, p.unidad))}</b></button>`; };
  recAbrir().innerHTML = `<div class="rec-top"><button type="button" data-rec="${fin ? "salir" : "volver"}" aria-label="${fin ? "Salir" : "Volver"}">${fin ? "✕" : "‹"}</button><span><b>${falta ? `Faltan ${num(falta)}` : "Repásalo"}</b></span><i style="width:44px"></i></div><div class="rec-red" hidden></div>
    <div class="rec-lista">${saltados && !falta ? `<p class="mut" style="margin:6px 0 0">Has saltado ${num(saltados)}. Toca para contarlos, o termina así.</p>` : ""}${[...new Set(REC.orden.map((p) => p.zona))].map((z) => `<h3>${esc(z || "Sin sitio")}</h3><div class="card">${REC.orden.filter((p) => p.zona === z).map(fila).join("")}</div>`).join("")}</div>
    <div class="rec-acc" style="grid-template-columns:1fr">${falta ? '<button type="button" class="btn primary" data-rec="contar">Seguir contando</button>' : '<button type="button" class="btn primary" data-rec="terminar">Terminar</button>'}</div>`;
  recRed();
}
async function recTerminar(b) {
  b.disabled = true; b.textContent = "Guardando…";
  try {
    const quedan = await recSubir() || await recSubir();
    if (quedan) throw new Error("Aún no hay cobertura. Está todo guardado en este teléfono: acércate al wifi y pulsa «Terminar» otra vez.");
    const r = await apiSend("POST", `/api/inventario/recuento/${REC.d.abierto.id}/cerrar`, {}); recCerrar(); return recResultado(r.id);
  } catch (e) { toast(e.message); b.disabled = false; b.textContent = "Terminar"; }
}
/** Cambiar cómo se cuenta o dónde está. Sin salir de contar. */
function recAjustar(p, alGuardar) {
  const base = REC.d.productos.find((x) => x.id === p.id), suyos = recSitiosDe(p.id), c = p.contar, u = p.unidad || "unidades", grande = c?.g.v === 1 || !c, dentro = c ? Math.round(c.g.v / c.p.v * 100) / 100 : "";
  const peso = ["kilos", "litros"].includes(u);
  const ov = modal(recNombre(p.nombre), `<form><div class="rec-campo"><span>Dónde está</span><div class="rec-marcas">${REC.d.sitios.map((x) => `<label><input type="checkbox" name="sitio" value="${x.id}" ${suyos.includes(x.id) ? "checked" : ""}>${esc(x.nombre)}</label>`).join("")}</div></div>
    <label class="rec-campo"><span>Cómo se cuenta</span><select name="modo"><option value="1" ${c ? "" : "selected"}>Solo ${esc(u)}</option><option value="2" ${c ? "selected" : ""}>${peso ? `Por piezas enteras y ${esc(u)}` : u === "unidades" ? "Por cajas y sueltas" : `${esc(cap(u))} y sueltas`}</option></select></label>
    <label class="rec-campo" data-n ${c ? "" : "hidden"}><span>${peso ? `Cuántos ${esc(u)} tiene cada pieza, más o menos` : `Cuántas vienen en cada ${esc(u === "unidades" ? "caja" : recU(1, u))}`}</span><input name="n" inputmode="decimal" value="${esc(String(dentro).replace(".", ","))}"></label>
    ${REC.d.gestiona ? `<label class="rec-campo"><span>Cuánto tiene que haber siempre (vacío: se calcula solo)</span><input name="tope" inputmode="decimal" value="${p.tope ? esc(recN(p.tope)) : ""}" placeholder="En ${esc(u)}"></label>` : ""}
    <div class="rec-op"><button class="btn primary" style="justify-content:center">Guardar</button>${REC.d.gestiona ? '<button type="button" class="btn" data-quitar style="justify-content:center">Quitarlo de la lista</button>' : ""}</div></form>`);
  const f = ov.querySelector("form"); f.modo.onchange = () => { ov.querySelector("[data-n]").hidden = f.modo.value === "1"; };
  const mandar = async (x) => { await apiSend("PUT", `/api/inventario/recuento/producto/${p.id}`, x); };
  f.onsubmit = async (e) => {
    e.preventDefault(); const sitios = [...f.querySelectorAll("[name=sitio]:checked")].map((x) => Number(x.value));
    if (REC.d.sitios.length && !sitios.length) return toast("Marca dónde está.");
    const n = Number(f.n.value.replace(",", ".")), x = {};
    if (sitios.join() !== REC.d.sitios.map((y) => y.id).filter((y) => suyos.includes(y)).join()) x.sitios = sitios;
    if (f.modo.value === "2") {
      if (!(peso ? n > 1 : n >= 2)) return toast("Di cuántos vienen dentro.");
      x.contar = peso ? { g: { n: "piezas", v: n }, p: { n: u, v: 1 } } : u === "unidades" ? { g: { n: "cajas", v: n }, p: { n: "sueltas", v: 1 } } : { g: { n: u, v: 1 }, p: { n: u === "docenas" ? "sueltos" : "sueltas", v: Math.round(1 / n * 1e6) / 1e6 } };
    } else if (c) x.contar = null;
    if (f.tope) { const t = f.tope.value.trim() === "" ? null : Number(f.tope.value.replace(",", ".")); if ((t || null) !== (p.tope || null)) x.tope = t; }
    if (!Object.keys(x).length) return ov.remove();
    try { await mandar(x); if ("contar" in x) base.contar = x.contar; if ("tope" in x) base.tope = x.tope || null; if (x.sitios) recPonerPuestos(p.id, x.sitios); else recOrdenar(); ov.remove(); alGuardar(p); } catch (err) { toast(err.message); }
  };
  const q = ov.querySelector("[data-quitar]"); if (q) q.onclick = async () => { try { await mandar({ quitar: true }); ov.remove(); alGuardar(null, p); } catch (err) { toast(err.message); } };
}
function recFuera(p) { REC.d.productos = REC.d.productos.filter((x) => x.id !== p.id); const mia = (k) => k.startsWith(`${p.id}:`); for (const k of Object.keys(REC.val)) if (mia(k)) delete REC.val[k]; const id = REC.d.abierto?.id; if (id) { const c = recCola.leer(id); for (const k of Object.keys(c)) if (mia(k)) delete c[k]; recCola.poner(id, c); } recOrdenar(); }

// ── El resultado ─────────────────────────────────────────────────────────────
async function recResultado(id) {
  const view = document.getElementById("view"), turno = ++REC.turno; view.innerHTML = invHeader("Inventario", "", { act: "rec-inicio", label: "Inventario" }, null) + '<p class="mut">Sacando las cuentas…</p>'; window.scrollTo(0, 0);
  let r; try { r = await apiRaw(`/api/inventario/recuento/${id}/resultado`); } catch (e) { if (turno === REC.turno && e.message !== "noauth") view.innerHTML = errorCard(e.message); return; }
  if (turno !== REC.turno) return; REC.r = r; recPintarResultado();
}
function recPintarResultado() {
  const r = REC.r, g = r.gasto, view = document.getElementById("view");
  const pide = r.proveedores.map((p, i) => ({ ...p, i, n: p.productos.filter((x) => x.pedir > 0).length })), con = pide.filter((p) => p.n || p.pedido), sin = pide.filter((p) => !p.n && !p.pedido);
  const provs = (l) => l.map((p) => `<button type="button" class="rec-fila" data-rec="prov" data-i="${p.i}"><span><strong>${esc(recProv(p.nombre))}</strong><small>${p.n ? `${num(p.n)} ${p.n === 1 ? "producto" : "productos"}` : p.pedido ? "" : "Mirar"}</small></span><b>${p.pedido ? '<span class="pill ok">Pedido</span>' : p.n ? "Pedir" : ""}</b></button>`).join("");
  const mas = (g?.demas || []).map((x) => `<div class="rec-fila"><span><strong>${esc(recNombre(x.nombre))}</strong><small>Gastado: ${esc(recPalabras(x.gastado, x.contar, x.unidad))}. Lo normal: ${esc(recMasOMenos(x))}</small></span>${x.euros ? `<b>+${eur(x.euros)}</b>` : ""}</div>`).join("");
  const faltan = (g?.faltan || []).map((x) => `<div class="rec-fila"><span><strong>${esc(recNombre(x.nombre))}</strong><small>Hay más que la otra vez y no consta ninguna compra</small></span></div>`).join("");
  view.innerHTML = `<div class="rec">${invHeader("Recuento", esc(cap(recDia(r.corte))), { act: "rec-inicio", label: "Inventario" }, null)}
    ${r.valor && r.valor.euros ? `<div class="card rec-hero"><small>Hay en género</small><strong style="margin:2px 0 0">${eur(r.valor.euros)}</strong>${g?.euros > 0 ? `<small>Gastado en ${num(g.dias)} ${g.dias === 1 ? "día" : "días"}: ${eur(g.euros)}</small>` : ""}</div>` : ""}
    <h3 class="rec-h">Qué pedir</h3><div class="card p0">${con.length ? provs(con) : '<div class="rec-fila"><span><strong>Nada</strong><small>Hay para toda la semana</small></span></div>'}</div>
    ${sin.length ? `<details style="margin-top:10px"><summary class="mut" style="min-height:44px;line-height:44px;cursor:pointer">Los demás proveedores</summary><div class="card p0">${provs(sin)}</div></details>` : ""}
    <h3 class="rec-h">Qué se ha gastado de más</h3><div class="card p0">${mas || `<div class="rec-fila"><span><strong>${!g ? "Lo sabremos en el próximo" : g.comparados && g.conVentas ? "Nada raro" : "Aún no se puede saber"}</strong><small>${!g ? "Hacen falta dos recuentos para comparar" : g.comparados && g.conVentas ? "Se ha gastado lo normal para lo que se ha vendido" : "Faltan facturas o ventas de estos días"}</small></span></div>`}</div>
    ${faltan ? `<h3 class="rec-h">Falta una factura o está mal contado</h3><div class="card p0">${faltan}</div>` : ""}</div>`;
}
/** El pedido a un proveedor. Lo manda la persona desde su propio WhatsApp: el panel no escribe a nadie. */
function recPedido(i) {
  const p = REC.r.proveedores[i], paso = (x) => (x.contar && x.contar.g.v > 1 ? x.contar.g.v : 1), cant = new Map(p.productos.map((x) => [x.id, x.pedir || 0]));
  const num1 = (x) => (cant.get(x.id) ? recPalabras(cant.get(x.id), x.contar, x.unidad) : "0");
  const ov = modal(recProv(p.nombre), `<div class="rec-ped">${p.productos.map((x) => `<div class="rec-fila"><span><strong>${esc(recNombre(x.nombre))}</strong><small>Hay ${esc(recPalabras(x.hay, x.contar, x.unidad))}${x.camino ? `. Ya pedido: ${esc(recPalabras(x.camino, x.contar, x.unidad))}` : ""}${x.pedir == null ? ". Se compra poco: mira tú si hace falta" : ""}</small><small data-q="${x.id}" style="color:var(--ink);font-weight:600">${cant.get(x.id) ? "Pedir " + esc(num1(x)) : ""}</small></span><span class="rec-paso"><button type="button" data-m="${x.id}" aria-label="Menos">−</button><b data-b="${x.id}">${recN(cant.get(x.id) / paso(x))}</b><button type="button" data-s="${x.id}" aria-label="Más">+</button></span></div>`).join("")}
    <button type="button" class="btn primary" data-env="wa">Enviar por WhatsApp</button><button type="button" class="btn" data-env="copiar">Copiar el pedido</button><p class="mut" style="margin:12px 0 0;line-height:1.5">Se abre tu WhatsApp con el pedido escrito. Lo envías tú.</p></div>`);
  ov.addEventListener("click", async (e) => {
    const b = e.target.closest("button"); if (!b) return;
    const id = Number(b.dataset.s || b.dataset.m);
    if (id) { const x = p.productos.find((y) => y.id === id); cant.set(id, Math.max(0, Math.round((cant.get(id) + (b.dataset.s ? 1 : -1) * paso(x)) * 1000) / 1000)); ov.querySelector(`[data-b="${id}"]`).textContent = recN(cant.get(id) / paso(x)); ov.querySelector(`[data-q="${id}"]`).textContent = cant.get(id) ? "Pedir " + num1(x) : ""; return; }
    if (!b.dataset.env) return;
    const lineas = [...cant].filter(([, c]) => c > 0).map(([k, cantidad]) => ({ id: k, cantidad })); if (!lineas.length) return toast("Pon cuánto pedir de algo.");
    // La ventana se abre ya: si se espera al servidor, el móvil la bloquea.
    const w = b.dataset.env === "wa" ? window.open("", "_blank") : null; b.disabled = true;
    try {
      const r = await apiSend("POST", `/api/inventario/recuento/${REC.r.id}/pedido`, { proveedor_id: p.id, lineas });
      if (b.dataset.env === "wa") { const url = `https://wa.me/${p.telefono ? (p.telefono.length === 9 ? "34" + p.telefono : p.telefono) : ""}?text=${encodeURIComponent(r.texto)}`; if (w) w.location = url; else location.href = url; }
      else { try { await navigator.clipboard.writeText(r.texto); toast("Copiado"); } catch { modal("El pedido", `<textarea rows="10" style="width:100%">${esc(r.texto)}</textarea>`); } }
      p.pedido = r.id; for (const x of p.productos) x.pedir = cant.get(x.id); ov.remove(); recPintarResultado();
    } catch (err) { w?.close(); b.disabled = false; toast(err.message); }
  });
}

/** Un pedido ya hecho desde un recuento: qué se pidió y, cuando llega, comprobarlo con el albarán. */
function recPedidoHecho(j) {
  const p = j.pedido, t = { APPROVED: "Pedido", RECEIVED: "Recibido", RECEIVED_ISSUES: "Recibido con incidencias", CANCELLED: "Cancelado" }[p.estado] || "Borrador";
  return `<div class="rec">${invHeader(recProv(j.proveedor?.nombre), `${esc(cap(recDia(p.creado_en)))} · ${t}`, { act: "inv-pedidos", label: "Pedidos" }, null)}
    <div class="card p0">${j.lineas.map((l) => `<div class="rec-fila"><span><strong>${esc(recNombre(l.nombre))}</strong></span><b>${esc(recPalabras(Number(l.cantidad_final), l.contar, l.unidad))}</b></div>`).join("")}</div>
    ${p.estado === "APPROVED" ? `<div class="toolbar" style="margin-top:14px"><button class="btn" data-act="inv-recibir-pedido" data-id="${p.id}">Ya ha llegado: comprobar albarán</button><button class="btn" data-act="inv-cancelar-pedido">Cancelar el pedido</button></div>` : ""}</div>`;
}

// ── La lista ─────────────────────────────────────────────────────────────────
async function loadRecLista() {
  const view = document.getElementById("view"), turno = ++REC.turno, cab = invHeader("La lista", esc(nombreCortoLocal(INV.local)), null, "lista"); view.innerHTML = cab + '<p class="mut">Cargando…</p>';
  let d; try { d = await apiRaw("/api/inventario/recuento?local=" + encodeURIComponent(INV.local)); } catch (e) { if (turno === REC.turno && e.message !== "noauth") view.innerHTML = errorCard(e.message); return; }
  if (turno !== REC.turno) return; recPoner(d); recPintarLista();
}
function recPintarLista() {
  const sitiosBtn = '<button type="button" class="btn" data-rec="sitios-lista">Sitios del local</button>';
  const d = REC.d, view = document.getElementById("view"), fila = (p) => `<button type="button" class="rec-fila" data-rec="editar" data-id="${p.id}"><span><strong>${esc(recNombre(p.nombre))}</strong><small>${esc(recProv(p.proveedor))}</small></span><span class="mut">${esc(p.contar ? `${p.contar.g.n} de ${recN(p.contar.g.v / p.contar.p.v)}` : p.unidad || "")}</span></button>`;
  view.innerHTML = `<div class="rec">${invHeader("La lista", esc(nombreCortoLocal(d.local)), null, "lista")}
    ${d.gestiona ? `<div class="toolbar"><button type="button" class="btn ${d.productos.length ? "" : "primary"}" data-rec="proponer">${d.productos.length ? "Añadir productos" : "Preparar la lista"}</button>${d.productos.length ? sitiosBtn : ""}</div>` : d.productos.length ? `<div class="toolbar">${sitiosBtn}</div>` : ""}
    ${d.productos.length ? [...new Set(REC.orden.map((p) => p.zona))].map((z) => `<h3 class="rec-h">${esc(z || "Sin sitio todavía")}</h3><div class="card p0">${REC.orden.filter((p) => p.zona === z).map(fila).join("")}</div>`).join("") : '<div class="card"><p class="mut" style="margin:0">Todavía no hay ningún producto.</p></div>'}
    <details style="margin-top:22px"><summary class="mut" style="min-height:44px;line-height:44px;cursor:pointer">Otras formas de contar</summary><div class="rec-op"><button type="button" class="btn" data-rec="historial">Recuentos anteriores</button><button type="button" class="btn" data-act="inv-volver-prov">Contar un solo proveedor</button><button type="button" class="btn" data-act="inv-historial">Historial por proveedor</button><button type="button" class="btn" data-act="inv-mensual">Inventario del mes</button></div></details></div>`;
}
async function recProponer() {
  const view = document.getElementById("view"), turno = ++REC.turno; view.innerHTML = invHeader("Preparar la lista", "", { act: "rec-lista", label: "La lista" }, null) + '<p class="mut">Mirando las facturas de los últimos tres meses…</p>';
  let d; try { d = await apiRaw("/api/inventario/recuento/propuesta?local=" + encodeURIComponent(INV.local)); } catch (e) { if (turno === REC.turno && e.message !== "noauth") view.innerHTML = errorCard(e.message); return; }
  if (turno !== REC.turno) return;
  const primera = !d.tiene, fila = (x, on) => `<label class="rec-fila"><span><strong>${esc(recNombre(x.nombre))}</strong><small>${esc(recProv(x.proveedor))} · ${eur(x.importe)} en tres meses</small></span>${x.ya ? '<span class="mut">Ya está</span>' : `<input type="checkbox" value="${esc(x.clave)}" ${on ? "checked" : ""}>`}</label>`;
  if (!d.lista.length) { view.innerHTML = `<div class="rec">${invHeader("Preparar la lista", "", { act: "rec-lista", label: "La lista" }, null)}<div class="card"><p style="margin:0">Todavía no hay facturas bastantes de este local para sacar la lista.</p></div></div>`; return; }
  view.innerHTML = `<div class="rec">${invHeader("Preparar la lista", esc(nombreCortoLocal(INV.local)), { act: "rec-lista", label: "La lista" }, null)}
    <p style="margin:0 0 14px;line-height:1.5">En estos ${num(d.lista.length)} productos se va el <b>${num(d.parte)} %</b> de lo que se compra. Quita los que no haga falta contar.</p>
    <div class="card p0">${d.lista.map((x) => fila(x, primera)).join("")}</div>
    ${d.otros.length ? `<details style="margin-top:14px"><summary class="mut" style="min-height:44px;line-height:44px;cursor:pointer">Añadir otros</summary><div class="card p0">${d.otros.map((x) => fila(x, false)).join("")}</div></details>` : ""}
    <div class="rec-pie"><button type="button" class="btn primary" data-rec="guardar-lista"></button></div></div>`;
  const cuenta = () => { const n = view.querySelectorAll(".rec-fila input:checked").length, b = view.querySelector("[data-rec=guardar-lista]"); b.textContent = n ? `Contar ${num(n)} ${n === 1 ? "producto" : "productos"}${primera ? "" : " más"}` : "Marca alguno"; b.disabled = !n; };
  view.querySelector(".rec").addEventListener("change", cuenta); cuenta();
}
async function recHistorial() {
  try { const { data } = await apiRaw("/api/inventario/recuento/historial?local=" + encodeURIComponent(INV.local));
    const ov = modal("Recuentos anteriores", data.length ? data.map((r) => `<button type="button" class="rec-fila" style="padding-inline:0" data-id="${r.id}"><span><strong>${esc(cap(recDia(r.corte)))}</strong><small>${num(r.contados)} productos${r.cerrado_por ? ` · ${esc(r.cerrado_por)}` : ""}</small></span><b>Ver</b></button>`).join("") : '<p class="mut">Todavía no hay ninguno.</p>');
    ov.addEventListener("click", (e) => { const b = e.target.closest("[data-id]"); if (b) { ov.remove(); recResultado(b.dataset.id); } }); } catch (e) { toast(e.message); }
}

async function recTocarSitios(a, b) {
  const l = REC.sit.lista, i = Number(b.dataset.i), x = l[i];
  if (a === "sit-guardar") return recGuardarSitios(b);
  if (a === "sit-mas") REC.sit.lista = recOtroSitio(l, b.dataset.v);
  if (a === "sit-sube") [l[i - 1], l[i]] = [l[i], l[i - 1]];
  if (a === "sit-otro" || a === "sit-nombre") {
    const n = String(await promptModal(x ? "Cambiar el nombre" : "¿Cómo se llama?", { valor: x?.nombre || "", placeholder: "Ej. Congelador del sótano" }) || "").trim().slice(0, 30); if (!n) return;
    if (l.some((y) => y !== x && recBase(y.nombre) === recBase(n))) return toast("Ese ya está.");
    if (x) x.nombre = n; else l.push({ nombre: n });
  }
  if (a === "sit-quita") {
    const n = x.id ? REC.d.puestos.filter((y) => y.sitio === x.id).length : 0;
    if (n && !await confirmModal(`${n === 1 ? "Hay un producto" : `Hay ${num(n)} productos`} en «${x.nombre}». Si no está en otro sitio, te volveré a preguntar dónde está.`, { ok: "Quitar" })) return;
    REC.sit.lista = l.filter((y) => y !== x);
  }
  recPintarSitios();
}
async function recClic(e) {
  const b = e.target.closest?.("[data-rec]"); if (!b || b.disabled) return; e.stopPropagation();
  const a = b.dataset.rec, v = b.dataset.v, id = Number(b.dataset.id), p = () => REC.d.productos.find((x) => x.id === id);
  if (a === "tecla") return recTecla(v);
  if (a === "campo") { REC.campo = v; if (!REC.nuevo) recPintar(); else { REC.nuevo = false; const t = REC.txt[v]; REC.txt[v] = ""; recPintar(); if (t) toast("Escribe el número nuevo"); } return; }
  if (a === "siguiente") return recSiguiente();
  if (a === "cero") return recGuardar({ cantidad: 0 });
  if (a === "saltar") return recGuardar({ saltado: true });
  if (a === "atras") return recIr(REC.i - 1);
  if (a === "lista") return recLista();
  if (a === "volver") return recIr(REC.i);
  if (a === "ir") return recIr(REC.orden.findIndex((x) => x.key === b.dataset.k));
  if (a === "contar") { const i = recPrimeroPendiente(); return i < 0 ? recLista(true) : recIr(i); }
  if (a === "ajustar") return recAjustar(REC.orden[REC.i], (q, fuera) => { if (!q) { recFuera(fuera); const i = recPrimeroPendiente(); return i < 0 ? recLista(true) : recIr(i); } const i = REC.orden.findIndex((x) => x.key === q.key), j = REC.orden.findIndex((x) => x.id === q.id); recIr(i >= 0 ? i : j); });
  if (a === "terminar") return recTerminar(b);
  if (a === "salir") { recCerrar(); return recPintarInicio(); }
  if (a === "sitio") return recPonerSitio(id, [Number(v)]);
  if (a === "varios") return recSitio([]);
  if (a === "marca") return recSitio(REC.varios.includes(Number(v)) ? REC.varios.filter((x) => x !== Number(v)) : [...REC.varios, Number(v)]);
  if (a === "marcados") return recPonerSitio(id, REC.varios);
  if (a === "sitios") return recSitios(() => recSeguir());
  if (a === "sitios-lista") return recSitios(() => { recCerrar(); recPintarLista(); });
  if (a === "sitios-fuera") { const f = REC.sit?.alAcabar; REC.sit = null; if (f) return f(); recCerrar(); return recPintarInicio(); }
  if (a.startsWith("sit-")) return recTocarSitios(a, b);
  if (a === "quitar") { const q = p(); try { await apiSend("PUT", `/api/inventario/recuento/producto/${id}`, { quitar: true }); recFuera(q); recSitio(); } catch (err) { toast(err.message); } return; }
  if (a === "empezar") { b.disabled = true; await recEmpezar(); b.disabled = false; return; }
  if (a === "descartar") { if (!await confirmModal("Se borra lo que llevas contado y se empieza otra vez.", { ok: "Empezar de cero", danger: true })) return; try { const r = REC.d.abierto.id; await apiSend("POST", `/api/inventario/recuento/${r}/descartar`, {}); recCola.poner(r, {}); await loadRecuento(); } catch (err) { toast(err.message); } return; }
  if (a === "ver") return recResultado(id);
  if (a === "prov") return recPedido(Number(b.dataset.i));
  if (a === "proponer") return recProponer();
  if (a === "historial") return recHistorial();
  if (a === "editar") return recAjustar(p(), (q, fuera) => { if (!q) recFuera(fuera); recOrdenar(); recPintarLista(); });
  if (a === "guardar-lista") {
    const claves = [...document.querySelectorAll("#view .rec-fila input:checked")].map((x) => x.value); b.disabled = true;
    try { await apiSend("POST", "/api/inventario/recuento/lista", { local: INV.local, claves }); toast("Lista preparada"); loadRecuento(); } catch (err) { b.disabled = false; toast(err.message); }
  }
}
document.addEventListener("click", (e) => { if (e.target.closest?.("#view [data-rec]")) recClic(e); });
document.addEventListener("keydown", (e) => { if (!recOv() || document.querySelector(".modal-ov") || !document.querySelector(".rec-tec")) return; if (/^\d$/.test(e.key)) recTecla(e.key); else if (e.key === "," || e.key === ".") recTecla(","); else if (e.key === "Backspace") recTecla("⌫"); else if (e.key === "Enter") { e.preventDefault(); recSiguiente(); } });
