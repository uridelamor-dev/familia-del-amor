// Mi app es de TODOS los que trabajan: cada uno ve solo lo suyo. Quien además tiene un rol de
// gestión ve el botón «Panel» (y en el panel, el de «Mi app»). Un usuario por persona.
const ROLES_PANEL = ["direccion", "encargado", "rrhh", "contabilidad", "marketing"];
requireRole(["trabajador", ...ROLES_PANEL]).then((user) => {
  if (!user) return;
  if (ROLES_PANEL.includes(user.rol)) document.getElementById("irPanel")?.classList.remove("hidden");
  iniciarPestanas();
  loadBolsa();
  loadResumenTurno();
  loadAvisosInicio();
  loadPerfil();
  loadCambiosTurno().finally(loadCuadrante);
  loadRegistro();
  loadAnnouncements();
  loadPulso();
  loadCambios();
  loadAusencias();
  // La disponibilidad ya no se elige desde Mi app: la apunta el encargado (ver trabajadores.html).
});

// Enlace a la encuesta del mes, por si perdió el WhatsApp o lo borró. Pedirlo ROTA el
// token, así que el enlace viejo deja de valer: si alguien le hubiera cogido el móvil,
// ese enlace ya no sirve.
async function loadPulso() {
  const bloque = document.getElementById("pulsoBloque");
  if (!bloque) return;
  try {
    const res = await authFetch("/api/pulso/mi-enlace", { method: "POST" });
    const data = await res.json();
    if (!data.ok || !data.url) return; // ya contestada, caducada o aún sin encuesta: no molestamos
    document.getElementById("pulsoLink").href = data.url;
    bloque.classList.remove("hidden");
  } catch { /* si falla, simplemente no se enseña */ }
}

// ── Mi perfil ────────────────────────────────────────────────────────────────
// El usuario y la contraseña los crea la empresa; aquí cada uno completa sus datos
// de contacto. El teléfono importa: es el número por el que nos pondremos en
// contacto, así que lo pone el interesado y no hay que ir persiguiéndolo.
async function loadPerfil() {
  try {
    const res = await authFetch("/api/mi-perfil");
    const data = await res.json();
    if (!data.ok) return;
    const p = data.data;

    const partes = String(p.nombre || p.username || "").trim().split(/\s+/);
    MI_SALUDO.nombre = partes[0] || p.username || "";
    MI_SALUDO.iniciales = ((partes[0] || "")[0] || "").toUpperCase() + ((partes[1] || "")[0] || "").toUpperCase();
    MI_SALUDO.sub = p.local ? `${p.local}${p.puesto ? " · " + p.puesto : ""}` : "Tus datos y los avisos del equipo.";
    pintarCabecera();

    const set = (id, v) => { const el = document.getElementById(id); if (el) el.value = v || ""; };
    set("pfTelefono", p.telefono);
    set("pfEmail", p.email);
    // El selector propio: el visible muestra dd/mm/aaaa y el oculto guarda AAAA-MM-DD
    const iso = (p.fecha_nac || "").slice(0, 10);
    set("pfNacValue", iso);
    const disp = document.getElementById("pfNacDisplay");
    if (disp) { const [y, m, d] = iso.split("-"); disp.value = iso ? `${d}/${m}/${y}` : ""; }

    // El aviso solo mientras falte de verdad
    const aviso = document.getElementById("avisoTelefono");
    if (aviso) aviso.classList.toggle("hidden", !!(p.telefono && p.telefono.trim()));

    // El bloque del PIN solo si ya tiene uno: a quien no ficha no le sirve de nada, y
    // enseñárselo solo conseguiría preocuparle.
    const pinBloque = document.getElementById("pinBloque");
    if (pinBloque) {
      const tiene = !!(p.pin && p.pin.tiene);
      pinBloque.classList.toggle("hidden", !tiene);
      if (tiene) {
        const provisional = !!p.pin.pin_temporal;
        if (provisional) {
          // Es lo primero que tiene que hacer: arriba del todo de Inicio.
          document.getElementById("inicioUrgente")?.prepend(pinBloque);
          pinBloque.querySelector('h2').textContent='Elige tu PIN para fichar';
        } else {
          document.querySelector('[data-panel="yo"]')?.insertBefore(pinBloque, document.getElementById("datosBloque"));
          pinBloque.querySelector('h2').textContent='Mi PIN para fichar';
        }
        // Con el provisional no se pide el actual: es el que le acaban de decir en voz
        // alta, y pedírselo sería un obstáculo justo cuando más interesa que lo cambie.
        document.getElementById("pinActualCampo").classList.toggle("hidden", provisional);
        document.getElementById("pinSub").textContent = provisional
          ? "Tienes un PIN provisional. Elige ahora tu PIN personal para fichar; no necesitas introducir el provisional."
          : "Es el que tecleas en la tablet del local.";
      }
    }

    const ficha = document.getElementById("fichaLista");
    if (ficha) {
      const filas = [
        ["Usuario", p.username],
        ["Establecimiento", p.local],
        ["Puesto", p.puesto],
        ["En la empresa desde", fechaLarga(p.fecha_alta)],
        ["Antigüedad", p.antiguedad && p.antiguedad.texto ? p.antiguedad.texto : ""],
      ].filter(([, v]) => v);
      ficha.innerHTML = filas
        .map(([k, v]) => `<div><small>${escapeHtml(k)}</small><span>${escapeHtml(String(v))}</span></div>`)
        .join("") || `<div><small>Sin datos de ficha todavía.</small></div>`;
    }
  } catch { /* si falla, la página sigue siendo usable para comunicados */ }
}

