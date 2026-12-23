/* La música del local, en la pantalla de inicio de la tablet.
 *
 * Fichero aparte y sin tocar nada de fichar.js: si esto falla, se esconde y se ficha igual.
 * Solo pregunta con la pantalla de inicio a la vista, y poco: Spotify cuenta las peticiones.
 */
(function () {
  "use strict";
  var $ = function (id) { return document.getElementById(id); };
  var TOKEN = new URLSearchParams(location.search).get("t") || "";
  var caja = $("ficMusica"), ventana = $("ficBuscar");
  if (!TOKEN || !caja || !ventana) return;

  var CADA_MS = 15000, APAGADA_MS = 5 * 60000, CIERRE_MS = 45000;
  var estado = null, reloj = null, cierre = null, avisoT = null, ocupado = false, canciones = [], fallos = 0, repaso = false;

  function pedir(ruta, cuerpo) {
    return fetch("/api/fichar/" + encodeURIComponent(TOKEN) + "/musica" + ruta, cuerpo
      ? { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(cuerpo) } : {})
      .then(function (r) { return r.json(); })
      .then(function (j) { if (!j.ok) { var e = new Error(j.error || "No se ha podido"); e.codigo = j.codigo; throw e; } return j; });
  }
  function aLaVista() { return !document.hidden && document.body.classList.contains("fic-en-inicio"); }
  function luego(ms) { clearTimeout(reloj); reloj = setTimeout(mirar, ms); }

  function mirar() {
    if (ocupado || !aLaVista()) return luego(3000);
    pedir("").then(function (j) {
      fallos = 0;
      if (ocupado) return luego(3000);
      estado = j; pintar();
      if (!j.conectada) return luego(APAGADA_MS);
      // Al acabar la canción se mira antes, para que el título no se quede viejo.
      var fin = j.sonando && j.restaMs != null ? j.restaMs + 1500 : CADA_MS;
      // Recién mandada una orden, Spotify aún puede contestar lo de antes: se mira otra vez enseguida.
      if (repaso) { repaso = false; return luego(4000); }
      luego(Math.max(3000, Math.min(CADA_MS, fin)));
    }).catch(function () {
      // Un fallo suelto no hace bailar la pantalla; a la tercera se esconde.
      if (++fallos >= 3) { estado = null; pintar(); }
      luego(Math.min(CADA_MS * Math.max(1, fallos), APAGADA_MS));
    });
  }

  function pintar() {
    var ver = !!(estado && estado.conectada);
    caja.classList.toggle("hidden", !ver);
    if (!ver) return cerrar();
    $("ficMusTitulo").textContent = estado.titulo || (estado.sinDatos ? (estado.sonando ? "Sonando" : "En pausa") : "Sin música");
    $("ficMusArtista").textContent = estado.sinDatos ? "Spotify no dice qué canción es" : !estado.titulo ? "Toca una lista para empezar"
      : (estado.sonando ? "" : "En pausa · ") + (estado.artista || "");
    caja.classList.toggle("sonando", estado.sonando);   // el icono se mueve solo si suena
    var p = $("ficMusPlay");
    p.classList.toggle("sonando", estado.sonando);
    p.setAttribute("aria-label", estado.sonando ? "Pausa" : "Seguir");
    $("ficMusBuscar").hidden = !estado.peticiones;
    var l = $("ficMusListas");
    l.textContent = "";
    estado.listas.forEach(function (x) {
      var b = document.createElement("button");
      b.type = "button"; b.className = "fic-mus-lista" + (x.suena ? " on" : "");
      b.textContent = x.nombre;
      b.setAttribute("aria-pressed", x.suena ? "true" : "false");
      b.addEventListener("click", function () { mandar({ orden: "lista", lista: x.n }); });
      l.appendChild(b);
    });
  }

  function aviso(texto) {
    var a = $("ficMusAviso");
    a.textContent = texto; clearTimeout(avisoT);
    avisoT = setTimeout(function () { a.textContent = ""; }, 6000);
  }
  function mandar(orden, dicho) {
    if (ocupado) return Promise.resolve(false);
    ocupado = true; caja.classList.add("ocupada"); ventana.classList.add("ocupada");
    clearTimeout(reloj);
    return pedir("", orden).then(function () { aviso(dicho || ""); return true; })
      .catch(function (e) { aviso(e.codigo ? e.message : "No hay conexión. Prueba otra vez."); return false; })
      .then(function (bien) {
        ocupado = false; caja.classList.remove("ocupada"); ventana.classList.remove("ocupada");
        repaso = bien;
        luego(bien ? 900 : 4000);          // Spotify tarda un poco en enterarse
        return bien;
      });
  }

  // ── Buscar canción: solo las que ha elegido el local ──────────────────────
  var sinTildes = function (s) { return String(s).normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase(); };
  function pintarCanciones(mensaje) {
    var l = $("ficBusLista"), q = sinTildes($("ficBusTexto").value.trim());
    l.textContent = "";
    var hay = canciones.filter(function (c) { return !q || sinTildes(c.titulo + " " + c.artista).indexOf(q) >= 0; });
    if (!hay.length) {
      var v = document.createElement("p");
      v.className = "fic-bus-vacio";
      v.textContent = mensaje || (canciones.length ? "Esa no está entre las vuestras." : "Todavía no hay canciones en Peticiones.");
      return l.appendChild(v);
    }
    hay.forEach(function (c) {
      var f = document.createElement("div"); f.className = "fic-bus-fila";
      var t = document.createElement("div"); t.className = "fic-bus-que";
      var n = document.createElement("b"); n.textContent = c.titulo;
      var a = document.createElement("span"); a.textContent = c.artista;
      t.appendChild(n); t.appendChild(a); f.appendChild(t);
      [["despues", "Después de esta", "Sonará después: "], ["ya", "Poner ya", "Suena: "]].forEach(function (x) {
        var b = document.createElement("button");
        b.type = "button"; b.className = "fic-bus-boton fic-bus-boton--" + x[0]; b.textContent = x[1];
        b.addEventListener("click", function () {
          mandar({ orden: x[0], cancion: c.uri }, x[2] + c.titulo).then(cerrar);
        });
        f.appendChild(b);
      });
      l.appendChild(f);
    });
  }
  function aplazarCierre() { clearTimeout(cierre); cierre = setTimeout(cerrar, CIERRE_MS); }
  function abrir() {
    $("ficBusTexto").value = ""; canciones = [];
    pintarCanciones("Cargando…");
    ventana.classList.remove("hidden"); aplazarCierre();
    pedir("/canciones").then(function (j) { canciones = j.canciones || []; pintarCanciones(); })
      .catch(function () { pintarCanciones("No se han podido cargar. Prueba otra vez."); });
  }
  function cerrar() {
    clearTimeout(cierre); $("ficBusTexto").blur(); ventana.classList.add("hidden");
  }

  $("ficMusAtras").addEventListener("click", function () { mandar({ orden: "atras" }); });
  $("ficMusSig").addEventListener("click", function () { mandar({ orden: "siguiente" }); });
  $("ficMusPlay").addEventListener("click", function () { mandar({ orden: estado && estado.sonando ? "pausa" : "seguir" }); });
  $("ficMusBuscar").addEventListener("click", abrir);
  $("ficBusCerrar").addEventListener("click", cerrar);
  $("ficBusTexto").addEventListener("input", function () { pintarCanciones(); });
  ventana.addEventListener("click", function (e) { if (e.target === ventana) cerrar(); });
  ["pointerdown", "keydown"].forEach(function (x) { ventana.addEventListener(x, aplazarCierre); });
  document.addEventListener("visibilitychange", function () { if (document.hidden) cerrar(); else luego(500); });
  mirar();
})();
