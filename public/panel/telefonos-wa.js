/* Equipo → Más → «Teléfonos desde WhatsApp». Propone el número de cada uno a partir del grupo de su
   local; lo confirma una persona. No manda ningún mensaje. Usa las ayudas de app.js. */
async function rrTelefonosWa() {
  const ov = modal("Teléfonos desde WhatsApp", `<div class="twa"><p class="mut">Leyendo los grupos de los locales…</p></div>`);
  const caja = ov.querySelector(".twa");
  let j; try { j = await apiRaw("/api/rrhh/telefonos-whatsapp"); } catch (e) { caja.innerHTML = `<p>${esc(e.message)}</p>`; return; }
  const loc = localActualFE() || "";
  const gente = j.data.filter((p) => !loc || p.local === loc);
  if (!gente.length) { caja.innerHTML = `<p>Todos tienen ya su teléfono.</p>`; return; }
  const locales = [...new Set(gente.map((p) => p.local || "Sin local"))].sort((a, b) => a.localeCompare(b, "es"));
  const fila = (p) => {
    const op = p.opciones.map((o) => `<option value="${esc(o.telefono)}" ${o.telefono === p.propuesta ? "selected" : ""}>${esc(o.nombre ? `${o.nombre} · ${o.legible}` : o.legible)}</option>`).join("");
    return `<form class="twa-p" data-id="${p.id}"><b>${esc(p.nombre)}</b>${p.propuesta && !p.segura ? `<small>Solo coincide el nombre: compruébalo</small>` : ""}
      <div><select class="inp" name="tel" aria-label="Teléfono de ${esc(p.nombre)}"><option value="">${op ? "Elige su número" : "No hay números en su grupo"}</option>${op}<option value="otro">Escribirlo a mano</option></select>
      <input class="inp" name="mano" type="tel" inputmode="tel" placeholder="600 000 000" aria-label="Teléfono a mano" hidden>
      <button class="btn primary">Guardar</button></div></form>`;
  };
  const con = gente.filter((p) => p.propuesta).length;
  caja.innerHTML = `<p class="mut">${con ? `Hay ${num(con)} ${con === 1 ? "número propuesto" : "números propuestos"} de ${num(gente.length)}. ` : ""}Comprueba cada uno antes de guardar: ahí le llegará su acceso. No se manda ningún mensaje.</p>`
    + locales.map((l) => { const g = gente.filter((p) => (p.local || "Sin local") === l);
      return `<details class="otra-p" ${locales.length === 1 ? "open" : ""}><summary><b>${esc(l)}</b><span data-n>${num(g.length)}</span></summary>${g.map(fila).join("")}</details>`; }).join("");
  caja.addEventListener("change", (e) => {
    if (e.target.name !== "tel") return;
    const m = e.target.form.mano; m.hidden = e.target.value !== "otro"; if (!m.hidden) m.focus();
  });
  caja.addEventListener("submit", async (e) => {
    e.preventDefault();
    const f = e.target, b = f.querySelector("button"), tel = f.tel.value === "otro" ? f.mano.value.trim() : f.tel.value;
    if (!tel) return toast("Elige o escribe su número.");
    b.disabled = true; b.textContent = "Guardando…";
    try {
      await apiSend("PUT", "/api/rrhh/trabajador/" + f.dataset.id, { telefono: f.tel.value === "otro" ? tel : /^34[6789]\d{8}$/.test(tel) ? tel.slice(2) : "+" + tel });
      const elegido = f.tel.value, visto = elegido === "otro" ? tel : f.tel.selectedOptions[0].textContent.split(" · ").pop();
      f.innerHTML = `<b>${esc(f.querySelector("b").textContent)}</b><span class="twa-ok">✓ ${esc(visto)}</span>`;
      f.classList.add("hecho");
      // Ese número ya es de alguien: deja de ofrecerse a los demás.
      if (elegido !== "otro") for (const o of caja.querySelectorAll("option")) if (o.value === elegido) o.remove();
      const d = f.closest("details"); d.querySelector("[data-n]").textContent = num(d.querySelectorAll(".twa-p:not(.hecho)").length);
    } catch (err) { b.disabled = false; b.textContent = "Guardar"; toast(err.message); }
  });
}