document.getElementById("perfilForm")?.addEventListener("submit", async (e) => {
  e.preventDefault();
  const msg = document.getElementById("perfilMsg");
  const payload = {
    telefono: document.getElementById("pfTelefono").value.trim(),
    email: document.getElementById("pfEmail").value.trim(),
    fecha_nac: document.getElementById("pfNacValue").value,
  };
  if (msg) msg.textContent = "Guardando…";
  try {
    const res = await authFetch("/api/mi-perfil", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
    const data = await res.json();
    if (msg) msg.textContent = data.ok ? "Guardado ✅" : (data.error || "No se pudo guardar");
    if (data.ok) {
      const aviso = document.getElementById("avisoTelefono");
      if (aviso) aviso.classList.toggle("hidden", !!payload.telefono);
      loadPerfil();
    }
  } catch {
    if (msg) msg.textContent = "Error de conexión";
  }
});

// ── Mi horario ───────────────────────────────────────────────────────────────
// Solo lo PUBLICADO. Un borrador es una idea a medias del encargado, y enseñarlo haría
// que la gente se organizara la vida con horarios que todavía pueden cambiar.
const DIAS_SEMANA = ["Lunes", "Martes", "Miércoles", "Jueves", "Viernes", "Sábado", "Domingo"];
const TIPO_NO_TURNO = { libranza: "Libre", vacaciones: "Vacaciones", baja: "Baja", formacion: "Formación", festivo: "Festivo" };
let CUAD_LUNES = "";

async function loadCuadrante() {
  const bloque = document.getElementById("cuadranteBloque");
  const lista = document.getElementById("cuadranteLista");
  if (!bloque || !lista) return;
  try {
    const res = await authFetch("/api/mi-cuadrante" + (CUAD_LUNES ? "?lunes=" + CUAD_LUNES : ""));
    const data = await res.json();
    if (!data.ok) return;
    if (data.sinLocal) { document.getElementById("horarioSinLocal")?.classList.remove("hidden"); return; }
    bloque.classList.remove("hidden");
    CUAD_LUNES = data.lunes;

    const rango = document.getElementById("semRango");
    if (rango) rango.textContent = `${fechaCorta(data.dias[0])} – ${fechaCorta(data.dias[6])}`;
    const sub = document.getElementById("cuadranteSub");
    if (sub) sub.textContent = data.publicado
      ? `${data.local} · publicado el ${fechaLargaCorta((data.publicadoEn || "").slice(0, 10))}`
      : data.local;

    if (!data.publicado) {
      lista.innerHTML = `<div class="card"><p>El horario de esta semana todavía no está publicado.
        En cuanto lo esté, aparecerá aquí y lo verás también en el grupo.</p></div>`;
      return;
    }

    const porDia = new Map(data.dias.map((d) => [d, []]));
    for (const t of data.turnos) if (porDia.has(t.dia)) porDia.get(t.dia).push(t);

    lista.innerHTML = `<ul class="sem-lista">${data.dias.map((d, i) => {
      const turnos = porDia.get(d) || [];
      const esHoy = d === data.hoy;
      const detalle = turnos.length
        ? turnos.map((t) => t.tipo === "turno"
            ? `<span class="sem-turno"><b>${escapeHtml(t.inicio)}–${t.finAbierto ? "cierre" : escapeHtml(t.fin)}</b>${t.area ? ` <small>${escapeHtml(t.area)}</small>` : ""}${t.nota ? ` <small>· ${escapeHtml(t.nota)}</small>` : ""}</span>`
            : `<span class="sem-libre">${escapeHtml(TIPO_NO_TURNO[t.tipo] || t.tipo)}</span>`).join("")
        : `<span class="sem-libre">Libre</span>`;
      const libre = !turnos.some((t) => t.tipo === "turno");
      return `<li class="${esHoy ? "es-hoy" : ""}${libre ? " es-libre" : ""}">
        <span class="sem-fecha" aria-hidden="true"><small>${DIAS_SEMANA[i].slice(0, 3)}</small><b>${Number(d.slice(8, 10))}</b></span>
        <span class="sem-dia">${DIAS_SEMANA[i]}${esHoy ? ' <em class="sem-hoy">Hoy</em>' : ""}</span>
        <span class="sem-detalle">${detalle}${libre ? "" : ctBoton(d, data.hoy)}</span></li>`;
    }).join("")}</ul>`;
  } catch { /* si falla, la página sigue sirviendo para lo demás */ }
}

// «17 dic 2026»: la fecha de publicación se lee, no se descifra.
function fechaLargaCorta(iso) {
  const [y, m, d] = String(iso || "").split("-");
  const MES = ["ene", "feb", "mar", "abr", "may", "jun", "jul", "ago", "sep", "oct", "nov", "dic"];
  return d ? `${Number(d)} ${MES[Number(m) - 1]} ${y}` : "";
}

/** «16/12/2026»: ninguna fecha se enseña en crudo (2026-12-16). */
function fechaLarga(iso) {
  const [a, m, d] = String(iso || "").slice(0, 10).split("-");
  return d ? `${d}/${m}/${a}` : "";
}
function fechaCorta(iso) {
  const [, m, d] = String(iso || "").split("-");
  return d ? `${d}/${m}` : "";
}

document.getElementById("semAnt")?.addEventListener("click", () => { CUAD_LUNES = sumaDiasISO(CUAD_LUNES, -7); loadCuadrante(); });
document.getElementById("semSig")?.addEventListener("click", () => { CUAD_LUNES = sumaDiasISO(CUAD_LUNES, 7); loadCuadrante(); });
function sumaDiasISO(iso, n) {
  const d = new Date(iso + "T12:00:00Z");   // mediodía: así ningún cambio de hora mueve el día
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

// ── Mi registro ──────────────────────────────────────────────────────────────
const EV_TXT = { entrada: "Entrada", salida: "Salida", pausa_inicio: "Pausa", pausa_fin: "Vuelta" };
const enHoras = (min) => {
  const n = Math.abs(Math.round(min || 0));
  const h = Math.floor(n / 60), m = n % 60;
  return (min < 0 ? "−" : "") + (h ? `${h} h ${String(m).padStart(2, "0")} min` : `${m} min`);
};

async function loadRegistro() {
  const bloque = document.getElementById("registroBloque");
  const lista = document.getElementById("registroLista");
  if (!bloque || !lista) return;
  try {
    const res = await authFetch("/api/mi-registro");
    const data = await res.json();
    if (!data.ok) { bloque.classList.remove("hidden"); lista.innerHTML = `<p class="mut">${escapeHtml(data.error || "No se ha podido cargar tu registro.")}${data.ref ? ` Si se repite, dale a tu encargado esta referencia: <b>${escapeHtml(data.ref)}</b>.` : ""}</p><button class="btn ghost btn-sm" type="button" id="registroReintentar">Volver a intentarlo</button>`; document.getElementById("registroReintentar")?.addEventListener("click", () => loadRegistro()); return; }
    if (data.sinLocal) return;
    bloque.classList.remove("hidden");
    // Si en su local se hace foto al fichar, lo dice aquí, con el plazo y para qué es.
    if (data.fotoFichaje && !document.getElementById("registroFoto")) {
      const p = document.createElement("p"); p.id = "registroFoto"; p.className = "mut";
      p.textContent = "Al fichar la llegada y la salida se hace una foto, para comprobar que fichas tú. Solo la ven Dirección y RR. HH. y se borra a los 30 días; si fichó otra persona, queda anotado sin la foto. Si quieres ver las tuyas, pídelas a RR. HH.";
      bloque.append(p);
    }
    // Sin fichajes todavía: se dice, y se explica qué hacer si te olvidaste de fichar.
    if (!data.dias.length) { lista.innerHTML = `<p class="mut">Aún no tienes fichajes este periodo. Si te olvidaste de fichar algún día, díselo a tu encargado: lo corrige él en el panel y aquí te sale marcado «a mano».</p>`; return; }

    const resumen = document.getElementById("registroResumen");
    if (resumen) {
      resumen.innerHTML = `
        <div class="card"><small>Del ${escapeHtml(fechaLarga(data.periodo.desde))} al ${escapeHtml(fechaLarga(data.periodo.hasta))}</small>
          <p>${escapeHtml(enHoras(data.totalFichado))} fichados</p></div>
        <div class="card"><small>Validado por la empresa</small>
          <p>${data.totalValidado ? escapeHtml(enHoras(data.totalValidado)) : "Todavía nada"}</p></div>`;
    }

    lista.innerHTML = `<ul class="reg-lista">${data.dias.map((d) => `<li>
      <span class="reg-dia">${fechaCorta(d.dia)}</span>
      <span class="reg-evs">${d.eventos.map((e) => `<span class="${e.anulado ? "anulado" : ""}">
        ${escapeHtml(EV_TXT[e.tipo] || e.tipo)} ${escapeHtml(e.hora)}${e.aMano ? ' <small class="a-mano">a mano</small>' : ""}
        ${e.motivo ? `<small>· ${escapeHtml(e.motivo)}</small>` : ""}</span>`).join("")}</span>
      <span class="reg-tot">${d.minFichado != null ? escapeHtml(enHoras(d.minFichado)) : "—"}</span>
    </li>`).join("")}</ul>`;
  } catch { bloque.classList.remove("hidden"); lista.innerHTML = `<p class="mut">Sin conexión: no se ha podido cargar tu registro.</p>`; }
}

function avisoCsv(texto) {
  const b = document.getElementById("registroCsv"); if (!b) return;
  let p = document.getElementById("registroCsvAviso");
  if (!p) { p = document.createElement("p"); p.id = "registroCsvAviso"; p.className = "mut"; p.setAttribute("role", "alert"); b.after(p); }
  p.textContent = texto;
}
// El CSV va por fetch con el token: un <a href> no lleva la cabecera de sesión.
document.getElementById("registroCsv")?.addEventListener("click", async () => {
  try {
    const res = await authFetch("/api/mi-registro/csv");
    if (!res.ok) { avisoCsv("No se ha podido descargar tu registro. Vuelve a intentarlo en un momento."); return; }
    const nombre = (res.headers.get("content-disposition") || "").match(/filename="([^"]+)"/)?.[1] || "mi-registro.csv";
    const url = URL.createObjectURL(await res.blob());
    const a = document.createElement("a"); a.href = url; a.download = nombre;
    document.body.appendChild(a); a.click(); a.remove(); URL.revokeObjectURL(url);
  } catch { avisoCsv("Sin conexión: no se ha podido descargar tu registro."); }
});

// ── Mi PIN ───────────────────────────────────────────────────────────────────
document.getElementById("pinForm")?.addEventListener("submit", async (e) => {
  e.preventDefault();
  const msg = document.getElementById("pinMsg");
  if (msg) msg.textContent = "Guardando…";
  try {
    const res = await authFetch("/api/mi-pin", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        actual: document.getElementById("pinActual").value,
        pin: document.getElementById("pinNuevo").value,
      }),
    });
    const data = await res.json();
    if (msg) msg.textContent = data.ok ? "PIN cambiado ✅" : (data.error || "No se pudo cambiar");
    if (data.ok) { document.getElementById("pinForm").reset(); loadPerfil(); }
  } catch { if (msg) msg.textContent = "Error de conexión"; }
});

