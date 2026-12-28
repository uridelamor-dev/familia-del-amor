/* Tocar una reserva en la tablet: ya han venido, no han venido o son otros. Y, si
 * el local tiene la sala conectada con Ágora, en qué mesa están (el servidor lo dice con `mesas`).
 * Aparte de fichar.js, como la foto y la música: lo llama pintarDia con FicReservas.abrir(). */
var FicReservas = (function () {
  "use strict";
  var $ = function (id) { return document.getElementById(id); };
  var TOKEN = new URLSearchParams(location.search).get("t") || "";
  var reserva = null, alAcabar = null, numero = "", enviando = false, cierre = null;

  function aplazar() { clearTimeout(cierre); cierre = setTimeout(cerrar, 40000); }
  function cerrar() { clearTimeout(cierre); reserva = null; numero = ""; $("ficRes").classList.add("hidden"); }
  function paso(cual) {
    $("ficResOpciones").classList.toggle("hidden", cual !== "opciones");
    $("ficResPax").classList.toggle("hidden", cual !== "pax");
    $("ficResMesas").classList.toggle("hidden", cual !== "mesas");
    document.querySelector("#ficRes .fic-resm").classList.toggle("fic-mz", cual === "mesas");
    var datos = reserva.hora + " · " + reserva.personas + (reserva.personas === 1 ? " persona" : " personas") + (reserva.menu ? " · Menú " + reserva.menu : "");
    $("ficResNombre").textContent = cual === "mesas" ? "¿En qué mesa están?" : reserva.nombre || "Sin nombre";
    $("ficResDatos").textContent = (cual === "mesas" ? (reserva.nombre || "Sin nombre") + " · " : "") + datos + (reserva.mesa ? " · " + reserva.mesa : "");
    $("ficResError").textContent = "";
  }
  function pintarNumero() {
    $("ficResNum").textContent = numero || "–";
    $("ficResOk").disabled = !numero;
  }

  function pedir(ruta, cuerpo) {
    return fetch("/api/fichar/" + encodeURIComponent(TOKEN) + "/reserva/" + reserva.id + ruta, cuerpo ? {
      method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(cuerpo),
    } : {}).then(function (r) { return r.json(); }).then(function (j) {
      if (!j.ok) throw new Error(j.error || "No se ha podido guardar");
      return j;
    });
  }
  function avisar(e) { $("ficResError").textContent = e instanceof TypeError || e instanceof SyntaxError ? "No hay conexión. Prueba otra vez." : e.message; }

  // La marca ya está guardada: si aquí algo falla o no se sabe, la reserva queda en ámbar y se une luego.
  function mesas(todas) {
    var id = reserva.id, caja = $("ficResMesasLista");
    paso("mesas"); aplazar(); caja.textContent = "";
    var espera = document.createElement("p"); espera.className = "fic-mz-nada"; espera.textContent = "Mirando las mesas…"; caja.appendChild(espera);
    pedir("/mesas" + (todas ? "?todas=1" : "")).then(function (j) {
      if (!reserva || reserva.id !== id) return;
      caja.textContent = "";
      grupo(caja, "Abiertas ahora", j.abiertas, false);
      grupo(caja, "Ya cobradas", j.cobradas, true);
      if (j.masCobradas) {
        var v = document.createElement("button"); v.type = "button"; v.className = "fic-resm-quitar fic-mz-mas";
        v.textContent = "Ver " + j.masCobradas + " más"; v.addEventListener("click", function () { mesas(true); }); caja.appendChild(v);
      }
      if (!caja.children.length) { espera.textContent = "Todavía no hay ninguna mesa abierta en Ágora."; caja.appendChild(espera); }
    }).catch(function (e) { if (reserva && reserva.id === id) { caja.textContent = ""; avisar(e); } });
  }
  function grupo(caja, titulo, lista, cobradas) {
    if (!lista || !lista.length) return;
    var h = document.createElement("h3"), r = document.createElement("div");
    h.textContent = titulo; r.className = "fic-mz-r";
    lista.forEach(function (m) {
      var b = document.createElement("button"), n = document.createElement("b");
      b.type = "button"; b.className = "fic-mz-m" + (m.cerca ? " cerca" : "") + (cobradas ? " cob" : "");
      n.textContent = m.mesa; if (m.mesa.length > 4) n.className = "largo"; b.appendChild(n);
      [m.zona, cobradas ? (m.desde ? m.desde + " a " : "cobrada a las ") + (m.hasta || "--:--") : m.desde ? "desde las " + m.desde : "abierta",
        cobradas ? (m.importe / 100).toFixed(2).replace(".", ",") + " €" : ""].forEach(function (t, i) {
        if (!t) return;
        var s = document.createElement("span"); s.textContent = t; if (i === 2) s.className = "imp"; b.appendChild(s);
      });
      b.addEventListener("click", function () { elegir(m.id); });
      r.appendChild(b);
    });
    caja.appendChild(h); caja.appendChild(r);
  }
  function acabar() { var hecho = alAcabar; cerrar(); if (hecho) hecho(); }
  function elegir(cuenta) {
    if (enviando || !reserva) return;
    enviando = true; $("ficRes").classList.add("ocupada"); $("ficResError").textContent = "";
    pedir("/mesa", { cuenta: cuenta }).then(acabar).catch(avisar)
      .then(function () { enviando = false; $("ficRes").classList.remove("ocupada"); });
  }

  function enviar(accion, personas) {
    if (enviando || !reserva) return;
    enviando = true; $("ficRes").classList.add("ocupada"); $("ficResError").textContent = "";
    pedir("", { accion: accion, personas: personas }).then(function (j) {
      if (!j.mesas || !reserva) return acabar();
      if (personas) reserva.personas = personas;
      if (alAcabar) alAcabar();     // la tarjeta de detrás ya sale marcada
      mesas();
    }).catch(avisar).then(function () { enviando = false; $("ficRes").classList.remove("ocupada"); });
  }

  function abrir(r, hecho) {
    reserva = Object.assign({}, r); alAcabar = hecho; numero = "";
    $("ficResQuitar").hidden = !r.marca;
    pintarNumero(); aplazar();
    if (r.faltaMesa) mesas(); else paso("opciones");
    $("ficRes").classList.remove("hidden");
  }

  ["1", "2", "3", "4", "5", "6", "7", "8", "9", "borrar", "0", "ok"].forEach(function (k) {
    var b = document.createElement("button");
    b.type = "button";
    b.className = "fic-tecla" + (k === "ok" ? " fic-tecla--ok" : k === "borrar" ? " fic-tecla--aux" : "");
    b.textContent = k === "ok" ? "✓" : k === "borrar" ? "⌫" : k;
    if (k === "ok") { b.id = "ficResOk"; b.setAttribute("aria-label", "Guardar"); }
    if (k === "borrar") b.setAttribute("aria-label", "Borrar");
    b.addEventListener("click", function () {
      if (k === "ok") return enviar("pax", Number(numero));
      if (k === "borrar") numero = numero.slice(0, -1);
      else if (numero.length < 2 && (numero || k !== "0")) numero += k;
      pintarNumero();
    });
    $("ficResTeclado").appendChild(b);
  });
  $("ficResVino").addEventListener("click", function () { enviar("vino"); });
  $("ficResNoVino").addEventListener("click", function () { enviar("no_vino"); });
  $("ficResCambiar").addEventListener("click", function () { paso("pax"); });
  $("ficResQuitar").addEventListener("click", function () { enviar("quitar"); });
  $("ficResNoSe").addEventListener("click", cerrar);
  $("ficResOtra").addEventListener("click", function () { $("ficResQuitar").hidden = false; paso("opciones"); });
  $("ficResCerrar").addEventListener("click", cerrar);
  $("ficRes").addEventListener("click", function (e) { if (e.target === $("ficRes")) cerrar(); else aplazar(); });
  document.addEventListener("visibilitychange", function () { if (document.hidden) cerrar(); });
  return { abrir: abrir, cerrar: cerrar };
})();
