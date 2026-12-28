/* Mi app · cambio de turno entre compañeros (28 dic 2026). Se pide desde Horario y se contesta en
   Inicio. Va aparte de trabajadores.js, que aporta authFetch, escapeHtml, tramosTexto y diaHumano.
   Las reglas las pone siempre el servidor (src/modules/horarios/cambio-turno.js). */
let CT_HOY = new Date().toLocaleDateString("sv-SE", { timeZone: "Europe/Madrid" }), CT_DATOS = [], CT_ACTIVO = false;
const ctDia = (iso) => { const t = diaHumano(iso, CT_HOY); return t[0].toLowerCase() + t.slice(1); };
const ctQue = (x) => `<b>${escapeHtml(ctDia(x.dia))}</b> ${escapeHtml(tramosTexto(x.turnos))}`;
const ctPila = (n) => escapeHtml(String(n || "").split(" ")[0]);
async function ctPedir(ruta, cuerpo) {
  const r = await authFetch("/api/mi-horario/cambio-turno" + ruta, cuerpo ? { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(cuerpo) } : undefined);
  const j = await r.json();
  if (!j.ok) throw new Error(j.error || "No se ha podido hacer. Prueba otra vez.");
  return j;
}

/** El botón de cada día en «Horario». Hoy no: se cambia, como pronto, el turno de mañana. */
function ctBoton(dia, hoy) {
  CT_HOY = hoy;
  if (!CT_ACTIVO || dia <= hoy) return "";
  const vivo = CT_DATOS.find((c) => ["pendiente", "aceptado"].includes(c.estado) && c.doy.dia === dia);
  return vivo ? `<span class="ct-vivo">Cambio pedido</span>` : `<button type="button" class="ct-btn" data-ct-dia="${dia}">Cambiar</button>`;
}

/** Inicio: lo que hay que contestar, y cómo va lo mío. */
async function loadCambiosTurno() {
  const caja = document.getElementById("cambiosTurno"); if (!caja) return;
  try { const j = await ctPedir(""); CT_ACTIVO = j.activo === true; CT_DATOS = j.data; } catch { return; }
  if (!CT_ACTIVO) { caja.innerHTML = ""; return; }
  const ESTADO = { aprobado: "Aprobado: ya está en tu horario", denegado: "Tu encargado no lo ha aprobado", no_acepta: "No puede cambiártelo", caducado: "Se ha pasado de fecha sin resolverse" };
  let porContestar = 0;
  caja.innerHTML = CT_DATOS.map((c) => {
    const cambio = `<ul class="ct-cambio"><li><small>Dejas</small><span>${ctQue(c.doy)}</span></li><li><small>Haces</small><span>${ctQue(c.recibo)}</span></li></ul>`;
    const btn = (que, txt, cls = "") => `<button type="button" class="btn ${cls}" data-ct="${que}" data-id="${c.id}">${txt}</button>`;
    if (c.estado === "pendiente" && !c.lo_pido_yo) {
      porContestar++;
      return `<article class="card ct"><h3>${ctPila(c.otro)} te pide un cambio de turno</h3>${cambio}${ctAvisos(c.avisos)}
        <div class="ct-bot">${btn("si", "Acepto")}${btn("no", "No puedo", "ghost")}</div></article>`;
    }
    const donde = c.estado === "pendiente" ? `Esperando a que ${ctPila(c.otro)} conteste` : c.estado === "aceptado" ? "Los dos habéis aceptado. Falta tu encargado" : ESTADO[c.estado] || c.estado;
    const vivo = ["pendiente", "aceptado"].includes(c.estado);
    return `<article class="card ct ${vivo ? "" : c.estado === "aprobado" ? "ct-bien" : "ct-fin"}"><h3>Cambio con ${ctPila(c.otro)}</h3><p>${donde}${c.motivo ? `: ${escapeHtml(c.motivo)}` : ""}.</p>${cambio}
      ${vivo ? `<div class="ct-bot">${btn("cancelar", "Cancelar el cambio", "ghost")}</div>` : ""}</article>`;
  }).join("") + `<p class="form-note" id="ctMsg" role="status" aria-live="polite"></p>`;
  marca("nInicio", porContestar);
}
const ctAvisos = (a) => (a?.length ? `<p class="ct-ojo">${a.map(escapeHtml).join(" ")}</p>` : "");