// ── Comunicados ──────────────────────────────────────────────────────────────
async function loadAnnouncements() {
  const list = document.getElementById("annList");
  if (!list) return;
  list.innerHTML = `<div class="card">Cargando comunicados...</div>`;
  try {
    const res = await authFetch("/api/announcements?rol=trabajadores");
    const data = await res.json();
    if (!data.ok) {
      list.innerHTML = `<div class="card">No se pudieron cargar los comunicados.</div>`;
      return;
    }
    if (data.data.length === 0) {
      list.innerHTML = `<div class="card">Sin comunicados.</div>`;
      return;
    }
    list.innerHTML = data.data
      .map((a) => `<div class="card"><small>${escapeHtml(a.local)} · ${escapeHtml((a.creado_en || "").slice(0, 10))}</small><p>${escapeHtml(a.mensaje)}</p>${a.leido ? "<small>Lectura confirmada</small>" : `<button type="button" class="btn" data-ann-read="${a.id}">He leído este comunicado</button>`}</div>`)
      .join("");
  } catch (err) {
    list.innerHTML = `<div class="card">Error de conexión al cargar comunicados.</div>`;
  }
}

// ── Mis ausencias ────────────────────────────────────────────────────────────
// Pedir unas vacaciones y ver si te las han dado. Hasta ahora esto era un WhatsApp que se
// perdía en el grupo y una respuesta que nadie recordaba haber dado.
const AUS_ESTADO_CLASE = { pendiente: "pend", aprobada: "ok", rechazada: "no", cancelada: "can" };

async function loadAusencias() {
  const bloque = document.getElementById("ausenciasBloque");
  const lista = document.getElementById("ausLista");
  if (!bloque || !lista) return;
  let data, cont = null;
  try {
    const [res, rc] = await Promise.all([authFetch("/api/mis-ausencias"), authFetch("/api/mis-ausencias/contadores").catch(() => null)]);
    data = await res.json();
    if (rc && rc.ok) cont = (await rc.json().catch(() => null))?.data || null; else cont = "error";
    if (!data.ok) { lista.innerHTML = `<p class="mut">${escapeHtml(data.error || "No se han podido cargar tus ausencias. Vuelve a abrir la app en un momento.")}</p>`; bloque.classList.remove("hidden"); return; }
  } catch { lista.innerHTML = `<p class="mut">Sin conexión: no se han podido cargar tus ausencias.</p>`; bloque.classList.remove("hidden"); return; }
  bloque.classList.remove("hidden");
  AUS_DATOS = data.data || [];
  // En la oficina solo cuentan los días que trabaja (contrato); en los locales, todos.
  AUS_DIAS_TRAB = cont && cont !== "error" && cont.unidad === "laborables" && Array.isArray(cont.diasTrabajo) ? cont.diasTrabajo : null;
  AUS_FESTIVOS = new Set(AUS_DIAS_TRAB && Array.isArray(cont.festivos) ? cont.festivos : []);
  document.getElementById("vacLeyNc")?.classList.toggle("hidden", !AUS_DIAS_TRAB || AUS_DIAS_TRAB.length >= 7);
  pintarContadores(cont);
  pintarCalVac();

  // El selector de tipo lo manda el servidor: la baja médica NO está, y no puede estarlo.
  const sel = document.getElementById("ausTipo");
  if (sel && !sel.options.length) {
    sel.innerHTML = (data.tipos || []).map((t) => `<option value="${escapeHtml(t.valor)}">${escapeHtml(t.etiqueta)}</option>`).join("");
  }

  if (!data.data.length) {
    lista.innerHTML = `<p class="mut">Todavía no has pedido vacaciones. Cuando lo hagas, aparecerán aquí con su estado.</p>`;
    return;
  }
  lista.innerHTML = `<ul class="aus-lista">${data.data.map((a) => `<li class="aus ${AUS_ESTADO_CLASE[a.estado] || ""}">
      <div class="aus-cab">
        <b>${escapeHtml(a.etiquetaTipo)}</b>
        <span class="aus-estado">${escapeHtml(a.etiquetaEstado)}</span>
      </div>
      <div class="aus-fechas">${escapeHtml(rangoCorto(a.desde, a.hasta))}</div>
      ${a.comentario ? `<div class="aus-nota">«${escapeHtml(a.comentario)}»</div>` : ""}
      ${a.respuesta ? `<div class="aus-resp">Respuesta: ${escapeHtml(a.respuesta)}</div>` : ""}
      ${a.puedeCancelar ? `<button class="btn ghost btn-sm" type="button" data-aus-cancelar="${a.id}">Cancelar solicitud</button>` : ""}
    </li>`).join("")}</ul>`;
}

