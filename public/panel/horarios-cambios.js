/* Horarios · cambios de turno que los dos compañeros ya han aceptado y esperan el visto bueno
   (28 dic 2026). Una línea encima del cuadrante; al tocarla, qué cambia y qué hay que vigilar. */
const HCT = { clave: "", data: [], ms: 0 };
/** La línea de arriba. La pinta horarios-cuadrante.js; si no hay nada que aprobar, no sale. */
function hctFranja() {
  if (HCT.clave !== HOR.local) { HCT.clave = HOR.local; HCT.data = []; HCT.ms = 0; }
  if (Date.now() - HCT.ms > 60000) { HCT.ms = Date.now(); setTimeout(hctCargar, 0); }
  const n = HCT.data.length;
  return n ? `<button type="button" class="hct-franja" data-hct="abrir"><b>${n} ${n === 1 ? "cambio de turno" : "cambios de turno"} por aprobar</b><span>Ver</span></button>` : "";
}
async function hctCargar() {
  const local = HOR.local; if (!local) return;
  try {
    const j = await apiRaw(`/api/horarios/cambios-turno?local=${encodeURIComponent(local)}`);
    if (HOR.local !== local) return;
    const igual = JSON.stringify(j.data) === JSON.stringify(HCT.data); HCT.data = j.data;
    if (!igual && CURRENT === "horarios" && HOR.semana) window.HOR_CUADRANTE_PINTAR?.();
  } catch { /* se vuelve a mirar al abrir Horarios */ }
}
function hctTarjeta(c) {
  const dia = (iso) => { const d = new Date(iso + "T12:00:00Z"); return d.toLocaleDateString("es-ES", { weekday: "long", day: "numeric", month: "short", timeZone: "UTC" }); };
  const turno = (x) => `${esc(dia(x.dia))}, ${x.turnos.map((t) => esc(horFranja(t.inicio_min, t.fin_min, t.fin_abierto))).join(" + ")}`;
  const h = (m) => String(Math.round(m / 6) / 10).replace(".", ",") + " h", pila = (n) => esc(String(n).split(" ")[0]);
  const ojo = [...(c.imposible ? [] : c.avisos), ...c.horas.map((x) => `${x.nombre.split(" ")[0]} pasa de ${h(x.antes)} a ${h(x.ahora)} esa semana.`)];
  return `<article class="hct" data-hct-id="${c.id}"><p><b>${pila(c.a.nombre)}</b> hacía ${turno(c.a)}. Lo hará <b>${pila(c.b.nombre)}</b>.</p>
    <p><b>${pila(c.b.nombre)}</b> hacía ${turno(c.b)}. Lo hará <b>${pila(c.a.nombre)}</b>.</p>
    ${ojo.length ? `<ul class="hct-ojo">${ojo.map((t) => `<li>${esc(t)}</li>`).join("")}</ul>` : ""}
    ${c.imposible ? `<p class="hct-no">${esc(c.imposible)} Ya no se puede hacer.</p>` : ""}
    <div class="hct-bot">${c.imposible ? "" : `<button type="button" class="btn primary" data-hct="si">Aprobar</button>`}<button type="button" class="btn" data-hct="no">Denegar</button></div></article>`;
}
async function hctAbrir() {
  const ov = modal("Cambios de turno", '<p class="mut">Mirando…</p>'), cuerpo = ov.querySelector(".modal-b");
  await hctCargar();
  const pintar = () => { cuerpo.innerHTML = HCT.data.length ? HCT.data.map(hctTarjeta).join("") + '<p class="mut">Al aprobar, el horario publicado cambia solo y a los dos les sale en su app. Lo ya fichado no se toca.</p>' : "<p>No queda ninguno por aprobar.</p>"; };
  pintar();
  cuerpo.onclick = async (e) => {
    const b = e.target.closest("[data-hct]"); if (!b) return;
    const caja = b.closest("[data-hct-id]"), aprobar = b.dataset.hct === "si";
    caja.querySelectorAll("button").forEach((x) => { x.disabled = true; });
    try {
      const j = await apiSend("POST", `/api/horarios/cambios-turno/${caja.dataset.hctId}/resolver`, { aprobar });
      toast(j.mensaje); if (aprobar) loadHorarios();
    } catch (err) { if (err.message !== "noauth") toast(err.message); }
    await hctCargar(); pintar();
  };
}
document.addEventListener("click", (e) => { if (e.target.closest?.('[data-hct="abrir"]')) hctAbrir(); });
