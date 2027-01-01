/* Campañas → «De un vistazo» (1 ene 2027, Uriel): COSTE → CAMPAÑA → ALTAS → VIENEN, todas juntas y una a una. Lo que ha costado se
 * apunta a mano. Las cuentas las hace el servidor (src/modules/campaigns/hilo-marketing.js), igual que «Resultados». Estilos: nominas.css. */
let HMK = null;
const hmkEur = (c) => c == null ? "—" : c % 100 ? eur2(c / 100) : eur(c / 100);
const hmkClave = (c) => `${c.origen}|${c.ref}`;
async function hmkCargar() { HMK = (await apiRaw("/api/campanas-hilo")).data; }
const hmkHilo = (P) => `<ol class="nomc-hilo">${P.map(([v, t, s]) => `<li class="${s}"><div><b>${v}</b><span>${t}</span></div></li>`).join("")}</ol>`;
const hmkPasos = (c) => [[hmkEur(c.coste), "Coste", c.coste == null ? "no" : "ok"], ...(c.origen === "captacion" ? [] : [[num(c.enviadas), "Enviadas", c.enviadas ? "ok" : ""]]), [num(c.altas), "Altas", c.altas ? "ok" : ""], [num(c.vienen), "Han venido", c.vienen ? "ok" : ""]];
function hmkVista() {
  const { campanas: L, total: t } = HMK;
  if (!L.length) return `<div class="nomc" id="hmk"><section class="card"><h2>Aún no hay campañas</h2><p class="mut">Cuando salga la primera, aquí se verá qué ha costado y cuánta gente ha venido.</p></section></div>`;
  const falta = L.filter((c) => c.coste == null);
  return `<div class="nomc" id="hmk"><section class="card nomc-hoy"><h2>${t.vienen ? `${num(t.vienen)} de ${num(t.personas)} personas han venido después` : `Aún no consta que haya venido nadie`}</h2>
      ${t.porCliente != null ? `<p class="mut">Cada cliente que ha venido ha costado ${hmkEur(t.porCliente)}.</p>` : ""}
      ${hmkHilo([[hmkEur(t.coste), "Coste", t.sinCoste ? "no" : "ok"], [num(t.personas), "Personas", "ok"], [num(t.altas), "Altas", t.altas ? "ok" : ""], [num(t.vienen), "Han venido", t.vienen ? "ok" : ""]])}
      <p class="nomc-banco">Cuenta a quien ha venido con reserva, tarjeta o cupón. Quien viene sin decir nada no se puede saber.</p></section>
    ${falta.length && mandaMktFE() ? `<section class="card nomc-hacer"><h2>Qué hacer</h2><button type="button" class="nomc-fila" data-hmk="${esc(hmkClave(falta[0]))}"><div><b>Apuntar lo que ${falta.length === 1 ? "ha costado 1 campaña" : `han costado ${num(falta.length)} campañas`}</b><small>Anuncios, diseño, regalos… Si no ha costado nada, 0.</small></div><i aria-hidden="true">›</i></button></section>` : ""}
    <section class="card nomc-locales"><h2>Campaña a campaña</h2>${L.map((c) => `<button type="button" class="nomc-fila" data-hmk="${esc(hmkClave(c))}"><div><b>${esc(c.nombre || "Sin nombre")}</b><small>${esc(c.tipo)} · ${esc(fechaCorta(c.fecha))}</small></div><span class="nomc-e ${c.vienen ? "ok" : ""}">${c.vienen ? nomCuantos(c.vienen, "ha venido", "han venido") : "Nadie aún"}<small>de ${num(c.enviadas ?? c.altas)}</small></span><i aria-hidden="true">›</i></button>`).join("")}</section></div>`;
}
function hmkConectar() {
  const root = document.getElementById("hmk"); if (!root) return;
  root.onclick = (e) => { const k = e.target.closest("[data-hmk]")?.dataset.hmk, c = k && HMK.campanas.find((x) => hmkClave(x) === k); if (c) hmkCampana(c); };
}
function hmkCampana(c) {
  const ov = modal(c.nombre || "Campaña", `<div class="nomc"><p class="mut">${esc(c.tipo)} · ${esc(fechaCorta(c.fecha))}</p>${hmkHilo(hmkPasos(c))}
    ${c.porCliente != null ? `<p>Cada cliente que ha venido ha costado <b>${hmkEur(c.porCliente)}</b>.</p>` : ""}${c.vuelven ? `<p class="mut">${nomCuantos(c.vuelven, "ha vuelto más de un día", "han vuelto más de un día")}.</p>` : ""}
    ${mandaMktFE() ? `<form class="nomc-subir"><label class="field">¿Cuánto ha costado? (€)<input name="importe" inputmode="decimal" required autocomplete="off" value="${c.coste == null ? "" : esc((c.coste / 100).toFixed(2).replace(".", ","))}"></label>
      <label class="field">En qué (si quieres)<input name="nota" maxlength="200" placeholder="Anuncio de Instagram" value="${esc(c.nota)}"></label><p role="status"></p><div class="acts"><button class="btn primary">Guardar</button>${c.origen === "captacion" ? "" : '<button type="button" class="btn" data-res>Ver quién ha venido</button>'}</div></form>` : ""}</div>`);
  const f = ov.querySelector("form"); if (!f) return;
  const res = f.querySelector("[data-res]"); if (res) res.onclick = () => { ov.remove(); campResultados(c.origen, c.ref); };
  f.onsubmit = async (e) => {
    e.preventDefault(); const b = f.querySelector(".primary"); b.disabled = true;
    try { await apiSend("PUT", "/api/campanas-hilo/coste", { origen: c.origen, ref: c.ref, importe: f.importe.value, nota: f.nota.value }); ov.remove(); toast("Guardado"); if (CURRENT === "campanas" && CAMP_SECCION === "vistazo") await loadCampanas(); }
    catch (er) { f.querySelector("[role=status]").textContent = er.message; b.disabled = false; }
  };
}