// Mis días: lo que me toca, lo que he disfrutado y lo que me queda. Es el mismo cálculo que ve
// Dirección (no hay dos cifras distintas para la misma persona).
function pintarContadores(c) {
  let caja = document.getElementById("ausContadores");
  if (!caja) {
    caja = document.createElement("div"); caja.id = "ausContadores"; caja.className = "aus-cont";
    document.getElementById("ausLista")?.before(caja);
  }
  if (c === "error" || !c || c.antesDelControl) pintarResumenVac(null);
  if (c === "error") { caja.innerHTML = `<p class="mut" style="margin:0">No se han podido cargar tus días de vacaciones. Vuelve a abrir esta pantalla en un momento; si sigue igual, díselo a tu encargado.</p>`; return; }
  if (!c || c.antesDelControl) { caja.innerHTML = ""; return; }
  const n = (x) => String(x).replace(".", ",");
  const fila = (t, titulo) => {
    const x = c[t]; if (!x) return "";
    const total = x.derecho + x.arrastre + x.ajustes;
    // La barra: lo disfrutado, lo pedido sin aprobar y lo que queda libre, de un vistazo.
    const pct = (v) => total > 0 ? Math.max(0, Math.min(100, (v / total) * 100)) : 0;
    const usados = Math.max(0, total - x.quedan - (x.pendientes || 0));
    return `<div class="aus-cont-fila"><span>${titulo}</span><b>${n(x.quedan)}<small> días</small></b><small>te quedan de ${n(total)}${x.pendientes ? ` · ${n(x.pendientes)} pendientes de aprobar` : ""}</small></div>
      <div class="aus-barra" role="img" aria-label="${n(usados)} disfrutados, ${n(x.pendientes || 0)} pendientes y ${n(x.quedan)} libres de ${n(total)}">
        <i class="usados" style="width:${pct(usados)}%"></i><i class="pend" style="width:${pct(x.pendientes || 0)}%"></i></div>
      <div class="aus-leyenda"><span><i class="usados"></i>Disfrutados ${n(usados)}</span>${x.pendientes ? `<span><i class="pend"></i>Pendientes ${n(x.pendientes)}</span>` : ""}<span><i></i>Te quedan ${n(x.quedan)}</span></div>`;
  };
  pintarResumenVac(c);
  caja.innerHTML = `<p class="mut" style="margin:0 0 6px">Tus días en ${escapeHtml(String(c.anio))} (${c.unidad === "laborables" ? "días laborables" : "días naturales"}${c.proporcional ? ", parte proporcional" : ""})</p>
    ${fila("vacaciones", "Vacaciones")}
    ${explicacionVac(c)}
    ${c.vacaciones && c.vacaciones.arrastre ? `<p class="mut" style="margin:6px 0 0">Incluye ${n(c.vacaciones.arrastre)} día(s) que te sobraron el año anterior.</p>` : ""}`;
}

/** Por qué le tocan esos días, en una frase. */
function explicacionVac(c) {
  const n = (x) => String(x).replace(".", ",");
  if (!c.vacaciones) return "";
  if (c.unidad !== "laborables") {
    return `<p class="aus-explica">En los locales son <b>${n(c.base || 30)} días naturales</b> al año para todos, trabajes las horas que trabajes${c.proporcional ? ", en proporción a los días que estás de alta este año" : ""}.</p>`;
  }
  const dias = Array.isArray(c.diasTrabajo) ? c.diasTrabajo : [1, 2, 3, 4, 5];
  const lista = dias.map((d) => DIAS_NOMBRE[d]);
  const texto = lista.length > 1 ? lista.slice(0, -1).join(", ") + " y " + lista[lista.length - 1] : lista[0];
  const base = c.base || 22;
  const cuenta = dias.length === 5 ? `${base} días laborables al año` : `${base} × ${dias.length} ÷ 5 = ${n(Math.round(base * dias.length / 5 * 10) / 10)}, redondeado a ${n(Math.ceil(base * dias.length / 5 * 2) / 2)}`;
  return `<p class="aus-explica">Trabajas <b>${dias.length} día${dias.length > 1 ? "s" : ""} a la semana</b> (${texto}): te corresponden ${cuenta}${c.proporcional && dias.length === 5 ? ", en proporción a tu alta este año" : ""}. Solo te gastan los días que trabajas; los demás salen en el calendario como «no cuenta».</p>`;
}

/** «24–27 de agosto» o «14 de septiembre» si es un solo día. */
function rangoCorto(desde, hasta) {
  const M = ["enero", "febrero", "marzo", "abril", "mayo", "junio", "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre"];
  const [, m1, d1] = String(desde).split("-");
  const [, m2, d2] = String(hasta).split("-");
  if (desde === hasta) return `${Number(d1)} de ${M[Number(m1) - 1]}`;
  if (m1 === m2) return `${Number(d1)}–${Number(d2)} de ${M[Number(m1) - 1]}`;
  return `${Number(d1)} de ${M[Number(m1) - 1]} – ${Number(d2)} de ${M[Number(m2) - 1]}`;
}

// Al elegir «Día libre (bolsa de horas)» se dice cuánto vale un día y cuánto tiene.
document.getElementById("ausTipo")?.addEventListener("change", () => {
  const nota = document.getElementById("ausTipoNota");
  if (!nota) return;
  const esLibre = document.getElementById("ausTipo").value === "compensacion";
  nota.classList.toggle("hidden", !esLibre);
  if (esLibre) nota.textContent = MI_BOLSA && MI_BOLSA.contrato
    ? `Cada día libre gasta ${enHoras(MI_BOLSA.contrato.jornada_media)} de tu bolsa. Ahora tienes ${signo(MI_BOLSA.saldo)}.`
    : "Se paga con horas de tu bolsa.";
});

