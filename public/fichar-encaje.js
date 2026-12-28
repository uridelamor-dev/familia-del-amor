/* Que en la tablet se vea SIEMPRE todo sin deslizar (28 dic 2026, Uriel: en La Tapa Ibérica y Can Mateu las tablets son otras).
 * No depende del modelo: se mide la pantalla. Primero la hoja de estilos la aprieta o la pone en dos columnas (fichar.css, «Tablets
 * bajas») y, si aún no cabe, aquí se reduce lo justo. Si cabe, no se toca nada. Si esto fallara, se vería como antes. */
(function () {
  "use strict";
  var MINIMO = 0.45, main = document.querySelector(".fic-main"), pedido = 0;
  if (!main || !("zoom" in document.documentElement.style)) return;
  /** El tamaño más grande (de 1 a MINIMO) con el que `cabe()` dice que sí. */
  function ajustar(el, cabe) {
    el.style.zoom = "";
    if (cabe()) return;
    var mal = 1, bien = MINIMO;
    for (var i = 0; i < 7; i++) { var z = (mal + bien) / 2; el.style.zoom = z; if (cabe()) bien = z; else mal = z; }
    el.style.zoom = bien;
  }
  function encajar() {
    pedido = 0;
    // Con el teclado de escribir abierto la pantalla mengua un momento: no se toca nada.
    var a = document.activeElement; if (a && a.tagName === "INPUT") return;
    ajustar(main, function () { return document.documentElement.scrollHeight <= window.innerHeight + 1; });
    var caja = document.querySelector("#ficRes:not(.hidden) .fic-bus-caja");
    if (caja) ajustar(caja, function () { return caja.scrollHeight <= caja.clientHeight + 1; });
  }
  function pedir() { if (!pedido) pedido = requestAnimationFrame(encajar); }
  // El reloj cambia cada segundo y siempre mide lo mismo: no cuenta.
  function esReloj(n) { n = n.nodeType === 1 ? n : n.parentElement; return !!(n && n.closest("#ficReloj, #ficRelojGrande")); }
  new MutationObserver(function (cs) { if (cs.some(function (c) { return !esReloj(c.target); })) pedir(); })
    .observe(document.body, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ["class", "hidden"] });
  window.addEventListener("resize", pedir);
  window.addEventListener("orientationchange", pedir);
  document.addEventListener("focusout", function () { setTimeout(pedir, 300); });
  pedir();
})();
