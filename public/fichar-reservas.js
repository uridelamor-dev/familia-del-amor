/* Tocar una reserva en la tablet: ya han venido, no han venido o son otros.
 * Aparte de fichar.js, como la foto y la música: lo llama pintarDia con FicReservas.abrir(). */
var FicReservas = (function () {
  "use strict";
  var $ = function (id) { return document.getElementById(id); };
  var TOKEN = new URLSearchParams(location.search).get("t") || "";
  var reserva = null, alAcabar = null, numero = "", enviando = false, cierre = null;

  function aplazar() { clearTimeout(cierre); cierre = setTimeout(cerrar, 40000); }
  function cerrar() { clearTimeout(cierre); reserva = null; numero = ""; $("ficRes").classList.add("hidden"); }
  function paso(teclado) {
    $("ficResOpciones").classList.toggle("hidden", teclado);
    $("ficResPax").classList.toggle("hidden", !teclado);
    $("ficResError").textContent = "";
  }
  function pintarNumero() {
    $("ficResNum").textContent = numero || "–";
    $("ficResOk").disabled = !numero;
  }

  function enviar(accion, personas) {
    if (enviando || !reserva) return;
    enviando = true; $("ficRes").classList.add("ocupada"); $("ficResError").textContent = "";
    fetch("/api/fichar/" + encodeURIComponent(TOKEN) + "/reserva/" + reserva.id, {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ accion: accion, personas: personas }),
    }).then(function (r) { return r.json(); }).then(function (j) {
      if (!j.ok) throw new Error(j.error || "No se ha podido guardar");
      var hecho = alAcabar; cerrar(); if (hecho) hecho();
    }).catch(function (e) {
      $("ficResError").textContent = e instanceof TypeError || e instanceof SyntaxError ? "No hay conexión. Prueba otra vez." : e.message;
    }).then(function () { enviando = false; $("ficRes").classList.remove("ocupada"); });
  }

  function abrir(r, hecho) {
    reserva = r; alAcabar = hecho; numero = "";
    $("ficResNombre").textContent = r.nombre || "Sin nombre";
    $("ficResDatos").textContent = r.hora + " · " + r.personas + (r.personas === 1 ? " persona" : " personas");
    $("ficResQuitar").hidden = !r.marca;
    paso(false); pintarNumero(); aplazar();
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
  $("ficResCambiar").addEventListener("click", function () { paso(true); });
  $("ficResQuitar").addEventListener("click", function () { enviar("quitar"); });
  $("ficResCerrar").addEventListener("click", cerrar);
  $("ficRes").addEventListener("click", function (e) { if (e.target === $("ficRes")) cerrar(); else aplazar(); });
  document.addEventListener("visibilitychange", function () { if (document.hidden) cerrar(); });
  return { abrir: abrir, cerrar: cerrar };
})();