// ── Pedir vacaciones tocando los días, como en el panel ──────────────────────
// Un mes a la vista. Se tocan días (y se vuelven a tocar para quitarlos). Los días seguidos
// forman un bloque y cada bloque es una solicitud. Lo ya pedido o aprobado sale marcado y no
// se puede volver a pedir; lo pasado, apagado.
let AUS_DATOS = [], AUS_SEL = new Set(), AUS_MES = "";
const MESES_L = ["enero", "febrero", "marzo", "abril", "mayo", "junio", "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre"];
const hoyMadrid = () => new Date().toLocaleDateString("sv-SE", { timeZone: "Europe/Madrid" });
const mesMas = (ym, n) => { const [y, m] = ym.split("-").map(Number); const d = new Date(Date.UTC(y, m - 1 + n, 1, 12)); return d.toISOString().slice(0, 7); };
let AUS_DIAS_TRAB = null;   // [1,2,4,5] = trabaja L-M-J-V; null = cuentan todos los días
const DIAS_NOMBRE = ["domingo", "lunes", "martes", "miércoles", "jueves", "viernes", "sábado"];
/** ¿Gasta vacaciones ese día? Solo los que trabaja, si su contrato los dice. */
let AUS_FESTIVOS = new Set(); // en la oficina, los festivos generales no gastan vacaciones
function cuentaDiaVac(iso) {
  if (!AUS_DIAS_TRAB) return true;
  if (AUS_FESTIVOS.has(iso)) return false;
  return AUS_DIAS_TRAB.includes(new Date(iso + "T12:00:00Z").getUTCDay());
}
function estadoDiaVac(dia) {
  const a = AUS_DATOS.find((x) => (x.estado === "aprobada" || x.estado === "pendiente") && x.desde <= dia && x.hasta >= dia);
  return a ? a.estado : "";
}
// [["2027-05-03","2027-05-07"], ["2027-05-12","2027-05-12"]]
function bloquesVac() {
  const dias = [...AUS_SEL].sort(), out = [];
  for (const d of dias) {
    const u = out[out.length - 1];
    if (u && sumaDiasISO(u[1], 1) === d) u[1] = d; else out.push([d, d]);
  }
  return out;
}
function pintarCalVac() {
  const caja = document.getElementById("ausCal"); if (!caja) return;
  const hoy = hoyMadrid(), primerMes = hoy.slice(0, 7);
  if (!AUS_MES || AUS_MES < primerMes) AUS_MES = primerMes;
  const [y, m] = AUS_MES.split("-").map(Number);
  const primero = new Date(Date.UTC(y, m - 1, 1, 12)), diasMes = new Date(Date.UTC(y, m, 0, 12)).getUTCDate();
  const hueco = (primero.getUTCDay() + 6) % 7;
  let celdas = "";
  for (let i = 0; i < hueco; i++) celdas += `<span class="vc-vacio"></span>`;
  for (let d = 1; d <= diasMes; d++) {
    const iso = `${AUS_MES}-${String(d).padStart(2, "0")}`, est = estadoDiaVac(iso), pasado = iso < hoy, nc = !cuentaDiaVac(iso);
    const cls = ["vc-dia", pasado ? "pasado" : "", est === "aprobada" ? "ok" : est === "pendiente" ? "pend" : "", AUS_SEL.has(iso) ? "sel" : "", iso === hoy ? "hoy" : "", nc ? "nocuenta" : ""].filter(Boolean).join(" ");
    const etiqueta = `${d} de ${MESES_L[m - 1]}${est === "aprobada" ? ", ya aprobado" : est === "pendiente" ? ", ya pedido" : ""}${nc ? ", no trabajas: no cuenta" : ""}`;
    celdas += `<button type="button" class="${cls}" data-vdia="${iso}" aria-pressed="${AUS_SEL.has(iso)}" aria-label="${etiqueta}" ${pasado || est ? "disabled" : ""}>${d}${nc && !pasado ? `<small>no cuenta</small>` : ""}</button>`;
  }
  caja.innerHTML = `<div class="vc-cab">
      <button type="button" class="vc-nav" data-vmes="-1" aria-label="Mes anterior" ${AUS_MES <= primerMes ? "disabled" : ""}>‹</button>
      <b>${MESES_L[m - 1].charAt(0).toUpperCase() + MESES_L[m - 1].slice(1)} ${y}</b>
      <button type="button" class="vc-nav" data-vmes="1" aria-label="Mes siguiente" ${AUS_MES >= mesMas(primerMes, 17) ? "disabled" : ""}>›</button></div>
    <div class="vc-sem">${["L", "M", "X", "J", "V", "S", "D"].map((x) => `<span>${x}</span>`).join("")}</div>
    <div class="vc-grid">${celdas}</div>`;
  const sel = document.getElementById("ausSel");
  if (sel) {
    const b = bloquesVac(), n = AUS_SEL.size, cuentan = [...AUS_SEL].filter(cuentaDiaVac).length;
    sel.innerHTML = n
      ? `<b>${n} día${n > 1 ? "s" : ""}</b>: ${b.map(([d, h]) => escapeHtml(rangoCorto(d, h))).join(", ")}${cuentan !== n ? ` · <b>te gastan ${cuentan}</b>` : ""}${b.length > 1 ? ` <small>(irán ${b.length} solicitudes, una por cada tramo)</small>` : ""}`
      : "Todavía no has elegido ningún día.";
  }
}
document.getElementById("ausCal")?.addEventListener("click", (e) => {
  const nav = e.target.closest("[data-vmes]");
  if (nav && !nav.disabled) { AUS_MES = mesMas(AUS_MES, Number(nav.dataset.vmes)); return pintarCalVac(); }
  const b = e.target.closest("[data-vdia]");
  if (!b || b.disabled) return;
  const d = b.dataset.vdia;
  if (AUS_SEL.has(d)) AUS_SEL.delete(d); else AUS_SEL.add(d);
  const msg = document.getElementById("ausMsg"); if (msg) msg.textContent = "";
  pintarCalVac();
});

document.getElementById("ausNueva")?.addEventListener("click", () => {
  document.getElementById("ausForm")?.classList.remove("hidden");
  document.getElementById("ausNueva")?.classList.add("hidden");
  pintarCalVac();
});
document.getElementById("ausCancelar")?.addEventListener("click", () => {
  document.getElementById("ausForm")?.classList.add("hidden");
  document.getElementById("ausNueva")?.classList.remove("hidden");
  AUS_SEL.clear(); AUS_MES = ""; pintarCalVac();
  const msg = document.getElementById("ausMsg"); if (msg) msg.textContent = "";
});

document.getElementById("ausForm")?.addEventListener("submit", async (e) => {
  e.preventDefault();
  const msg = document.getElementById("ausMsg");
  const bloques = bloquesVac();
  if (!bloques.length) { if (msg) msg.textContent = "Toca en el calendario los días que quieres pedir."; return; }
  const boton = e.target.querySelector('button[type="submit"]'); if (boton) boton.disabled = true;
  if (msg) msg.textContent = "Enviando…";
  const tipo = document.getElementById("ausTipo").value, comentario = document.getElementById("ausComentario").value;
  const fallos = [];
  try {
    // Una solicitud por tramo, una detrás de otra: si alguna falla, las demás ya quedan pedidas
    // y se dice cuál no.
    for (const [desde, hasta] of bloques) {
      const res = await authFetch("/api/mis-ausencias", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ tipo, desde, hasta, comentario }),
      });
      const data = await res.json().catch(() => ({}));
      if (data.ok) { for (let d = desde; d <= hasta; d = sumaDiasISO(d, 1)) AUS_SEL.delete(d); }
      else fallos.push(`${rangoCorto(desde, hasta)}: ${data.error || "no se pudo enviar"}`);
    }
  } catch { fallos.push("Error de conexión"); }
  if (boton) boton.disabled = false;
  const enviadas = bloques.length - fallos.length;
  if (fallos.length) {
    if (msg) msg.textContent = (enviadas ? `Enviadas ${enviadas}. ` : "") + "No se han enviado: " + fallos.join(" · ");
    loadAusencias();
    return;
  }
  document.getElementById("ausForm").reset();
  document.getElementById("ausCancelar").click();
  const aviso = document.getElementById("ausAviso");
  if (aviso) aviso.textContent = enviadas > 1 ? `${enviadas} solicitudes enviadas. Dirección las revisará; aquí verás si te las aprueban.` : "Solicitud enviada. Dirección la revisará; aquí verás si te la aprueban.";
  loadAusencias();
});

document.getElementById("ausLista")?.addEventListener("click", async (e) => {
  const b = e.target.closest("[data-aus-cancelar]");
  if (!b) return;
  // Confirmación en dos toques, sin ventana del navegador: el primero pide «toca otra vez».
  if (b.dataset.seguro !== "1") {
    b.dataset.seguro = "1"; const t = b.textContent; b.textContent = "Toca otra vez para cancelarla";
    setTimeout(() => { if (b.isConnected) { b.dataset.seguro = ""; b.textContent = t; } }, 4000);
    return;
  }
  try {
    const res = await authFetch(`/api/mis-ausencias/${b.getAttribute("data-aus-cancelar")}/cancelar`, { method: "POST" });
    const data = await res.json();
    const aviso = document.getElementById("ausAviso");
    if (aviso) aviso.textContent = data.ok ? (data.mensaje || "Cancelada.") : (data.error || "No se pudo cancelar");
    loadAusencias();
  } catch { /* sin conexión: se reintenta al recargar */ }
});

// ── Mi disponibilidad ────────────────────────────────────────────────────────
// Siete filas, tres opciones y una franja opcional. Se rellena con el móvil en la mano, así
// que va apilado y con botones grandes: nada de tabla de siete columnas.
const DIAS_DISP = ["Lunes", "Martes", "Miércoles", "Jueves", "Viernes", "Sábado", "Domingo"];
const PREFS = [["disponible", "Disponible"], ["prefiere", "Prefiero no"], ["no_disponible", "No puedo"]];

