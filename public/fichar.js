/* Kiosco de fichaje. Autocontenido: sin sesión, sin dependencias, sin app.js.
 *
 * Tres cosas que parecen detalle y son el motivo de que esto funcione en una barra:
 *
 *  · LA HORA LA PONE EL SERVIDOR. Aquí solo se pinta un reloj, y se pinta a partir de la
 *    hora que mandó el servidor más lo que ha corrido `performance.now()`. La hora de la
 *    tablet no entra jamás en un fichaje; se envía aparte, solo para poder detectar que
 *    esa tablet tiene la hora mal.
 *  · La cola de pendientes vive en localStorage y REINTENTA SOLA. Si se cae internet a
 *    media noche, nadie se queda sin fichar; se ve un aviso amarillo y se sube después.
 *    (El offline de verdad —Service Worker— es de la fase 7. El `cliente_id` ya viaja
 *    desde hoy, así que aquella fase no tocará ni una línea del servidor.)
 *  · Todo se olvida a los 20 segundos: nombre, ticket, PIN. Es una pantalla pública.
 */
(function () {
  "use strict";

  var $ = function (id) { return document.getElementById(id); };
  var TOKEN = new URLSearchParams(location.search).get("t") || "";
  // App instalable: el manifiesto es el de ESTA tablet (lleva su token en la dirección de
  // inicio), así que se enlaza aquí y no en el HTML, que es igual para todas.
  if (TOKEN && !document.querySelector('link[rel="manifest"]')) {
    var enlaceManifiesto = document.createElement("link");
    enlaceManifiesto.rel = "manifest";
    enlaceManifiesto.href = "/fichar.webmanifest?t=" + encodeURIComponent(TOKEN);
    document.head.appendChild(enlaceManifiesto);
  }
  var COLA_KEY = "fic_cola_v1";
  var VUELTA_MS = 20000;          // inactividad → volver a la lista
  var OK_MS = 3200;               // cuánto se queda la confirmación en pantalla

  var estado = { equipo: [], local: "", ticket: null, worker: null, pin: "", pinTemporal: false, sinLinea: false,
                 // Con qué se ha venido: a fichar (lo normal) o a validar un cupón.
                 intencion: "entrada",
                 // Sin internet y con el PIN comprobado por la propia tablet (ver «Fichar sin internet»).
                 pinTablet: false };
  var reloj = { servidorMs: 0, refMs: 0 };
  var temporizadorVuelta = null;

  // ── Reloj: servidor + tiempo transcurrido. Nunca Date.now() a pelo. ───────
  function ahoraServidor() {
    if (!reloj.servidorMs) return null;
    return reloj.servidorMs + (performance.now() - reloj.refMs);
  }
  function pintarReloj() {
    var t = ahoraServidor();
    // Arrancada sin línea: la hora de la tablet corregida con el último desfase conocido.
    if (t == null && typeof desfaseGuardado === "number") t = Date.now() + desfaseGuardado;
    if (t == null) return;
    var d = new Date(t);
    var hhmm = String(d.getHours()).padStart(2, "0") + ":" + String(d.getMinutes()).padStart(2, "0");
    $("ficReloj").textContent = hhmm;
    var g = $("ficRelojGrande"); if (g) g.textContent = hhmm;
    if (d.getHours() === 0 && d.getMinutes() === 0 && typeof pintarFecha === "function") pintarFecha();
  }
  setInterval(pintarReloj, 5000);

  // ── Red ──────────────────────────────────────────────────────────────────
  function api(ruta, opciones) {
    return fetch("/api/fichar/" + encodeURIComponent(TOKEN) + ruta, Object.assign({
      headers: { "Content-Type": "application/json" },
    }, opciones || {})).then(function (r) {
      return r.json().then(function (j) { return { http: r.status, datos: j }; });
    });
  }

  // ── Pasos ────────────────────────────────────────────────────────────────
  var PASOS = ["ficPasoInicio", "ficPasoPin", "ficPasoVarios", "ficPasoAcciones", "ficPasoCupon", "ficPasoOk"];
  function mostrar(id) {
    PASOS.forEach(function (p) { $(p).classList.toggle("hidden", p !== id); });
    document.body.classList.toggle("fic-en-inicio", id === "ficPasoInicio");
  }
  function aplazarVuelta(ms) {
    clearTimeout(temporizadorVuelta);
    temporizadorVuelta = setTimeout(volverAlInicio, ms || VUELTA_MS);
  }
  function olvidarPersona() {
    estado.fichando = false;
    estado.ticket = null; estado.worker = null; estado.pin = ""; estado.pinTemporal = false; estado.pinTablet = false;
    estado.ultimo = null; estado.pinTecleado = "";
  }
  function volverAlInicio() {
    clearTimeout(temporizadorVuelta);
    // Se borra TODO: esta pantalla la ve el siguiente que pase por la barra.
    olvidarPersona();
    // La cámara se apaga SIEMPRE al salir de la pantalla del cupón.
    pararCamara();
    FicFoto.cerrar();
    cuponOlvidar();
    ["ficPinError", "ficHola", "ficEstado", "ficAccNom", "ficOkNom", "ficVariosTxt"].forEach(function (id) { $(id).textContent = ""; });
    $("ficHoy").innerHTML = ""; $("ficVarios").innerHTML = "";
    pintarPuntos();
    estado.intencion = "entrada";
    var abrirCup = $("ficAbrirCupon");
    if (abrirCup) { abrirCup.classList.remove("on"); abrirCup.textContent = "Validar cupón de cliente"; }
    mostrar("ficPasoInicio");
    cargarEquipo();
  }

  // ── 1 · Inicio ───────────────────────────────────────────────────────────
  var DIAS = ["domingo", "lunes", "martes", "miércoles", "jueves", "viernes", "sábado"];
  var MESES = ["enero", "febrero", "marzo", "abril", "mayo", "junio", "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre"];
  function ahoraBueno() {
    var t = ahoraServidor();
    if (t == null && typeof desfaseGuardado === "number") t = Date.now() + desfaseGuardado;
    return t;
  }
  function pintarFecha() {
    var t = ahoraBueno(); if (t == null) t = Date.now();
    var d = new Date(t);
    $("ficFecha").textContent = DIAS[d.getDay()] + " " + d.getDate() + " " + MESES[d.getMonth()];
  }

  // Lo que se guarda de la lista del equipo ya no se ENSEÑA (el PIN dice quién eres), pero hace
  // falta: para tirar las huellas de quien cambió el PIN o se fue, y para saber cuántos dígitos
  // tienen los PIN del local.
  function pintarDesdeCache() {
    if (estado.local) return Promise.resolve();
    return leerPlantilla().then(function (g) {
      if (!g || estado.local) return;
      estado.local = g.local;
      estado.largos = g.largos || estado.largos;
      $("ficLocal").textContent = g.local;
      $("ficDisp").textContent = g.dispositivo || "";
    }).catch(function () {});
  }

  function cargarEquipo() {
    pintarDesdeCache();
    pintarFecha();
    api("").then(function (r) {
      if (!r.datos.ok) return pintarVacio(r.datos.error || "Este dispositivo no está dado de alta.");
      $("ficVacio").classList.add("hidden");
      estado.equipo = r.datos.equipo || [];
      estado.largos = r.datos.largosPin && r.datos.largosPin.length ? r.datos.largosPin : [4];
      estado.local = r.datos.local;
      estado.foto = !!r.datos.foto;
      estado.sinLinea = false;
      reloj.servidorMs = r.datos.servidorMs; reloj.refMs = performance.now();
      guardarDesfase(r.datos.servidorMs - Date.now());
      limpiarHuellas(estado.equipo);
      $("ficLocal").textContent = r.datos.local;
      $("ficDisp").textContent = r.datos.dispositivo || "";
      pintarReloj(); pintarFecha();
      pintarDia(r.datos.reservas);
      pintarDentro(estado.equipo);
      guardarPlantilla({ foto: estado.foto, local: r.datos.local, dispositivo: r.datos.dispositivo, largos: estado.largos,
        equipo: estado.equipo.map(function (p) { return { id: p.id, nombre: p.nombre, tienePin: p.tienePin, pinLen: p.pinLen, pinVer: p.pinVer }; }) });
      if (!estado.equipo.some(function (p) { return p.tienePin; })) {
        pintarVacio("Todavía no hay nadie con PIN en " + r.datos.local + ". Los PIN se asignan desde el panel, en Fichajes.");
      }
      subirCola();
    }).catch(function () {
      leerPlantilla().then(function (guardada) {
        estado.sinLinea = true;
        if (guardada) {
          estado.foto = !!guardada.foto;
          estado.local = guardada.local; estado.largos = guardada.largos || estado.largos;
          $("ficLocal").textContent = guardada.local;
          $("ficDisp").textContent = guardada.dispositivo || "";
        }
        refrescarCola();
        // Las reservas NO se guardan para el modo sin línea: una agenda de ayer no se
        // distingue de la de hoy mirando la pantalla.
        pintarDia(null);
        pintarDentro([]);   // lo mismo: diría que está dentro quien ya se ha ido
      });
    });
  }

  // ── Quién está fichado ───────────────────────────────────────────────────
  // Arriba, un icono por persona con su nombre de pila (Uriel, dic 2026). Solo informa: no se
  // toca, no dice horas y quien no ha fichado no sale. En descanso, en ámbar.
  var SVG = "http://www.w3.org/2000/svg";
  function nombresCortos(gente) {
    var partes = gente.map(function (p) { return String(p.nombre || "").trim().split(/\s+/); });
    return partes.map(function (x) {
      var repe = partes.filter(function (y) { return y[0].toLowerCase() === x[0].toLowerCase(); }).length > 1;
      return x[0] + (repe && x[1] ? " " + x[1].charAt(0) + "." : "");
    });
  }
  function pintarDentro(equipo) {
    var fila = $("ficDentro");
    var gente = (equipo || []).filter(function (p) { return p.estado === "dentro" || p.estado === "pausa"; });
    var nombres = nombresCortos(gente);
    fila.textContent = "";
    fila.classList.toggle("hidden", !gente.length);
    gente.forEach(function (p, i) {
      var li = document.createElement("li");
      li.className = p.estado === "pausa" ? "pausa" : "";
      var ico = document.createElement("span"); ico.className = "fic-dentro-ico";
      var svg = document.createElementNS(SVG, "svg"); svg.setAttribute("viewBox", "0 0 24 24"); svg.setAttribute("aria-hidden", "true");
      var d = document.createElementNS(SVG, "path");
      d.setAttribute("d", "M12 12a4.5 4.5 0 1 0 0-9 4.5 4.5 0 0 0 0 9zm0 2c-4.4 0-8 2.5-8 5.6V21h16v-1.4c0-3.1-3.6-5.6-8-5.6z");
      svg.appendChild(d); ico.appendChild(svg);
      var nom = document.createElement("span"); nom.className = "fic-dentro-nom"; nom.textContent = nombres[i];
      li.appendChild(ico); li.appendChild(nom);
      if (p.estado === "pausa") li.setAttribute("aria-label", nombres[i] + ", en descanso");
      fila.appendChild(li);
    });
  }

  // ── Cómo viene el día ────────────────────────────────────────────────────
  /**
   * Las mesas que quedan por llegar, en la pantalla de inicio y sin pedir PIN.
   *
   * Va ANTES del PIN porque la tablet está en la zona de trabajo: se mira al pasar, sin sacar
   * el móvil ni abrir el panel. Y OCUPA POCO a propósito —una cabecera y una rejilla de líneas
   * finas, debajo de todo—: esto es una chuleta, no la pantalla de reservas. Lo que la tablet
   * tiene que hacer bien es que se fiche, y los botones del equipo mandan sobre esto.
   *
   * Llega ya masticado del servidor (`src/modules/reservas/kiosco.js`): qué queda, en qué
   * orden y qué se dice en la cabecera. Aquí no se decide nada, solo se dibuja.
   *
   * NO HAY TELÉFONOS, y el servidor tampoco los manda: la llave de esta pantalla va en la URL
   * de la tablet, así que hay que dar por hecho que lo que se ve aquí puede verse desde fuera.
   */
  function pintarDia(resumen) {
    var caja = $("ficDia");
    var cont = $("ficDiaTurnos");
    cont.innerHTML = "";
    if (!resumen || !resumen.cabecera) { caja.classList.add("hidden"); return; }
    caja.classList.remove("hidden");
    $("ficDiaTit").textContent = resumen.cabecera.principal;
    $("ficDiaSub").textContent = resumen.cabecera.secundario || "";

    (resumen.lista || []).forEach(function (r) {
      var fila = document.createElement("button");
      fila.type = "button";
      fila.className = "fic-res" + (r.faltaMesa ? " vino sinmesa" : r.marca === "vino" ? " vino" : r.marca === "no_vino" ? " no-vino" : "");
      fila.addEventListener("click", function () { FicReservas.abrir(r, cargarEquipo); });
      var hora = document.createElement("span");
      hora.className = "fic-res-hora";
      hora.textContent = r.hora || "--:--";
      var pax = document.createElement("span");
      pax.className = "fic-res-pax";
      pax.textContent = r.personas || "?";
      pax.setAttribute("aria-label", (r.personas || "?") + " personas");
      var nom = document.createElement("span");
      nom.className = "fic-res-nom";
      // textContent y no innerHTML: el nombre lo escribe quien coge el teléfono y acaba en
      // una pantalla pública. No se construye HTML con texto de fuera, nunca.
      nom.textContent = r.nombre || "Sin nombre";
      var que = document.createElement("div");
      que.className = "fic-res-que";
      que.appendChild(nom);
      fila.appendChild(hora); fila.appendChild(que); fila.appendChild(pax);
      // El turno solo viene cuando quedan mesas de más de uno; la barra, solo en Blanes.
      // «Cooperativa - Blanes» → «Cooperativa»: en la tablet de Blanes, el pueblo sobra.
      // Ni «Cena» ni «Comida»: con la hora en grande delante, ya se sabe.
      // Ya han venido: importa la mesa, no la barra.
      var eti = r.faltaMesa ? "Falta la mesa" : r.mesa || (r.barra ? String(r.barra).split(" - ")[0] : "");
      if (r.menu) {
        var men = document.createElement("span");
        men.className = "fic-res-menu";
        men.textContent = "Menú " + r.menu;
        que.appendChild(men);
      }
      if (eti) {
        var e = document.createElement("span");
        e.className = "fic-res-eti";
        e.textContent = eti;
        que.appendChild(e);
      }
      cont.appendChild(fila);
    });

    if (resumen.mas) {
      var mas = document.createElement("div");
      mas.className = "fic-res-mas";
      mas.textContent = "+" + resumen.mas + " más en el panel";
      cont.appendChild(mas);
    }
  }

  // La plantilla vive en la misma base que la cola, con una clave reservada.
  var CLAVE_PLANTILLA = "__plantilla__";
  function guardarPlantilla(p) {
    return conTienda("readwrite", function (s) { s.put({ id: CLAVE_PLANTILLA, ms: 0, plantilla: p }); }).catch(function () {});
  }
  function leerPlantilla() {
    return conTienda("readonly", function (s) { return s.getAll(); }).then(function (l) {
      var fila = (l || []).find(function (x) { return x.id === CLAVE_PLANTILLA; });
      return fila && fila.plantilla ? fila.plantilla : null;
    }).catch(function () { return null; });
  }

  function pintarVacio(texto) {
    $("ficVacio").textContent = texto;
    $("ficVacio").classList.remove("hidden");
  }

  // ── 2 · PIN ──────────────────────────────────────────────────────────────
  var QUE_ES = { entrada: "Llegada", salida: "Salida", cupon: "Validar un cupón" };
  function irAlPin(intencion, aviso) {
    estado.fichando = false;
    cancelarAuto();
    olvidarPersona();
    estado.intencion = intencion;
    if (estado.foto && intencion !== "cupon") FicFoto.abrir(); else FicFoto.cerrar();
    $("ficPinQue").textContent = QUE_ES[intencion] || "";
    $("ficPinQue").className = "fic-pin-que fic-pin-que--" + intencion;
    $("ficPinError").textContent = aviso || "";
    pintarPuntos();
    mostrar("ficPasoPin");
    aplazarVuelta();
  }

  function pintarPuntos() {
    var c = $("ficPuntos");
    c.innerHTML = "";
    var total = Math.max(largoEsperado() || 4, estado.pin.length);
    for (var i = 0; i < total; i++) {
      var d = document.createElement("span");
      d.className = "fic-punto-pin" + (i < estado.pin.length ? " lleno" : "");
      c.appendChild(d);
    }
  }

  function montarTeclado() {
    var t = $("ficTeclado");
    // Abajo: Cancelar · 0 · borrar. El 0 centrado, donde el pulgar lo busca.
    var teclas = ["1", "2", "3", "4", "5", "6", "7", "8", "9", "cancelar", "0", "borrar"];
    teclas.forEach(function (k) {
      var b = document.createElement("button");
      b.type = "button";
      b.className = "fic-tecla" + (k === "borrar" || k === "cancelar" ? " fic-tecla--aux" : "") + (k === "cancelar" ? " fic-tecla--texto" : "");
      b.setAttribute("aria-label", k === "borrar" ? "Borrar el último dígito" : k === "cancelar" ? "Cancelar" : k);
      b.textContent = k === "borrar" ? "⌫" : k === "cancelar" ? "Cancelar" : k;
      b.addEventListener("click", function () { pulsar(k); });
      t.appendChild(b);
    });
  }

  /**
   * Cuántos dígitos esperar. Sin saber quién es, se mira qué largos hay en el local
   * (`largosPin`): si todos los PIN tienen 4, entra al cuarto; si alguno es más largo, al cuarto
   * espera un momento por si sigue tecleando.
   */
  function largoEsperado() {
    var l = estado.largos || [4];
    return l.length === 1 ? l[0] : null;
  }

  var temporizadorAuto = null;
  function cancelarAuto() { if (temporizadorAuto) { clearTimeout(temporizadorAuto); temporizadorAuto = null; } }

  function pulsar(k) {
    aplazarVuelta();
    cancelarAuto();
    if (k === "cancelar") return volverAlInicio();
    $("ficPinError").textContent = "";
    if (k === "ok") { if (estado.pin.length >= 4) enviarPin(); return; }
    if (k === "borrar") { estado.pin = estado.pin.slice(0, -1); return pintarPuntos(); }
    if (estado.pin.length >= 6) return;
    estado.pin += k;
    pintarPuntos();
    var largo = largoEsperado();
    var max = Math.max.apply(null, estado.largos || [4]);
    if (largo) { if (estado.pin.length === largo) temporizadorAuto = setTimeout(enviarPin, 140); }
    else if (estado.pin.length >= max) temporizadorAuto = setTimeout(enviarPin, 140);
    else if (estado.pin.length >= 4) temporizadorAuto = setTimeout(enviarPin, 900);
  }

  function sacudir() { var caja = $("ficPuntos"); caja.classList.remove("mal"); void caja.offsetWidth; caja.classList.add("mal"); }

  function enviarPin() {
    cancelarAuto();
    if (estado.pin.length < 4) { $("ficPinError").textContent = "El PIN tiene 4 dígitos como mínimo."; return; }
    var pin = estado.pin;
    // La foto, AHORA: con la última cifra la persona está delante seguro.
    if (estado.foto && estado.intencion !== "cupon") FicFoto.capturar();
    $("ficTeclado").classList.add("comprobando");
    estado.pin = ""; pintarPuntos();
    api("/identificar", { method: "POST", body: JSON.stringify({ pin: pin }) })
      .then(function (r) {
        $("ficTeclado").classList.remove("comprobando");
        // Servidor caído: es como no tener línea. Un 401/429 no: eso es un «no».
        if (r.http >= 500) return pinSinConexion(pin);
        if (r.datos.varios) return elegirEntreVarios(r.datos.varios, pin, r.datos.error);
        if (!r.datos.ok) { $("ficPinError").textContent = r.datos.error || "PIN incorrecto. Vuelve a intentarlo."; sacudir(); return; }
        estado.sinLinea = false;
        trasIdentificar(r.datos, pin);
      })
      .catch(function () {
        $("ficTeclado").classList.remove("comprobando");
        pinSinConexion(pin);
      });
  }

  function trasIdentificar(d, pin) {
    estado.ticket = d.ticket;
    estado.worker = d.worker || estado.worker;
    estado.pinTemporal = !!d.pinTemporal;
    // PIN bueno y con internet: se guarda su huella para poder fichar si un día no hay línea.
    guardarHuella(estado.worker, pin);
    if (estado.intencion === "cupon") return abrirCupon();
    decidir(d.estado, d);
  }

  // Dos personas con el mismo PIN (de antes de exigir que fuera único): se elige entre ellas.
  function elegirEntreVarios(lista, pin, texto, sinLinea) {
    var cont = $("ficVarios"); cont.innerHTML = "";
    $("ficVariosTxt").textContent = texto || "Ese PIN lo tienen varias personas. Toca tu nombre.";
    lista.forEach(function (p) {
      var b = document.createElement("button");
      b.type = "button"; b.className = "fic-persona";
      b.innerHTML = '<span class="fic-inicial"></span><span><span class="fic-nombre"></span></span>';
      b.querySelector(".fic-inicial").textContent = iniciales(p.nombre);
      b.querySelector(".fic-nombre").textContent = p.nombre;
      b.addEventListener("click", function () {
        if (sinLinea) { estado.worker = { id: p.id, nombre: p.nombre }; return seguirSinConexion(); }
        api("/pin", { method: "POST", body: JSON.stringify({ worker_id: p.id, pin: pin }) }).then(function (r) {
          if (!r.datos.ok) { irAlPin(estado.intencion, r.datos.error || "PIN incorrecto."); return; }
          trasIdentificar(r.datos, pin);
        }).catch(function () { estado.worker = { id: p.id, nombre: p.nombre }; seguirSinConexion(); });
      });
      cont.appendChild(b);
    });
    mostrar("ficPasoVarios");
    aplazarVuelta();
  }

  // ── 3 · Qué hacer, según lo que pulsó y cómo está ─────────────────────────
  //   Llegada: fuera → entrada · en el descanso → vuelta · ya dentro → elegir.
  //   Salida:  dentro → «Me voy al descanso» o «He acabado mi turno» · en el descanso →
  //            «Vuelvo del descanso» o «He acabado» · sin llegada → elegir (queda para revisar).
  var A = {
    entrada: { tipo: "entrada", etiqueta: "Registrar mi llegada", principal: true },
    descanso: { tipo: "pausa_inicio", etiqueta: "Me voy al descanso", clase: "fic-accion--descanso" },
    vuelta: { tipo: "pausa_fin", etiqueta: "Vuelvo del descanso", principal: true },
    fin: { tipo: "salida", etiqueta: "He acabado mi turno", clase: "fic-accion--fin", principal: true },
  };
  function decidir(est, d) {
    d = d || {};
    var nombre = estado.worker && estado.worker.nombre;
    var sinLinea = estado.pinTablet ? " Sin conexión: se guarda en la tablet y se envía sola." : "";
    if (estado.intencion === "entrada") {
      if (est === "fuera") return fichar("entrada");
      if (est === "pausa") return fichar("pausa_fin");
      if (est === "dentro") return pintarAcciones(nombre, "Ya estás dentro" + (d.desde ? " desde las " + d.desde : "") + ". ¿Qué quieres hacer?" + sinLinea, [A.descanso, A.fin], d);
      return pintarAcciones(nombre, "Sin conexión no sé si ya habías llegado. Elige lo que vas a hacer." + sinLinea, [A.entrada, A.vuelta], d);
    }
    if (est === "dentro") return pintarAcciones(nombre, "¿Te vas al descanso o has acabado?" + sinLinea, [A.descanso, A.fin], d);
    if (est === "pausa") return pintarAcciones(nombre, "Estás en el descanso." + sinLinea, [A.vuelta, A.fin], d);
    if (est === "fuera") return pintarAcciones(nombre, "No consta tu llegada de hoy. Si has acabado, se guarda igual y tu encargado lo revisa.", [A.fin, A.entrada], d);
    return pintarAcciones(nombre, "¿Te vas al descanso o has acabado?" + sinLinea, [A.descanso, A.fin], d);
  }

  function iniciales(n) {
    var partes = String(n || "?").trim().split(/\s+/);
    return ((partes[0][0] || "") + (partes.length > 1 ? partes[1][0] : "")).toUpperCase();
  }
  function pintarQuien(prefijo, nombre) {
    $(prefijo + "Ini").textContent = iniciales(nombre);
    $(prefijo + "Nom").textContent = nombre || "";
  }

  function pintarAcciones(nombre, texto, acciones, d) {
    pintarQuien("ficAcc", nombre);
    $("ficHola").textContent = "Hola, " + primerNombre(nombre);
    $("ficEstado").textContent = texto;
    var cont = $("ficAcciones");
    cont.innerHTML = "";
    acciones.forEach(function (a) {
      var b = document.createElement("button");
      b.type = "button";
      b.className = "fic-accion" + (a.principal ? " fic-accion--principal" : "") + (a.clase ? " " + a.clase : "");
      b.textContent = a.etiqueta;
      b.addEventListener("click", function () {
        if (estado.fichando) return;
        if (estado.foto && (a.tipo === "entrada" || a.tipo === "salida")) FicFoto.capturar();
        fichar(a.tipo);
      });
      cont.appendChild(b);
    });
    pintarHoy((d && d.hoy) || [], d && d.jornada);
    var aviso = $("ficAvisoPin");
    aviso.classList.toggle("hidden", !estado.pinTemporal);
    if (estado.pinTemporal) aviso.textContent = "Tu PIN es el que te dio tu encargado. Cámbialo desde tu perfil cuando puedas.";
    mostrar("ficPasoAcciones");
    aplazarVuelta();
  }

  var NOMBRE_EVENTO = { entrada: "Llegada", salida: "Salida", pausa_inicio: "Descanso", pausa_fin: "Vuelta del descanso" };
  function pintarHoy(eventos, jornada) {
    var ul = $("ficHoy");
    ul.innerHTML = "";
    eventos.forEach(function (e) {
      var li = document.createElement("li");
      li.innerHTML = "<span></span><span></span>";
      li.children[0].textContent = NOMBRE_EVENTO[e.tipo] || e.tipo;
      li.children[1].textContent = e.hora;
      ul.appendChild(li);
    });
    if (jornada && jornada.minPresencia > 0) {
      var tot = document.createElement("li");
      tot.className = "fic-tot";
      tot.innerHTML = "<span>Hoy llevas</span><span></span>";
      tot.children[1].textContent = enHoras(jornada.minEfectivo);
      ul.appendChild(tot);
    }
  }

  function horaCorta(ms) { var d = new Date(ms); return String(d.getHours()).padStart(2, "0") + ":" + String(d.getMinutes()).padStart(2, "0"); }
  function primerNombre(n) { return String(n || "").trim().split(/\s+/)[0] || ""; }
  function enHoras(min) {
    var h = Math.floor((min || 0) / 60), m = (min || 0) % 60;
    return h ? h + " h " + String(m).padStart(2, "0") + " min" : m + " min";
  }

  function fichar(tipo) {
    estado.fichando = true;
    var trabajo = {
      id: "k" + Math.random().toString(36).slice(2, 10) + Date.now().toString(36),
      tipo: tipo, ticket: estado.ticket, nombre: estado.worker && estado.worker.nombre,
      // La hora del PULSO, no la del envío, corregida con el desfase del reloj de la tablet.
      ms: horaPulso(),
    };
    aplazarVuelta(OK_MS + 6000);
    // Solo al llegar y al acabar; los descansos, no. La confirmación no sale hasta tener la foto
    // (o saber que no hay cámara): así nadie se va antes. La hora ya está tomada arriba.
    var conFoto = estado.foto && (tipo === "entrada" || tipo === "salida");
    estado.fotoId = conFoto ? trabajo.id : null;
    if (!conFoto) { FicFoto.cerrar(); return mandar(tipo, trabajo); }
    FicFoto.usar(trabajo.id).then(function () { mandar(tipo, trabajo); });
  }
  function mandar(tipo, trabajo) {
    if (estado.pinTablet) {
      // Sin internet: directo a la cola, sin ticket. El servidor lo acepta marcado y la
      // jornada sale en revisión para el encargado.
      trabajo.ticket = null; trabajo.pinTablet = true; trabajo.workerId = estado.worker && estado.worker.id;
      return encolar(trabajo).then(function () { confirmar(tipo, { pendiente: true, hora: horaCorta(trabajo.ms), colaId: trabajo.id }); });
    }
    api("/evento", {
      method: "POST",
      body: JSON.stringify({ ticket: trabajo.ticket, tipo: tipo, cliente_id: trabajo.id, cliente_ms: trabajo.ms }),
    }).then(function (r) {
      if (r.datos.ok) return confirmar(tipo, r.datos);
      // 429 o fallo del servidor: el fichaje NO se pierde, se guarda y sube solo.
      if (r.http === 429 || r.http >= 500) { encolar(trabajo); return confirmar(tipo, { pendiente: true, hora: horaCorta(trabajo.ms), colaId: trabajo.id }); }
      // 409 = eso no cabe ahora (p. ej. llegar estando dentro). Se explica, no se encola.
      estado.fichando = false;
      if (estado.fotoId) FicFoto.olvidar(estado.fotoId);
      if (r.http === 401) return irAlPin(estado.intencion, "Han pasado un par de minutos. Vuelve a poner tu PIN.");
      $("ficEstado").textContent = r.datos.error || r.datos.mensaje || "No se pudo registrar.";
    }).catch(function () {
      encolar(trabajo);
      confirmar(tipo, { pendiente: true, hora: horaCorta(trabajo.ms), colaId: trabajo.id });
    });
  }

  var TEXTOS_OK = {
    entrada: { tit: "¡Hola, {n}!", antes: "Hemos registrado tu llegada a las" },
    salida: { tit: "¡Hasta luego, {n}!", antes: "Hemos registrado tu salida a las" },
    pausa_inicio: { tit: "¡Buen descanso, {n}!", antes: "Empiezas el descanso a las" },
    pausa_fin: { tit: "¡De vuelta, {n}!", antes: "Vuelves del descanso a las" },
  };
  function confirmar(tipo, d) {
    var nombre = estado.worker && estado.worker.nombre;
    var tx = TEXTOS_OK[tipo] || { tit: "Registrado", antes: "" };
    var aviso = !!(d.incidencia || d.pendiente);
    var tic = $("ficTic");
    tic.className = "fic-tic fic-tic--" + tipo + (aviso ? " fic-tic--aviso" : "");
    tic.textContent = aviso ? "!" : "✓";
    $("ficOkQuien").classList.toggle("hidden", !nombre);
    pintarQuien("ficOk", nombre);
    $("ficOkTitulo").textContent = tx.tit.replace("{n}", primerNombre(nombre) || "");
    $("ficOkAntes").textContent = tx.antes;
    $("ficOkHora").textContent = d.hora || "";
    $("ficOkMsg").textContent = d.pendiente
      ? "Sin conexión: tu fichaje está guardado en la tablet y se enviará solo."
      : (d.avisoPeriodo || d.mensaje || (tipo === "salida" && d.jornada ? "Hoy has hecho " + enHoras(d.jornada.minEfectivo) + "." : ""));
    // Lo que se acaba de hacer, por si pulsa «¡No soy yo!».
    estado.ultimo = { tipo: tipo, eventos: d.eventos || (d.evento ? [d.evento.id] : []), colaId: d.colaId || null, ticket: estado.ticket, fotoId: estado.fotoId };
    if (estado.fotoId) FicFoto.guardar(estado.fotoId, api);
    $("ficOkAceptar").classList.remove("hidden");
    mostrar("ficPasoOk");
    aplazarVuelta(OK_MS);
  }

  // «¡No soy yo!»: el PIN ha sacado a otra persona (o se ha equivocado de botón). Se deshace lo
  // que se acaba de fichar —anulado con su motivo, o quitado de la cola si aún no se había
  // enviado— y se vuelve a pedir el PIN.
  function noSoyYo() {
    var u = estado.ultimo, intencion = estado.intencion;
    if (!u) return irAlPin(intencion, "");
    if (u.fotoId) FicFoto.olvidar(u.fotoId);
    if (u.colaId) return desencolar(u.colaId).then(function () { irAlPin(intencion, "Anulado. Pon tu PIN."); });
    if (!u.eventos.length || !u.ticket) return irAlPin(intencion, "");
    api("/deshacer", { method: "POST", body: JSON.stringify({ ticket: u.ticket, eventos: u.eventos }) })
      .then(function (r) { irAlPin(intencion, r.datos.ok ? "Anulado. Pon tu PIN." : (r.datos.error || "No se pudo anular: avisa a tu encargado.")); })
      .catch(function () { irAlPin(intencion, "Sin conexión: no se pudo anular. Avisa a tu encargado."); });
  }

  // ── Fichar sin internet: el PIN lo comprueba la tablet ──────────────────────
  //
  // Cuando alguien acierta su PIN CON internet, la tablet guarda una huella de ese PIN:
  // PBKDF2 con la sal de ESTA tablet (el número no se guarda nunca). Con una sola sal por
  // tablet, sin línea basta con calcular la huella del PIN tecleado UNA vez y buscarla: así
  // se sabe quién es sin elegir nombre, igual que con internet.
  //
  // Las huellas solo son de la gente de ESTE local y se tiran solas en cuanto el servidor dice
  // que el PIN ha cambiado (`pinVer`) o que la persona ya no está. Quien nunca ha fichado con
  // internet en esta tablet no tiene huella.
  var PREFIJO_HUELLA = "__pin__", CLAVE_RELOJ = "__reloj__", CLAVE_SAL = "__sal__", ITERACIONES = 60000;
  var frenoLocal = { n: 0, hasta: 0 };   // el freno de intentos de la tablet, también sin línea

  function sutil() { return self.crypto && self.crypto.subtle ? self.crypto.subtle : null; }
  function aHex(buf) { return Array.prototype.map.call(new Uint8Array(buf), function (b) { return ("0" + b.toString(16)).slice(-2); }).join(""); }
  function deHex(h) { var a = new Uint8Array(h.length / 2); for (var i = 0; i < a.length; i++) a[i] = parseInt(h.substr(i * 2, 2), 16); return a; }
  function derivar(pin, salHex, it) {
    var c = sutil();
    if (!c) return Promise.reject(new Error("sin cripto"));
    return c.importKey("raw", new TextEncoder().encode(String(pin)), "PBKDF2", false, ["deriveBits"])
      .then(function (k) { return c.deriveBits({ name: "PBKDF2", salt: deHex(salHex), iterations: it, hash: "SHA-256" }, k, 256); })
      .then(aHex);
  }
  function leerInternos() {
    return conTienda("readonly", function (s) { return s.getAll(); }).then(function (l) { return l || []; }).catch(function () { return []; });
  }
  // La sal de la tablet: se crea la primera vez y no cambia.
  function salTablet() {
    return leerInternos().then(function (l) {
      var x = l.find(function (y) { return y.id === CLAVE_SAL; });
      if (x && x.sal) return x.sal;
      var a = new Uint8Array(16); self.crypto.getRandomValues(a);
      var sal = aHex(a);
      return conTienda("readwrite", function (s) { s.put({ id: CLAVE_SAL, ms: 0, sal: sal }); }).then(function () { return sal; });
    });
  }
  function guardarHuella(persona, pin) {
    if (!persona || !persona.pinVer || !sutil()) return;
    salTablet().then(function (sal) { return derivar(pin, sal, ITERACIONES); }).then(function (h) {
      return conTienda("readwrite", function (s) {
        s.put({ id: PREFIJO_HUELLA + persona.id, ms: 0, nombre: persona.nombre, huella: { ver: persona.pinVer, h: h } });
      });
    }).catch(function () { /* sin huella: sin internet esa persona tendrá que avisar, como antes */ });
  }
  function limpiarHuellas(equipo) {
    leerInternos().then(function (l) {
      var sobran = l.filter(function (x) {
        if (String(x.id).indexOf(PREFIJO_HUELLA) !== 0) return false;
        var wid = Number(String(x.id).slice(PREFIJO_HUELLA.length));
        var p = (equipo || []).find(function (q) { return Number(q.id) === wid; });
        return !p || !p.tienePin || !p.pinVer || !x.huella || !x.huella.h || x.huella.sal || p.pinVer !== x.huella.ver;
      });
      if (sobran.length) conTienda("readwrite", function (s) { sobran.forEach(function (x) { s.delete(x.id); }); });
    });
  }
  function guardarDesfase(ms) {
    if (!Number.isFinite(ms)) return;
    conTienda("readwrite", function (s) { s.put({ id: CLAVE_RELOJ, ms: 0, desfase: ms }); }).catch(function () {});
    desfaseGuardado = ms;
  }
  var desfaseGuardado = null;
  leerInternos().then(function (l) {
    var r = l.find(function (x) { return x.id === CLAVE_RELOJ; });
    if (r && Number.isFinite(r.desfase) && desfaseGuardado == null) { desfaseGuardado = r.desfase; pintarReloj(); pintarFecha(); }
  });
  // La hora buena para un fichaje: la del servidor si se conoce; si no, la de la tablet
  // corregida con el último desfase visto; y si tampoco, la de la tablet tal cual.
  function horaPulso() {
    var t = ahoraServidor();
    if (t != null) return Math.round(t);
    return Date.now() + (desfaseGuardado || 0);
  }

  function pinSinConexion(pin) {
    var noSePuede = "Sin conexión, y esta tablet todavía no tiene tu PIN guardado (se guarda la primera vez que fichas con internet). Apunta tu hora y dísela a tu encargado.";
    if (!sutil()) { $("ficPinError").textContent = noSePuede; return; }
    if (frenoLocal.hasta > Date.now()) { $("ficPinError").textContent = "Demasiados intentos. Espera unos minutos o avisa a tu encargado."; return; }
    Promise.all([leerInternos(), salTablet()]).then(function (res) {
      var l = res[0], sal = res[1];
      var huellas = l.filter(function (x) { return String(x.id).indexOf(PREFIJO_HUELLA) === 0 && x.huella && x.huella.h; });
      if (!huellas.length) { $("ficPinError").textContent = noSePuede; return; }
      return derivar(pin, sal, ITERACIONES).then(function (h) {
        var mios = huellas.filter(function (x) { return x.huella.h === h; });
        if (!mios.length) {
          frenoLocal.n++;
          if (frenoLocal.n >= 5) { frenoLocal.n = 0; frenoLocal.hasta = Date.now() + 5 * 60000; }
          $("ficPinError").textContent = "PIN incorrecto. Si es tu primera vez en esta tablet sin conexión, apunta tu hora y dísela a tu encargado.";
          sacudir();
          return;
        }
        frenoLocal.n = 0;
        estado.pinTablet = true; estado.ticket = null; estado.sinLinea = true;
        var personas = mios.map(function (x) { return { id: Number(String(x.id).slice(PREFIJO_HUELLA.length)), nombre: x.nombre || "" }; });
        if (estado.intencion === "cupon") { $("ficPinError").textContent = "Ahora mismo no hay conexión: no se puede validar el cupón."; return; }
        if (personas.length > 1) return elegirEntreVarios(personas, pin, "Ese PIN lo tienen varias personas. Toca tu nombre.", true);
        estado.worker = personas[0];
        seguirSinConexion();
      });
    }).catch(function () { $("ficPinError").textContent = noSePuede; });
  }

  // Sin línea no se sabe si está dentro o fuera: se deduce de lo que esta misma tablet tenga
  // en la cola de hoy. Si no hay nada, se pregunta.
  function seguirSinConexion() {
    estado.pinTablet = true;
    var w = estado.worker;
    return leerCola().then(function (cola) {
      var mios = cola.filter(function (t) { return Number(t.workerId) === Number(w.id) && t.ms > Date.now() - 16 * 3600000; });
      var ult = mios.length ? mios[mios.length - 1].tipo : null;
      var est = ult === "entrada" || ult === "pausa_fin" ? "dentro" : ult === "pausa_inicio" ? "pausa" : ult === "salida" ? "fuera" : null;
      if (est === "fuera" && estado.intencion === "salida") est = null;   // salir tras salir: que elija
      decidir(est, {});
    });
  }

  // ── Cola de pendientes ───────────────────────────────────────────────────
  // En IndexedDB, no en localStorage. Un fichaje perdido es, legalmente, un fichaje que
  // nunca ocurrió: la persona trabajó y no consta. localStorage se escribe de forma
  // síncrona, falla en silencio cuando no cabe y el navegador lo borra antes que la base
  // de datos cuando anda justo de espacio. Aquí la durabilidad no es un lujo.
  //
  // La hora del fichaje se guarda AL PULSAR, no al subir. Es la única forma de que una
  // salida de las 02:10 que sube a las nueve de la mañana quede registrada a las 02:10;
  // el servidor la marca como `kiosco_offline` para que se vea de dónde salió.
  var DB_NOMBRE = "fichar", DB_TIENDA = "cola", _db = null;

  function abrirDb() {
    return new Promise(function (resolve) {
      if (_db) return resolve(_db);
      if (!self.indexedDB) return resolve(null);
      var req;
      try { req = indexedDB.open(DB_NOMBRE, 1); } catch (e) { return resolve(null); }
      req.onupgradeneeded = function () {
        var db = req.result;
        if (!db.objectStoreNames.contains(DB_TIENDA)) db.createObjectStore(DB_TIENDA, { keyPath: "id" });
      };
      req.onsuccess = function () { _db = req.result; resolve(_db); };
      req.onerror = function () { resolve(null); };   // modo privado, cuota, etc.
    });
  }

  function conTienda(modo, fn) {
    return abrirDb().then(function (db) {
      if (!db) return respaldo(modo, fn);            // sin IndexedDB, localStorage
      return new Promise(function (resolve) {
        var tx = db.transaction(DB_TIENDA, modo);
        var res = fn(tx.objectStore(DB_TIENDA));
        tx.oncomplete = function () { resolve(res && res.result !== undefined ? res.result : res); };
        tx.onerror = tx.onabort = function () { resolve(null); };
      });
    });
  }

  // Respaldo para navegadores sin IndexedDB (o en modo privado). Peor, pero mejor que nada.
  function respaldo(modo, fn) {
    var lista = [];
    try { lista = JSON.parse(localStorage.getItem(COLA_KEY) || "[]"); } catch (e) { lista = []; }
    var falso = {
      add: function (v) { lista.push(v); },
      put: function (v) { lista = lista.filter(function (x) { return x.id !== v.id; }); lista.push(v); },
      delete: function (id) { lista = lista.filter(function (x) { return x.id !== id; }); },
      getAll: function () { return { result: lista.slice() }; },
    };
    var r = fn(falso);
    if (modo === "readwrite") { try { localStorage.setItem(COLA_KEY, JSON.stringify(lista)); } catch (e) { /* sin sitio */ } }
    return Promise.resolve(r && r.result !== undefined ? r.result : r);
  }

  function leerCola() {
    return conTienda("readonly", function (t) { return t.getAll(); }).then(function (l) {
      return (l || [])
        .filter(function (x) { return String(x.id).indexOf("__") !== 0; })   // plantilla, huellas, reloj: comparten tienda, no son fichajes
        .sort(function (a, b) { return a.ms - b.ms; });              // el orden ES la jornada
    });
  }
  function encolar(t) { return conTienda("readwrite", function (s) { s.add(t); }).then(refrescarCola); }
  function desencolar(id) { return conTienda("readwrite", function (s) { s.delete(id); }).then(refrescarCola); }

  function refrescarCola() { return leerCola().then(pintarCola); }
  // Una sola franja arriba. Los pendientes mandan sobre el aviso de "sin conexión": son lo
  // accionable, y decir las dos cosas a la vez en una tablet no cabe ni se lee.
  function pintarCola(c) {
    var n = (c || []).length;
    var texto = n ? (n === 1 ? "1 fichaje pendiente de enviar" : n + " fichajes pendientes de enviar")
      : estado.sinLinea ? "Sin conexión — se recupera sola en cuanto vuelva" : "";
    $("ficCola").classList.toggle("hidden", !texto);
    $("ficCola").textContent = texto;
  }

  // Se sube de uno en uno y EN ORDEN: si la salida entrara antes que la entrada, la máquina
  // de estados vería una salida sin entrada y generaría una incidencia que no existe.
  var subiendo = false;
  function subirCola() {
    if (subiendo) return Promise.resolve();
    subiendo = true;
    return leerCola().then(function (cola) {
      if (!cola.length) { subiendo = false; return pintarCola(cola); }
      var t = cola[0];
      return api("/evento", {
        method: "POST",
        // `offline: true` + la hora de CUANDO SE PULSÓ. El servidor la acepta con el ticket
        // caducado y marca el evento como diferido.
        body: JSON.stringify(t.pinTablet
          ? { pin_tablet: true, worker_id: t.workerId, tipo: t.tipo, cliente_id: t.id, cliente_ms: t.ms, offline: true }
          : { ticket: t.ticket, tipo: t.tipo, cliente_id: t.id, cliente_ms: t.ms, offline: true }),
      }).then(function (r) {
        subiendo = false;
        // 409 = el servidor lo ha valorado y dice que no cabe (o que la tablet tiene la
        // hora mal). Se quita de la cola porque reintentarlo daría siempre lo mismo, pero
        // el problema ya está anotado en el servidor para que lo vea una persona.
        // Si el servidor ha contestado, hay línea: se quita el aviso y se recupera la
        // lista de verdad, con los estados al día.
        if (estado.sinLinea) { estado.sinLinea = false; cargarEquipo(); }
        // 409: el servidor lo ha rechazado Y lo ha anotado en la auditoría (hora de la tablet
        // fuera de rango o no cabe en la jornada): reintentar daría lo mismo. 429/5xx: se queda.
        if (r.datos.ok || r.http === 409) return desencolar(t.id).then(subirCola);
      }).catch(function () { subiendo = false; });
    });
  }
  // Primero los fichajes y después sus fotos: una foto sin su fichaje no se puede guardar.
  function subirTodo() { return Promise.resolve(subirCola()).then(function () { return FicFoto.subir(api); }); }
  setInterval(subirTodo, 30000);
  window.addEventListener("online", subirTodo);

  // Migración de la cola vieja de localStorage, por si la tablet venía de la versión anterior.
  (function migrar() {
    var viejos = [];
    try { viejos = JSON.parse(localStorage.getItem(COLA_KEY) || "[]"); } catch (e) { return; }
    if (!viejos.length || !self.indexedDB) return;
    abrirDb().then(function (db) {
      if (!db) return;
      Promise.all(viejos.map(function (v) { return encolar({ id: v.id, tipo: v.tipo, ticket: v.ticket, ms: v.ms || Date.now(), nombre: v.nombre }); }))
        .then(function () { try { localStorage.removeItem(COLA_KEY); } catch (e) { /* da igual */ } });
    });
  })();

  // ── 5 · Validar un cupón ─────────────────────────────────────────────────
  /*
   * Se entra por el botón pequeño de la pantalla de inicio, y se pasa por el PIN igual que
   * para fichar: así el canje queda con el nombre de quien lo validó. El ticket que emite el
   * PIN es la credencial, tal cual — no hace falta ninguna otra.
   *
   * Leer un QR sin instalar nada: `BarcodeDetector`, que traen Chrome de Android y el de
   * escritorio. Donde no está —un iPad, Firefox— no se finge ni se carga una librería que
   * este proyecto no puede instalar: se teclea el código de ocho dígitos con el mismo teclado
   * del PIN. Y ese camino no es solo un apaño para navegadores viejos: sirve cuando la
   * pantalla del cliente está rota, cuando no tiene batería o cuando el QR viene en papel
   * arrugado, que pasa más de lo que parece.
   *
   * UN CANJE NO SE ENCOLA NUNCA. Los fichajes sí, porque perder uno es peor que retrasarlo;
   * un canje guardado para subir luego es un cupón que mientras tanto se puede gastar otra vez
   * en la otra tablet. Sin línea, aquí se dice que no se puede validar y se acabó.
   */
  var CUPON_LARGO = 8;
  var cam = { stream: null, detector: null, lazo: null };
  var cupon = { codigo: "", visto: null, enviando: false };

  function cuponOlvidar() {
    cupon.codigo = ""; cupon.visto = null; cupon.enviando = false;
    $("ficCuponError").textContent = "";
    $("ficCuponRes").classList.add("hidden");
    $("ficCuponPromos").innerHTML = "";
    $("ficCuponAcciones").innerHTML = "";
  }

  function pararCamara() {
    if (cam.lazo) { cancelAnimationFrame(cam.lazo); cam.lazo = null; }
    if (cam.stream) {
      cam.stream.getTracks().forEach(function (t) { try { t.stop(); } catch (e) { /* ya estaba */ } });
      cam.stream = null;
    }
    var v = $("ficVideo");
    if (v) { try { v.pause(); } catch (e) { /* da igual */ } v.srcObject = null; }
  }

  /** ¿Sabe este navegador leer un QR él solo? */
  function hayLector() {
    return typeof window.BarcodeDetector === "function" &&
           typeof navigator.mediaDevices === "object" && !!navigator.mediaDevices.getUserMedia;
  }

  function abrirCupon() {
    cuponOlvidar();
    $("ficCuponTit").textContent = "Enséñame el código";
    mostrar("ficPasoCupon");
    // Un poco más de margen que los 20 s de siempre: apuntar un móvil a la cámara con el
    // cliente buscando el mensaje en WhatsApp lleva lo suyo.
    aplazarVuelta(60000);
    if (hayLector()) arrancarCamara();
    else modoManual("Este navegador no lee QR. Escribe el código de ocho dígitos.");
  }

  function arrancarCamara() {
    $("ficScan").classList.remove("hidden");
    $("ficCuponManual").classList.add("hidden");
    $("ficCuponAlterna").textContent = "Escribir el código a mano";
    $("ficCuponAlterna").classList.remove("hidden");

    // Cámara FRONTAL: la tablet está clavada en la barra mirando hacia dentro, así que la de
    // delante es la que apunta a donde está el cliente.
    navigator.mediaDevices.getUserMedia({ video: { facingMode: "user", width: { ideal: 1280 } }, audio: false })
      .then(function (stream) {
        cam.stream = stream;
        var v = $("ficVideo");
        v.srcObject = stream;
        v.setAttribute("playsinline", "");
        return v.play();
      })
      .then(function () {
        try { cam.detector = new window.BarcodeDetector({ formats: ["qr_code"] }); }
        catch (e) { return modoManual("No se pudo encender el lector. Escribe el código."); }
        buscarQr();
      })
      .catch(function () {
        // Permiso denegado, cámara ocupada, sin HTTPS… No se insiste: hay otro camino.
        pararCamara();
        modoManual("No se puede usar la cámara. Escribe el código de ocho dígitos.");
      });
  }

  function buscarQr() {
    if (!cam.detector || !cam.stream) return;
    var v = $("ficVideo");
    cam.detector.detect(v).then(function (marcas) {
      if (marcas && marcas.length && marcas[0].rawValue) {
        // Vibra al leer: en una barra con ruido y las manos ocupadas, enterarse de que ha
        // pillado sin mirar la pantalla es la diferencia entre escanear una vez o cinco.
        if (navigator.vibrate) { try { navigator.vibrate(60); } catch (e) { /* da igual */ } }
        pararCamara();
        return verCupon(marcas[0].rawValue);
      }
      cam.lazo = requestAnimationFrame(buscarQr);
    }).catch(function () {
      cam.lazo = requestAnimationFrame(buscarQr);
    });
  }

  function modoManual(aviso) {
    pararCamara();
    $("ficScan").classList.add("hidden");
    $("ficCuponManual").classList.remove("hidden");
    $("ficCuponAlterna").classList.add("hidden");
    $("ficCuponError").textContent = aviso || "";
    cupon.codigo = "";
    pintarPuntosCupon();
    montarTecladoCupon();
    aplazarVuelta(60000);
  }

  function pintarPuntosCupon() {
    var c = $("ficCuponPuntos");
    c.innerHTML = "";
    for (var i = 0; i < CUPON_LARGO; i++) {
      var d = document.createElement("span");
      d.className = "fic-punto-pin" + (i < cupon.codigo.length ? " lleno" : "");
      c.appendChild(d);
    }
  }

  var tecladoCuponPuesto = false;
  function montarTecladoCupon() {
    if (tecladoCuponPuesto) return;
    tecladoCuponPuesto = true;
    var t = $("ficCuponTeclado");
    // Mismo dibujo que el del PIN: el hueco a la izquierda deja el 0 centrado y el borrar a
    // la derecha, donde el pulgar lo busca.
    ["1", "2", "3", "4", "5", "6", "7", "8", "9", "", "0", "borrar"].forEach(function (k) {
      if (k === "") { var hueco = document.createElement("span"); hueco.className = "fic-tecla-hueco"; t.appendChild(hueco); return; }
      var b = document.createElement("button");
      b.type = "button";
      b.className = "fic-tecla" + (k === "borrar" ? " fic-tecla--aux" : "");
      b.setAttribute("aria-label", k === "borrar" ? "Borrar el último dígito" : k);
      b.textContent = k === "borrar" ? "⌫" : k;
      b.addEventListener("click", function () { pulsarCupon(k); });
      t.appendChild(b);
    });
  }

  function pulsarCupon(k) {
    aplazarVuelta(60000);
    $("ficCuponError").textContent = "";
    if (k === "borrar") { cupon.codigo = cupon.codigo.slice(0, -1); return pintarPuntosCupon(); }
    if (cupon.codigo.length >= CUPON_LARGO) return;
    cupon.codigo += k;
    pintarPuntosCupon();
    // Entra solo al completarlo, como el PIN: aquí tampoco hay que buscar ningún botón.
    if (cupon.codigo.length === CUPON_LARGO) setTimeout(function () { verCupon(cupon.codigo); }, 140);
  }

  /** Comprobar SIN gastar. El camarero ve qué es y de quién antes de confirmar nada. */
  function verCupon(texto) {
    aplazarVuelta(60000);
    $("ficCuponError").textContent = "";
    api("/cupon/ver", { method: "POST", body: JSON.stringify({ ticket: estado.ticket, codigo: texto }) })
      .then(function (r) {
        if (r.http === 401) return reintentarPin();
        if (!r.datos.ok) return errorCupon(r.datos.error || "No se pudo comprobar.");
        cupon.visto = r.datos;
        pintarCupon(r.datos, texto);
      })
      .catch(function () {
        // Sin línea NO se valida. Ver el comentario de arriba: un canje en la cola se gasta
        // dos veces.
        errorCupon("Ahora mismo no hay conexión: no se puede validar. Inténtalo en un minuto.");
      });
  }

  function errorCupon(msg) {
    // Se quita la tarjeta del resultado anterior: si falla al confirmar, dejarla puesta
    // encima del visor hace pensar que el canje sí ha entrado.
    $("ficCuponRes").classList.add("hidden");
    $("ficCuponError").textContent = msg;
    cupon.codigo = "";
    if (!$("ficCuponManual").classList.contains("hidden")) pintarPuntosCupon();
    else if (hayLector()) arrancarCamara();      // sigue mirando: puede ser el QR de al lado
  }

  function reintentarPin() {
    // El ticket dura dos minutos. Si se ha pasado, se vuelve a pedir el PIN sin perder la
    // intención: al acertarlo se vuelve aquí solo.
    estado.ticket = null;
    $("ficPinError").textContent = "Han pasado un par de minutos. Vuelve a poner tu PIN.";
    mostrar("ficPasoPin");
    aplazarVuelta();
  }

  function pintarCupon(d, textoLeido) {
    $("ficScan").classList.add("hidden");
    $("ficCuponManual").classList.add("hidden");
    $("ficCuponAlterna").classList.add("hidden");
    $("ficCuponRes").classList.remove("hidden");

    var card = $("ficCuponCard");
    card.className = "fic-cupon-card " + (d.canjeable ? "ok" : "mal");
    $("ficCuponQue").textContent = d.clase === "carnet" ? "Cliente" : (d.promocion ? d.promocion.nombre : "Cupón");
    $("ficCuponQuien").textContent = d.titular || "";
    // El texto lo escribe el SERVIDOR: es el mismo módulo que decide si vale, así que aquí no
    // se puede contradecir. «Ya lo usó el 3 de septiembre a las 21:40» acaba la conversación;
    // un «no válido» a secas la empieza.
    $("ficCuponTxt").textContent = d.canjeable ? (d.promocion && d.promocion.descripcion ? d.promocion.descripcion : "") : d.texto;

    var promos = $("ficCuponPromos");
    var acciones = $("ficCuponAcciones");
    promos.innerHTML = ""; acciones.innerHTML = "";

    if (d.clase === "carnet" && d.canjeable) {
      // Un carnet no lleva promoción dentro: identifica a la persona. Lo que se le puede
      // aplicar se elige aquí, y las que ya ha gastado salen en gris, no desaparecen: si no,
      // el camarero no entiende por qué falta la que el cliente le está enseñando.
      var lista = d.promociones || [];
      if (!lista.length) {
        $("ficCuponTxt").textContent = "Ahora mismo no hay ninguna promoción para darle.";
      }
      lista.forEach(function (p) {
        var b = document.createElement("button");
        b.type = "button";
        b.className = "fic-cupon-promo" + (p.canjeable ? "" : " gastada");
        b.disabled = !p.canjeable;
        b.innerHTML = '<span class="fic-cupon-promo-n"></span><span class="fic-cupon-promo-t"></span>';
        b.querySelector(".fic-cupon-promo-n").textContent = p.nombre;
        b.querySelector(".fic-cupon-promo-t").textContent = p.canjeable ? (p.descripcion || "") : p.texto;
        b.addEventListener("click", function () { canjear(textoLeido, p.id); });
        promos.appendChild(b);
      });
    } else if (d.canjeable) {
      var ok = document.createElement("button");
      ok.type = "button";
      ok.className = "fic-accion fic-accion--principal";
      ok.textContent = "Confirmar";
      ok.addEventListener("click", function () { canjear(textoLeido, null); });
      acciones.appendChild(ok);
    }

    var otro = document.createElement("button");
    otro.type = "button";
    otro.className = "fic-accion";
    otro.textContent = d.canjeable ? "Cancelar" : "Probar otro";
    otro.addEventListener("click", function () { abrirCupon(); });
    acciones.appendChild(otro);
    aplazarVuelta(60000);
  }

  function canjear(textoLeido, promocionId) {
    if (cupon.enviando) return;                 // dos toques seguidos no son dos canjes
    cupon.enviando = true;
    aplazarVuelta(OK_MS + 500);
    api("/cupon/canjear", {
      method: "POST",
      body: JSON.stringify({
        ticket: estado.ticket, codigo: textoLeido, promocion_id: promocionId,
        // Mismo id de idempotencia que en los fichajes: si la respuesta se pierde por el
        // camino y se reintenta, el servidor reconoce que ya lo hizo y no lo cuenta dos veces.
        cliente_id: "c" + Math.random().toString(36).slice(2, 10) + Date.now().toString(36),
      }),
    }).then(function (r) {
      cupon.enviando = false;
      if (r.http === 401) return reintentarPin();
      if (!r.datos.ok) { pintarCupon({ canjeable: false, clase: "cupon", texto: r.datos.error || "No se pudo validar." }, textoLeido); return; }
      confirmacionCupon(r.datos);
    }).catch(function () {
      cupon.enviando = false;
      errorCupon("Se ha cortado la conexión. No se ha validado: vuelve a intentarlo.");
    });
  }

  function confirmacionCupon(d) {
    estado.ultimo = null;
    $("ficOkQuien").classList.add("hidden");
    $("ficOkAntes").textContent = "";
    $("ficTic").textContent = "✓";
    $("ficTic").className = "fic-tic";
    $("ficOkTitulo").textContent = d.promocion || "Validado";
    $("ficOkHora").textContent = d.titular || "";
    $("ficOkMsg").textContent = "Aplícaselo en el TPV.";
    mostrar("ficPasoOk");
    aplazarVuelta(OK_MS);
  }

  // ── Vista clara / oscura ─────────────────────────────────────────────────
  // Se guarda en la tablet (no en el servidor): es cosa de dónde está colgada y de la luz del
  // local. Sin elección guardada, la del sistema de la tablet.
  var TEMA_KEY = "fic_tema";
  function temaGuardado() { try { return localStorage.getItem(TEMA_KEY); } catch (e) { return null; } }
  function temaSistema() { return self.matchMedia && matchMedia("(prefers-color-scheme: light)").matches ? "claro" : "oscuro"; }
  function aplicarTema(t) {
    var claro = t === "claro";
    document.body.classList.toggle("fic-claro", claro);
    var b = $("ficTema");
    if (b) { b.textContent = claro ? "☾" : "☀"; b.setAttribute("aria-label", claro ? "Cambiar a vista oscura" : "Cambiar a vista clara"); }
    var meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute("content", claro ? "#f4f1ea" : "#2c4a3e");
  }
  aplicarTema(temaGuardado() || temaSistema());
  $("ficTema").addEventListener("click", function () {
    var nuevo = document.body.classList.contains("fic-claro") ? "oscuro" : "claro";
    try { localStorage.setItem(TEMA_KEY, nuevo); } catch (e) { /* sin sitio: dura hasta recargar */ }
    aplicarTema(nuevo);
  });
  if (self.matchMedia) {
    var mq = matchMedia("(prefers-color-scheme: light)");
    var alCambiar = function () { if (!temaGuardado()) aplicarTema(temaSistema()); };
    if (mq.addEventListener) mq.addEventListener("change", alCambiar); else if (mq.addListener) mq.addListener(alCambiar);
  }

  // ── Arranque ─────────────────────────────────────────────────────────────
  montarTeclado();
  refrescarCola();
  // El service worker solo sirve para que la pantalla siga abriéndose sin línea. No cachea
  // ninguna respuesta de la API: un listado de ayer diría que está dentro quien ya se fue.
  if ("serviceWorker" in navigator) {
    navigator.serviceWorker.register("/fichar-sw.js").catch(function () { /* http, modo privado… */ });
  }
  $("ficLlegada").addEventListener("click", function () { irAlPin("entrada"); });
  $("ficSalida").addEventListener("click", function () { irAlPin("salida"); });
  $("ficSalir").addEventListener("click", volverAlInicio);
  $("ficOkAceptar").addEventListener("click", volverAlInicio);
  $("ficOkNoSoy").addEventListener("click", noSoyYo);
  // En la pantalla de elegir aún no se ha fichado nada: «no soy yo» es volver a poner el PIN.
  $("ficAccNoSoy").addEventListener("click", function () { irAlPin(estado.intencion, ""); });
  $("ficVariosCancelar").addEventListener("click", volverAlInicio);
  $("ficCuponVolver").addEventListener("click", volverAlInicio);
  $("ficCuponAlterna").addEventListener("click", function () { modoManual(""); });

  /*
   * El botón de validar cupones.
   *
   * Solo aparece si el navegador puede hacer algo con él, y siempre puede: o lee QR con la
   * cámara, o se teclea el código. Lo que hace al pulsarlo es solo cambiar la INTENCIÓN —no
   * salta a ninguna pantalla— porque el siguiente paso es el mismo de siempre: di quién eres
   * y pon tu PIN. Así el canje queda firmado y el camino a fichar no cambia ni un toque.
   */
  // Fuera de la pantalla desde dic 2026 (Uriel: ya no se validan clientes en la tablet). Para
  // volver a tenerlo basta con poner otra vez el botón `ficAbrirCupon` en fichar.html.
  var abrir = $("ficAbrirCupon");
  if (abrir) {
    abrir.hidden = false;
    abrir.addEventListener("click", function () { irAlPin("cupon"); });
  }
  // Teclado físico, por si la tablet lleva uno acoplado.
  document.addEventListener("keydown", function (e) {
    if ($("ficPasoPin").classList.contains("hidden")) return;
    if (/^\d$/.test(e.key)) pulsar(e.key);
    else if (e.key === "Backspace") pulsar("borrar");
    else if (e.key === "Enter") pulsar("ok");
  });
  // Al despertar la tablet, la hora del servidor puede estar vieja: se recarga la lista.
  document.addEventListener("visibilitychange", function () { if (!document.hidden) volverAlInicio(); });

  // Lo que se corrige desde el panel o se ficha en otra tablet del local llega solo.
  setInterval(function () {
    if (TOKEN && !document.hidden && document.body.classList.contains("fic-en-inicio")) cargarEquipo();
  }, 60000);

  mostrar("ficPasoInicio");
  pintarFecha();
  if (!TOKEN) pintarVacio("Falta el enlace del dispositivo. Pídeselo a tu encargado.");
  else cargarEquipo();
})();