/** La hoja para elegir: con quién y por qué día. */
async function ctAbrir(dia) {
  const h = document.createElement("div"); h.className = "ct-hoja";
  h.innerHTML = `<div class="ct-caja" role="dialog" aria-modal="true" aria-label="Cambiar turno" tabindex="-1"><div class="ct-cab"><b>Cambiar el ${escapeHtml(ctDia(dia))}</b><button type="button" class="ct-x" aria-label="Cerrar">×</button></div><div class="ct-cuerpo"><p class="mut">Mirando con quién puedes…</p></div></div>`;
  const antes = document.activeElement, cerrar = () => { h.remove(); document.removeEventListener("keydown", esc); antes?.focus?.(); }, esc = (e) => { if (e.key === "Escape") cerrar(); };
  document.body.append(h); document.addEventListener("keydown", esc); h.querySelector(".ct-caja").focus();
  h.addEventListener("click", (e) => { if (e.target === h || e.target.closest(".ct-x")) cerrar(); });
  const cuerpo = h.querySelector(".ct-cuerpo");
  let ops;
  try { ops = (await ctPedir("/opciones?dia=" + dia)).data; } catch (e) { cuerpo.innerHTML = `<p>${escapeHtml(e.message)}</p>`; return; }
  if (!ops.length) { cuerpo.innerHTML = "<p>Esa semana no hay nadie con quien puedas cambiar ese día. Háblalo con tu encargado.</p>"; return; }
  const horas = (m) => (m ? `${horasCortas(Math.abs(m)).replace("+", "")} ${m > 0 ? "más" : "menos"}` : "");
  cuerpo.innerHTML = `<p>¿Qué turno harías tú a cambio?</p><div class="ct-ops">${ops.map((o, i) => `<label class="ct-op"><input type="radio" name="ct" value="${i}">
      <span><b>${escapeHtml(o.nombre)}</b>${ctQue(o)}${o.minutos ? ` <em>${escapeHtml(horas(o.minutos))}</em>` : ""}${o.avisos.length ? `<small>${o.avisos.map(escapeHtml).join(" ")}</small>` : ""}</span></label>`).join("")}</div>
    <p class="form-note" role="status" aria-live="polite"></p><button type="button" class="btn" disabled>Elige un turno</button>`;
  const ok = cuerpo.querySelector(".btn"), msg = cuerpo.querySelector(".form-note");
  cuerpo.addEventListener("change", (e) => { ok.disabled = false; ok.textContent = `Pedírselo a ${ops[e.target.value].nombre.split(" ")[0]}`; });
  ok.onclick = async () => {
    const o = ops[cuerpo.querySelector("input:checked").value]; ok.disabled = true; msg.textContent = "Enviando…";
    try {
      const j = await ctPedir("", { dia, con: o.con, con_dia: o.dia });
      cuerpo.innerHTML = `<p>${escapeHtml(j.mensaje)}</p><button type="button" class="btn ct-x2">Vale</button>`;
      cuerpo.querySelector(".ct-x2").onclick = cerrar;
      await loadCambiosTurno(); loadCuadrante();
    } catch (e) { msg.textContent = e.message; ok.disabled = false; }
  };
}

document.addEventListener("click", async (e) => {
  const d = e.target.closest("[data-ct-dia]"); if (d) return ctAbrir(d.dataset.ctDia);
  const b = e.target.closest("[data-ct]"); if (!b) return;
  const que = b.dataset.ct, botones = b.parentElement.querySelectorAll("button");
  botones.forEach((x) => { x.disabled = true; });
  let texto;
  try { texto = (await ctPedir(`/${b.dataset.id}/${que === "cancelar" ? "cancelar" : "responder"}`, que === "cancelar" ? {} : { acepta: que === "si" })).mensaje; } catch (err) { texto = err.message; }
  await loadCambiosTurno(); loadCuadrante();
  const m = document.getElementById("ctMsg"); if (m) m.textContent = texto;
});