async function loadDisponibilidad() {
  const bloque = document.getElementById("dispBloque");
  const caja = document.getElementById("dispDias");
  if (!bloque || !caja) return;
  let data;
  try {
    const res = await authFetch("/api/mi-disponibilidad");
    data = await res.json();
    if (!data.ok) return;
  } catch { return; }
  bloque.classList.remove("hidden");

  // Solo se guardan `prefiere` y `no_disponible`: lo que no está es que se puede.
  const porDow = new Map((data.data || []).map((f) => [Number(f.dow), f]));
  caja.innerHTML = DIAS_DISP.map((nombre, dow) => {
    const f = porDow.get(dow);
    const pref = f ? f.preferencia : "disponible";
    const todoElDia = !f || (Number(f.inicio_min) === 0 && Number(f.fin_min) >= 1560);
    return `<div class="disp-dia" data-dow="${dow}">
      <div class="disp-nombre">${escapeHtml(nombre)}${f && f.origen === "administrativo"
        ? ` <small class="disp-admin">lo cambió ${escapeHtml(f.autor || "administración")}</small>` : ""}</div>
      <div class="disp-opts">${PREFS.map(([v, t]) => `<label class="disp-opt ${pref === v ? "on" : ""}">
        <input type="radio" name="disp-${dow}" value="${v}" ${pref === v ? "checked" : ""}> ${escapeHtml(t)}</label>`).join("")}</div>
      <div class="disp-franja ${pref === "disponible" ? "hidden" : ""}">
        <label class="disp-todo"><input type="checkbox" class="disp-todoeldia" ${todoElDia ? "checked" : ""}> Todo el día</label>
        <span class="disp-horas ${todoElDia ? "hidden" : ""}">
          de <input type="time" class="disp-ini" value="${escapeHtml(minAHora(f ? f.inicio_min : 0))}">
          a <input type="time" class="disp-fin" value="${escapeHtml(minAHora(f ? f.fin_min : 1440))}">
        </span>
      </div>
    </div>`;
  }).join("");
}

const minAHora = (min) => {
  const b = ((Math.round(Number(min) || 0) % 1440) + 1440) % 1440;
  return `${String(Math.floor(b / 60)).padStart(2, "0")}:${String(b % 60).padStart(2, "0")}`;
};
const horaAMinutos = (v) => { const m = /^(\d{1,2}):(\d{2})$/.exec(String(v || "")); return m ? Number(m[1]) * 60 + Number(m[2]) : null; };

document.getElementById("dispDias")?.addEventListener("change", (e) => {
  const dia = e.target.closest(".disp-dia");
  if (!dia) return;
  if (e.target.type === "radio") {
    dia.querySelectorAll(".disp-opt").forEach((l) => l.classList.toggle("on", l.contains(e.target)));
    // «Disponible» no tiene franja que elegir: no hay nada que acotar.
    dia.querySelector(".disp-franja").classList.toggle("hidden", e.target.value === "disponible");
  }
  if (e.target.classList.contains("disp-todoeldia")) {
    dia.querySelector(".disp-horas").classList.toggle("hidden", e.target.checked);
  }
});

document.getElementById("dispGuardar")?.addEventListener("click", async () => {
  const msg = document.getElementById("dispMsg");
  const franjas = [];
  for (const dia of document.querySelectorAll(".disp-dia")) {
    const pref = dia.querySelector('input[type="radio"]:checked')?.value;
    if (!pref || pref === "disponible") continue;
    const todo = dia.querySelector(".disp-todoeldia").checked;
    // Hasta 26:00 en minutos absolutos: la noche que acaba de madrugada sigue siendo del día.
    const ini = todo ? 0 : (horaAMinutos(dia.querySelector(".disp-ini").value) ?? 0);
    // Igual que en el cuadrante: un `<input type="time">` no sabe decir «24:00», así que
    // «hasta medianoche» llega como 00:00. Si el fin no es posterior al inicio, es que
    // cruza el día, y son los minutos del día siguiente.
    //
    // EL CALLEJÓN QUE ESTO CIERRA: Carlos declaraba «no puedo de 16:00 a 24:00» el viernes,
    // se guardaba bien (1440), y al volver a entrar el campo mostraba 00:00. La siguiente
    // vez que pulsara Guardar —aunque solo viniera a cambiar el miércoles— el sistema le
    // paraba con un error sobre el viernes, y no había forma de arreglarlo desde la
    // pantalla porque «24:00» no se puede escribir.
    const finBruto = todo ? 1560 : (horaAMinutos(dia.querySelector(".disp-fin").value) ?? 1440);
    const fin = todo ? finBruto : (finBruto <= ini ? finBruto + 1440 : finBruto);
    if (fin <= ini) { if (msg) msg.textContent = `En ${DIAS_DISP[Number(dia.getAttribute("data-dow"))]}, la hora de fin tiene que ser posterior a la de inicio.`; return; }
    franjas.push({ dow: Number(dia.getAttribute("data-dow")), preferencia: pref, inicio_min: ini, fin_min: fin });
  }
  if (msg) msg.textContent = "Guardando…";
  try {
    const res = await authFetch("/api/mi-disponibilidad", {
      method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ franjas }),
    });
    const data = await res.json();
    if (msg) msg.textContent = data.ok ? (data.mensaje || "Guardada ✅") : (data.error || "No se pudo guardar");
  } catch { if (msg) msg.textContent = "Error de conexión"; }
});

// ── Los cambios de mi horario ────────────────────────────────────────────────
// Publicar una versión nueva ya dejaba constancia de todo. Lo que faltaba era que la persona a
// la que le mueven el turno del jueves se entere sin tener que comparar dos PDF del grupo.
//
// «Entendido» no aprueba nada: el horario es oficial desde que se publica. Solo deja escrito
// que lo vio.
const DIAS_SEM = ["domingo", "lunes", "martes", "miércoles", "jueves", "viernes", "sábado"];
const CAMBIO_TITULO = { anadido: "Nuevo turno", quitado: "Turno quitado", modificado: "Cambia el horario" };

/** 1470 → «00:30». Medianoche COMO FINAL se escribe 24:00: «16:00–00:00» se lee como cero. */
function horaTramo(min, esFin) {
  const n = Math.round(Number(min) || 0);
  if (esFin && n > 0 && n % 1440 === 0) return "24:00";
  const b = ((n % 1440) + 1440) % 1440;
  return `${String(Math.floor(b / 60)).padStart(2, "0")}:${String(b % 60).padStart(2, "0")}`;
}
const tramosTexto = (ts) => (ts || []).length
  ? ts.map((t) => `${horaTramo(t.inicio_min)}–${t.fin_abierto ? "cierre" : horaTramo(t.fin_min, true)}`).join(" · ")
  : "Sin turno";

/** «jueves 20 de agosto» a partir de un ISO, sin objetos Date que se muevan con el huso. */
function diaLargo(iso) {
  const M = ["enero", "febrero", "marzo", "abril", "mayo", "junio", "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre"];
  const [y, m, d] = String(iso).split("-").map(Number);
  const dow = new Date(Date.UTC(y, m - 1, d)).getUTCDay();
  return `${DIAS_SEM[dow]} ${d} de ${M[m - 1]}`;
}
function cuandoCorto(iso) {
  const f = String(iso || "").slice(0, 10), h = String(iso || "").slice(11, 16);
  return f ? `${diaLargo(f)}${h ? ` a las ${h}` : ""}` : "";
}

let CAMBIOS_PENDIENTES = [];

async function loadCambios() {
  const bloque = document.getElementById("cambiosBloque");
  const lista = document.getElementById("cambiosLista");
  if (!bloque || !lista) return;
  let data;
  try {
    const res = await authFetch("/api/mi-horario/cambios");
    data = await res.json();
    if (!data.ok) return;
  } catch { return; }

  CAMBIOS_PENDIENTES = data.pendientes || [];
  if (!CAMBIOS_PENDIENTES.length) { bloque.classList.add("hidden"); return; }
  bloque.classList.remove("hidden");

  // Manda EL ÚLTIMO: es el que dice cómo queda su horario ahora. Los anteriores sin confirmar
  // se enseñan detrás, sin esconderlos y sin darlos por vistos, porque nunca lo estuvieron.
  const [ultimo, ...anteriores] = CAMBIOS_PENDIENTES;
  const sub = document.getElementById("cambiosSub");
  if (sub) {
    sub.textContent = anteriores.length
      ? `Tu horario ha cambiado ${CAMBIOS_PENDIENTES.length} veces desde la última vez que lo confirmaste. Abajo tienes el cambio más reciente y, detrás, los anteriores.`
      : `Publicado el ${cuandoCorto(ultimo.publicadoEn)}.`;
  }

  const dia = (d) => `<li class="cmb-dia">
      <div class="cmb-dia-cab"><b>${escapeHtml(diaLargo(d.dia))}</b>
        <span class="cmb-tipo ${escapeHtml(d.tipo)}">${escapeHtml(CAMBIO_TITULO[d.tipo] || d.tipo)}</span></div>
      <div class="cmb-comp">
        <div><small>Antes</small><span>${escapeHtml(tramosTexto(d.antes))}</span></div>
        <div><small>Ahora</small><b>${escapeHtml(tramosTexto(d.ahora))}</b></div>
      </div>
    </li>`;
  const grupo = (c, viejo) => `<div class="cmb ${viejo ? "cmb-viejo" : ""}">
      ${viejo ? `<div class="cmb-cab">Cambio anterior que no llegaste a ver · ${escapeHtml(cuandoCorto(c.publicadoEn))}</div>` : ""}
      <ul class="cmb-dias">${c.dias.map(dia).join("")}</ul>
    </div>`;

  lista.innerHTML = grupo(ultimo, false) + anteriores.map((c) => grupo(c, true)).join("");
  const btn = document.getElementById("cambiosOk");
  if (btn) btn.textContent = CAMBIOS_PENDIENTES.length > 1 ? `Entendido (${CAMBIOS_PENDIENTES.length} avisos)` : "Entendido";
}

document.getElementById("cambiosOk")?.addEventListener("click", async () => {
  const msg = document.getElementById("cambiosMsg");
  const btn = document.getElementById("cambiosOk");
  if (btn) btn.disabled = true;
  if (msg) msg.textContent = "Guardando…";
  // Cada aviso se confirma por separado, aunque el botón sea uno: así queda escrito qué vio y
  // cuándo de CADA publicación. Si mientras tanto ha llegado otro, ese se queda pendiente.
  let fallos = 0;
  for (const c of CAMBIOS_PENDIENTES) {
    try {
      const res = await authFetch(`/api/mi-horario/cambios/${c.id}/entendido`, { method: "POST" });
      const d = await res.json();
      if (!d.ok) fallos++;
    } catch { fallos++; }
  }
  if (btn) btn.disabled = false;
  if (msg) msg.textContent = fallos ? "Alguno no se pudo registrar. Vuelve a intentarlo." : "";
  loadCambios();
  loadCuadrante();
});

document.addEventListener("click", async e => {
  const btn=e.target.closest('[data-ann-read]');if(!btn)return;btn.disabled=true;
  try {const r=await authFetch('/api/announcements/'+btn.dataset.annRead+'/leido',{method:'POST'});const j=await r.json();if(!j.ok)throw new Error(j.error);loadAnnouncements();}
  catch {btn.disabled=false;btn.textContent='No se guardó. Reintentar confirmación';}
});


// ══ Pestañas ══════════════════════════════════════════════════════════════════
// La pestaña va en la dirección (#horario) para que «atrás» del móvil funcione y para poder
// mandar un enlace directo a una pestaña.
const PESTANAS = ["inicio", "horario", "vacaciones", "bolsa", "yo"];
// Cada pestaña con su color (mi-app.css, `body[data-tab]`), su icono y una línea que dice qué
// estás viendo. En Inicio, el saludo.
const MI_SALUDO = { nombre: "", iniciales: "", sub: "" };
const CAB_PESTANA = {
  horario: ["Mi horario", "Tus turnos publicados, semana a semana", '<rect x="3.5" y="5" width="17" height="15" rx="2"/><path d="M3.5 10h17M8 3v4M16 3v4"/>'],
  vacaciones: ["Mis vacaciones", "Los días que te quedan y lo que has pedido", '<path d="M12 3a8 8 0 0 1 8 8H4a8 8 0 0 1 8-8zM12 11v9M9 20h6"/>'],
  bolsa: ["Bolsa de horas", "Lo que llevas de más o de menos frente a tu contrato", '<circle cx="12" cy="12" r="8.5"/><path d="M12 7v5l3.5 2"/>'],
  yo: ["Yo", "Tus documentos, comunicados y datos", '<circle cx="12" cy="8.5" r="4"/><path d="M4.5 20a7.5 7.5 0 0 1 15 0"/>'],
};
let PESTANA_ACTUAL = "inicio";
function pintarCabecera() {
  const tab = PESTANA_ACTUAL, h = document.getElementById("miNombre"), p = document.getElementById("miSub"), ico = document.getElementById("appCabIco");
  if (!h || !p || !ico) return;
  if (tab === "inicio") {
    h.textContent = MI_SALUDO.nombre ? `Hola, ${MI_SALUDO.nombre}` : "Hola";
    p.textContent = MI_SALUDO.sub;
    ico.className = "app-cab-ico es-avatar"; ico.textContent = MI_SALUDO.iniciales || "·";
    return;
  }
  const [titulo, sub, svg] = CAB_PESTANA[tab];
  h.textContent = titulo; p.textContent = sub;
  ico.className = "app-cab-ico"; ico.innerHTML = `<svg viewBox="0 0 24 24">${svg}</svg>`;
}
function irA(tab, { sinHistoria = false } = {}) {
  if (!PESTANAS.includes(tab)) tab = "inicio";
  PESTANA_ACTUAL = tab;
  document.body.dataset.tab = tab;
  pintarCabecera();
  document.querySelectorAll(".tab-panel").forEach((p) => { p.hidden = p.dataset.panel !== tab; });
  document.querySelectorAll("#tabbar [data-tab]").forEach((b) => {
    if (b.dataset.tab === tab) b.setAttribute("aria-current", "page"); else b.removeAttribute("aria-current");
  });
  if (!sinHistoria && location.hash !== "#" + tab) history.pushState(null, "", tab === "inicio" ? location.pathname : "#" + tab);
  window.scrollTo(0, 0);
}
function iniciarPestanas() {
  document.getElementById("tabbar")?.addEventListener("click", (e) => {
    const b = e.target.closest("[data-tab]"); if (b) irA(b.dataset.tab);
  });
  document.addEventListener("click", (e) => {
    const b = e.target.closest("[data-ir]"); if (b) { e.preventDefault(); irA(b.dataset.ir); }
  });
  window.addEventListener("popstate", () => irA(location.hash.slice(1) || "inicio", { sinHistoria: true }));
  irA(location.hash.slice(1) || "inicio", { sinHistoria: true });
}
function marca(id, n) {
  const el = document.getElementById(id); if (!el) return;
  el.textContent = n > 9 ? "9+" : String(n || ""); el.classList.toggle("si", n > 0);
}
// «+23 h», «+5 h 25 min», «−40 min»: corto, para que quepa en una tarjeta del móvil.
const horasCortas = (min) => {
  const n = Math.abs(Math.round(min || 0)), h = Math.floor(n / 60), m = n % 60;
  return (min < 0 ? "−" : min > 0 ? "+" : "") + (h ? `${h} h${m ? ` ${m} min` : ""}` : `${m} min`);
};
const signo = horasCortas;

// ══ Inicio ════════════════════════════════════════════════════════════════════
const MESES_C = ["ene", "feb", "mar", "abr", "may", "jun", "jul", "ago", "sep", "oct", "nov", "dic"];
function diaHumano(iso, hoy) {
  if (iso === hoy) return "Hoy";
  if (iso === sumaDiasISO(hoy, 1)) return "Mañana";
  const d = new Date(iso + "T12:00:00Z");
  return `${DIAS_SEMANA[(d.getUTCDay() + 6) % 7]} ${d.getUTCDate()} ${MESES_C[d.getUTCMonth()]}`;
}
function pintarRes(id, valor, sub, clase = "") {
  const el = document.getElementById(id); if (!el) return;
  el.querySelector("b").textContent = valor; el.querySelector("b").className = clase;
  el.querySelector("span").textContent = sub;
}

// El próximo turno: lo que queda de esta semana y, si no hay nada, la siguiente.
async function loadResumenTurno() {
  try {
    const sem = async (lunes) => (await (await authFetch("/api/mi-cuadrante" + (lunes ? "?lunes=" + lunes : ""))).json());
    const a = await sem("");
    if (!a.ok || a.sinLocal) return pintarRes("resTurno", "Sin local asignado", "Cuando lo tengas, verás aquí tu próximo turno.");
    const proximos = (x) => (x.publicado ? x.turnos : []).filter((t) => t.tipo === "turno" && t.dia >= a.hoy).sort((p, q) => (p.dia + p.inicio < q.dia + q.inicio ? -1 : 1));
    let lista = proximos(a);
    if (!lista.length) { const b = await sem(sumaDiasISO(a.lunes, 7)); if (b.ok) lista = proximos(b); }
    if (!lista.length) return pintarRes("resTurno", "Sin turnos publicados", "Cuando se publique tu horario lo verás aquí.");
    const dia = lista[0].dia, delDia = lista.filter((t) => t.dia === dia);
    pintarRes("resTurno", diaHumano(dia, a.hoy),
      delDia.map((t) => `${t.inicio}–${t.finAbierto ? "cierre" : t.fin}`).join(" y ") + (delDia[0].area ? ` · ${delDia[0].area}` : ""));
  } catch { pintarRes("resTurno", "—", "Sin conexión"); }
}

function pintarResumenVac(c) {
  if (!c || !c.vacaciones) return pintarRes("resVac", "—", "Sin datos todavía");
  pintarRes("resVac", `${String(c.vacaciones.quedan).replace(".", ",")} días`, `te quedan en ${c.anio}`);
}

// Lo que pide hacer algo: documentos por firmar y comunicados sin leer. Lo demás, en su pestaña.
async function loadAvisosInicio() {
  const caja = document.getElementById("inicioAvisos"); if (!caja) return;
  const avisos = [];
  let docs = 0, ann = 0;
  try { const j = await (await authFetch("/api/mis-documentos")).json(); docs = (j.data || []).filter((d) => d.estado === "pendiente").length; } catch { /* sin datos */ }
  try { const j = await (await authFetch("/api/announcements?rol=trabajadores")).json(); ann = (j.data || []).filter((a) => !a.leido).length; } catch { /* sin datos */ }
  if (docs) avisos.push(`Tienes ${docs} documento${docs > 1 ? "s" : ""} para firmar`);
  if (ann) avisos.push(`${ann} comunicado${ann > 1 ? "s" : ""} sin leer`);
  caja.innerHTML = avisos.map((t) => `<div class="aviso-ini"><span>${escapeHtml(t)}</span><button class="btn btn-sm" type="button" data-ir="yo">Ver</button></div>`).join("");
  marca("nYo", docs + ann);
}

// ══ Horas: la bolsa explicada ═════════════════════════════════════════════════
let MI_BOLSA = null;
const USO_TXT = { compensacion: "Usadas", pago: "Pagadas", ajuste: "Ajuste", liquidacion: "Usadas", arrastre: "Del periodo anterior" };
async function loadBolsa() {
  const caja = document.getElementById("bolsaDetalle");
  try {
    const j = await (await authFetch("/api/mi-bolsa")).json();
    if (!j.ok) throw new Error(j.error);
    MI_BOLSA = j;
    // Hasta que RR. HH. no revisa una semana, aquí no sale nada de ella.
    if (!j.revisadaHasta) {
      pintarRes("resBolsa", "—", "en revisión", "");
      if (caja) caja.innerHTML = `<div class="bolsa-revision"><b>Tus horas se están revisando</b>
        <p>Cuando la oficina revise tus primeras semanas, aquí verás tu saldo. Tus entradas y salidas las tienes más abajo, en «Mis fichajes».</p></div>`;
      return;
    }
    const cls = j.saldo > 0 ? "pos" : j.saldo < 0 ? "neg" : "";
    pintarRes("resBolsa", signo(j.saldo), j.saldo > 0 ? "a tu favor" : j.saldo < 0 ? "por recuperar" : "al día", cls);
    if (!caja) return;
    if (!j.contrato) { caja.innerHTML = `<p class="mut">Todavía no tienes un contrato con horas en el sistema. Cuando lo tengas, aquí verás tu bolsa.</p>`; return; }
    const fila = (txt, sub, min) => `<li><div>${escapeHtml(txt)}${sub ? `<small>${escapeHtml(sub)}</small>` : ""}</div><span class="${min > 0 ? "pos" : "neg"}">${escapeHtml(signo(min))}</span></li>`;
    caja.innerHTML = `
      <div class="bolsa-cab ${cls}"><div><small>Tu saldo</small><b>${escapeHtml(signo(j.saldo))}</b>
          <span class="bolsa-que">${j.saldo > 0 ? "a tu favor" : j.saldo < 0 ? "por recuperar" : "al día"}</span></div>
        <div class="bolsa-contrato"><small>Tu contrato</small><b>${escapeHtml(String(j.contrato.horas_semana))} h</b><small>por semana</small><small>1 día libre = ${escapeHtml(horasCortas(j.contrato.jornada_media).replace("+", ""))}</small></div></div>
      <p class="bolsa-revisado">Revisado hasta el <b>domingo ${escapeHtml(fechaLarga(j.revisadaHasta))}</b>. Lo de después se suma cuando la oficina lo revise.</p>
      <p class="bolsa-tit">Semana a semana</p>
      ${j.semanas.length ? `<ul class="bolsa-filas">${j.semanas.map((s) => fila(`Semana del ${fechaLarga(s.lunes)}`, "", s.minutos)).join("")}</ul>`
        : `<p class="mut">Todavía no hay semanas revisadas con horas de más o de menos.</p>`}
      ${j.usos.length ? `<p class="bolsa-tit">Usadas o pagadas</p><ul class="bolsa-filas">${j.usos.map((u) => fila(USO_TXT[u.concepto] || u.concepto, `${fechaLarga(u.dia)}${u.nota ? " · " + u.nota : ""}`, u.minutos)).join("")}</ul>` : ""}`;
  } catch {
    pintarRes("resBolsa", "—", "Sin conexión");
    if (caja) caja.innerHTML = `<p class="mut">No se ha podido cargar tu bolsa. Vuelve a abrir esta pestaña en un momento.</p>`;
  }
}
