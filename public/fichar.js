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
                 intencion: "fichar",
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
    $("ficReloj").textContent = String(d.getHours()).padStart(2, "0") + ":" + String(d.getMinutes()).padStart(2, "0");
  }
  setInterval(pintarReloj, 10000);

  // ── Red ──────────────────────────────────────────────────────────────────
  function api(ruta, opciones) {
    return fetch("/api/fichar/" + encodeURIComponent(TOKEN) + ruta, Object.assign({
      headers: { "Content-Type": "application/json" },
    }, opciones || {})).then(function (r) {
      return r.json().then(function (j) { return { http: r.status, datos: j }; });
    });
  }

  // ── Pasos ────────────────────────────────────────────────────────────────
  function mostrar(id) {
    ["ficPasoQuien", "ficPasoPin", "ficPasoAcciones", "ficPasoCupon", "ficPasoOk"].forEach(function (p) {
      $(p).classList.toggle("hidden", p !== id);
    });
  }
  function aplazarVuelta(ms) {
    clearTimeout(temporizadorVuelta);
    temporizadorVuelta = setTimeout(volverAlInicio, ms || VUELTA_MS);
  }
  function volverAlInicio() {
    clearTimeout(temporizadorVuelta);
    // Se borra TODO: esta pantalla la ve el siguiente que pase por la barra.
    estado.ticket = null; estado.worker = null; estado.pin = ""; estado.pinTemporal = false; estado.pinTablet = false;
    // La cámara se apaga SIEMPRE al salir de la pantalla del cupón: es una tablet pública en
    // la barra, y un vídeo encendido que nadie mira es lo que no puede pasar (y además se
    // come la batería).
    pararCamara();
    cuponOlvidar();
    // También del DOM: el nombre se queda escrito en la pantalla del PIN aunque esté
    // oculta, y esta tablet la ve todo el que pase por la barra.
    $("ficPinNombre").textContent = "";
    $("ficPinError").textContent = "";
    $("ficHola").textContent = "";
    $("ficHoy").innerHTML = "";
    pintarPuntos();
    estado.intencion = "fichar";
    var abrirCup = $("ficAbrirCupon");
    if (abrirCup) { abrirCup.classList.remove("on"); abrirCup.textContent = "Validar cupón de cliente"; }
    var tit = document.querySelector("#ficPasoQuien .fic-titulo");
    if (tit) tit.textContent = "¿Quién eres?";
    mostrar("ficPasoQuien");
    cargarEquipo();
  }

  // ── 1 · Quién eres ───────────────────────────────────────────────────────
  /**
   * La plantilla se pinta ANTES de que conteste el servidor.
   *
   * En una tablet clavada en la barra, con el wifi del local, esperar a la respuesta eran
   * uno o dos segundos de pantalla negra cada vez que alguien iba a fichar. Los nombres ya
   * están guardados de la última vez y cambian una vez cada varios meses: se enseñan de
   * inmediato y se corrigen cuando llega la respuesta de verdad.
   *
   * Lo que NO se pinta de la caché son los estados (dentro/fuera/pausa): un «dentro» de
   * ayer diría que sigue trabajando quien ya se fue. Sin respuesta, nadie tiene estado.
   */
  function pintarDesdeCache() {
    if (estado.equipo.length) return Promise.resolve();
    return leerPlantilla().then(function (g) {
      if (!g || estado.equipo.length) return;
      estado.local = g.local;
      estado.equipo = g.equipo.map(function (p) { return { id: p.id, nombre: p.nombre, tienePin: p.tienePin, pinLen: p.pinLen, estado: null }; });
      $("ficLocal").textContent = g.local;
      $("ficDisp").textContent = g.dispositivo || "";
      pintarEquipo();
    }).catch(function () {});
  }

  function cargarEquipo() {
    pintarDesdeCache();
    api("").then(function (r) {
      if (!r.datos.ok) return pintarVacio(r.datos.error || "Este dispositivo no está dado de alta.");
      estado.equipo = r.datos.equipo || [];
      estado.local = r.datos.local;
      estado.sinLinea = false;
      reloj.servidorMs = r.datos.servidorMs; reloj.refMs = performance.now();
      guardarDesfase(r.datos.servidorMs - Date.now());
      limpiarHuellas(estado.equipo);
      $("ficLocal").textContent = r.datos.local;
      $("ficDisp").textContent = r.datos.dispositivo || "";
      pintarReloj();
      pintarEquipo();
      pintarDia(r.datos.reservas);
      // Se guarda la PLANTILLA (nombres y quién tiene PIN), nunca el estado. Un
      // "dentro/fuera" de ayer diría que sigue trabajando quien ya se fue, y esa pantalla
      // sería mentira; los nombres, en cambio, cambian una vez cada varios meses.
      guardarPlantilla({ local: r.datos.local, dispositivo: r.datos.dispositivo,
        equipo: estado.equipo.map(function (p) { return { id: p.id, nombre: p.nombre, tienePin: p.tienePin, pinLen: p.pinLen, pinVer: p.pinVer }; }) });
      subirCola();
    }).catch(function () {
      // Sin línea se enseña la plantilla guardada, sin estados: la pantalla en blanco no
      // ayuda a nadie, y quien ya tenga sesión abierta puede seguir fichando.
      leerPlantilla().then(function (guardada) {
        if (!guardada) return pintarVacio("Sin conexión con el servidor. Los fichajes pendientes se enviarán solos.");
        estado.sinLinea = true;
        estado.local = guardada.local;
        estado.equipo = guardada.equipo.map(function (p) { return { id: p.id, nombre: p.nombre, tienePin: p.tienePin, pinLen: p.pinLen, estado: "fuera" }; });
        $("ficLocal").textContent = guardada.local;
        $("ficDisp").textContent = guardada.dispositivo || "";
        pintarEquipo();
        // Las reservas NO se guardan para el modo sin línea, por lo mismo que no se guardan
        // los estados: una agenda de ayer no se distingue de la de hoy mirando la pantalla, y
        // organizar el servicio con las mesas del día anterior es peor que no ver ninguna.
        pintarDia(null);
      });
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
      var fila = document.createElement("div");
      fila.className = "fic-res";
      var hora = document.createElement("span");
      hora.className = "fic-res-hora";
      hora.textContent = r.hora || "--:--";
      var pax = document.createElement("span");
      pax.className = "fic-res-pax";
      pax.textContent = r.personas || "?";
      var nom = document.createElement("span");
      nom.className = "fic-res-nom";
      // textContent y no innerHTML: el nombre lo escribe quien coge el teléfono y acaba en
      // una pantalla pública. No se construye HTML con texto de fuera, nunca.
      nom.textContent = r.nombre || "Sin nombre";
      fila.appendChild(hora); fila.appendChild(pax); fila.appendChild(nom);
      // El turno solo viene cuando quedan mesas de más de uno; la barra, solo en Blanes.
      [r.turno, r.barra].forEach(function (t) {
        if (!t) return;
        var e = document.createElement("span");
        e.className = "fic-res-eti";
        e.textContent = t;
        fila.appendChild(e);
      });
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
      return fila && fila.plantilla && fila.plantilla.equipo && fila.plantilla.equipo.length ? fila.plantilla : null;
    }).catch(function () { return null; });
  }

  function pintarVacio(texto) {
    $("ficEquipo").innerHTML = "";
    $("ficVacio").textContent = texto;
    $("ficVacio").classList.remove("hidden");
  }

  var ETIQUETA_ESTADO = { dentro: "Dentro", pausa: "En pausa", fuera: "" };
  function pintarEquipo() {
    var cont = $("ficEquipo");
    cont.innerHTML = "";
    $("ficVacio").classList.toggle("hidden", estado.equipo.length > 0);
    if (!estado.equipo.length) {
      $("ficVacio").textContent = "Todavía no hay nadie con PIN en " + estado.local +
        ". Los PINes se asignan desde el panel, en Fichajes.";
    }
    refrescarCola();   // el aviso de arriba cambia si estamos sin línea
    estado.equipo.forEach(function (p) {
      var b = document.createElement("button");
      b.type = "button";
      b.className = "fic-persona";
      b.disabled = !p.tienePin;
      var partes = String(p.nombre || "?").trim().split(/\s+/);
      var iniciales = (partes[0][0] || "") + (partes.length > 1 ? partes[1][0] : "");
      b.innerHTML =
        '<span class="fic-inicial"></span>' +
        '<span><span class="fic-nombre"></span>' +
        '<span class="fic-sub"><span class="fic-punto"></span><span class="fic-sub-txt"></span></span></span>';
      b.querySelector(".fic-inicial").textContent = iniciales.toUpperCase();
      b.querySelector(".fic-nombre").textContent = p.nombre;
      var texto = p.tienePin ? (ETIQUETA_ESTADO[p.estado] || "") : "sin PIN";
      b.querySelector(".fic-punto").className = "fic-punto " + p.estado;
      b.querySelector(".fic-sub-txt").textContent = texto;
      // Quien está fuera no lleva ni punto ni texto: la lista se lee de un vistazo
      // porque solo destacan los que están trabajando.
      if (!texto) b.querySelector(".fic-sub").style.display = "none";
      b.addEventListener("click", function () { irAlPin(p); });
      cont.appendChild(b);
    });
  }

  // ── 2 · PIN ──────────────────────────────────────────────────────────────
  function irAlPin(persona) {
    cancelarAuto();
    estado.worker = persona; estado.pin = "";
    $("ficPinNombre").textContent = persona.nombre;
    $("ficPinError").textContent = "";
    pintarPuntos();
    mostrar("ficPasoPin");
    aplazarVuelta();
  }

  function pintarPuntos() {
    var c = $("ficPuntos");
    c.innerHTML = "";
    // Se pintan TODOS los huecos, no solo los llenos: así se ve cuántos faltan sin contar.
    var total = largoEsperado() || Math.max(4, estado.pin.length);
    for (var i = 0; i < total; i++) {
      var d = document.createElement("span");
      d.className = "fic-punto-pin" + (i < estado.pin.length ? " lleno" : "");
      c.appendChild(d);
    }
  }

  function montarTeclado() {
    var t = $("ficTeclado");
    // Ya no hay tecla «Entrar»: se entra solo al completar el PIN. El hueco que deja se
    // rellena centrando el cero, que es donde el pulgar lo busca.
    // El hueco a la IZQUIERDA: así el 0 queda centrado y el borrar a la derecha, que es
    // donde los tiene cualquier teclado numérico de móvil. Al revés el 0 se descoloca.
    var teclas = ["1", "2", "3", "4", "5", "6", "7", "8", "9", "", "0", "borrar"];
    teclas.forEach(function (k) {
      if (k === "") { var hueco = document.createElement("span"); hueco.className = "fic-tecla-hueco"; t.appendChild(hueco); return; }
      var b = document.createElement("button");
      b.type = "button";
      b.className = "fic-tecla" + (k === "borrar" ? " fic-tecla--aux" : "");
      b.setAttribute("aria-label", k === "borrar" ? "Borrar el último dígito" : k);
      b.textContent = k === "borrar" ? "⌫" : k;
      b.addEventListener("click", function () { pulsar(k); });
      t.appendChild(b);
    });
  }

  /**
   * Cuántos dígitos tiene el PIN de quien está tecleando.
   *
   * Lo dice el servidor (`pinLen`). A quien todavía no lo tenga guardado —los PINes de
   * antes de esto— se le trata como de 4, que es lo normal, y se le da un respiro: si sigue
   * tecleando un quinto dígito antes de que salte, se cancela el envío. Así nadie gasta un
   * intento de los cinco por una prisa del programa.
   */
  function largoEsperado() {
    var n = estado.worker && Number(estado.worker.pinLen);
    return n >= 4 && n <= 6 ? n : null;
  }

  var temporizadorAuto = null;
  function cancelarAuto() { if (temporizadorAuto) { clearTimeout(temporizadorAuto); temporizadorAuto = null; } }

  function pulsar(k) {
    aplazarVuelta();
    cancelarAuto();
    $("ficPinError").textContent = "";
    if (k === "borrar") { estado.pin = estado.pin.slice(0, -1); return pintarPuntos(); }
    if (estado.pin.length >= 6) return;
    estado.pin += k;
    pintarPuntos();

    // ENTRA SOLO. Nadie tiene que buscar un botón con las manos mojadas.
    var largo = largoEsperado();
    if (largo) {
      if (estado.pin.length === largo) temporizadorAuto = setTimeout(enviarPin, 140);   // deja ver el último punto
    } else if (estado.pin.length === 6) {
      temporizadorAuto = setTimeout(enviarPin, 140);                                    // el máximo: no cabe más
    } else if (estado.pin.length === 4) {
      temporizadorAuto = setTimeout(enviarPin, 900);                                    // sin longitud conocida, con respiro
    }
  }

  function enviarPin() {
    cancelarAuto();
    if (estado.pin.length < 4) { $("ficPinError").textContent = "El PIN tiene 4 dígitos como mínimo."; return; }
    var pin = estado.pin;
    // Se bloquea el teclado mientras se comprueba: dos envíos gastarían dos intentos.
    $("ficTeclado").classList.add("comprobando");
    estado.pin = ""; pintarPuntos();
    api("/pin", { method: "POST", body: JSON.stringify({ worker_id: estado.worker.id, pin: pin }) })
      .then(function (r) {
        $("ficTeclado").classList.remove("comprobando");
        // Servidor caído (o su base): es como no tener línea. Un 401/429 no: eso es un «no».
        if (r.http >= 500) return pinSinConexion(pin);
        if (!r.datos.ok) {
          $("ficPinError").textContent = r.datos.error || "PIN incorrecto.";
          // Un temblor corto: se nota sin leer, que es lo que hace falta con prisa.
          var caja = $("ficPuntos"); caja.classList.remove("mal"); void caja.offsetWidth; caja.classList.add("mal");
          return;
        }
        estado.ticket = r.datos.ticket;
        estado.pinTemporal = !!r.datos.pinTemporal;
        // PIN bueno y con internet: se guarda su huella para poder fichar si mañana no hay línea.
        guardarHuella(estado.worker, pin);
        estado.sinLinea = false;
        // Aquí se separan los dos caminos. El ticket es el mismo —prueba que esta persona
        // tecleó su PIN en esta tablet— y sirve igual para fichar que para validar.
        if (estado.intencion === "cupon") abrirCupon();
        else pintarAcciones(r.datos);
      })
      .catch(function () {
        $("ficTeclado").classList.remove("comprobando");
        // Sin línea el servidor no puede comprobar el PIN. Lo comprueba la tablet contra la
        // huella que guardó la última vez que esta persona fichó con internet; si no la tiene,
        // se dice qué hacer. Nunca se deja entrar sin comprobar nada.
        pinSinConexion(pin);
      });
  }

  // ── 3 · Fichar ───────────────────────────────────────────────────────────
  var TEXTO_ESTADO = {
    fuera: "Ahora mismo no estás fichado.",
    dentro: "Estás dentro.",
    pausa: "Estás en pausa.",
  };

  function pintarAcciones(d) {
    $("ficHola").textContent = "Hola, " + primerNombre(d.nombre || (estado.worker && estado.worker.nombre));
    $("ficEstado").textContent = TEXTO_ESTADO[d.estado] || "";
    var cont = $("ficAcciones");
    cont.innerHTML = "";
    (d.acciones || []).forEach(function (a) {
      var b = document.createElement("button");
      b.type = "button";
      b.className = "fic-accion" + (a.principal ? " fic-accion--principal" : "") + (a.tipo === "salida" ? " fic-accion--salir" : "");
      b.textContent = a.etiqueta;
      b.addEventListener("click", function () { fichar(a.tipo); });
      cont.appendChild(b);
    });
    pintarHoy(d.hoy || [], d.jornada);
    var aviso = $("ficAvisoPin");
    aviso.classList.toggle("hidden", !estado.pinTemporal);
    if (estado.pinTemporal) aviso.textContent = "Tu PIN es el que te dio tu encargado. Cámbialo desde tu perfil cuando puedas.";
    mostrar("ficPasoAcciones");
    aplazarVuelta();
  }

  var NOMBRE_EVENTO = { entrada: "Entrada", salida: "Salida", pausa_inicio: "Pausa", pausa_fin: "Vuelta de pausa" };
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
    var trabajo = {
      id: "k" + Math.random().toString(36).slice(2, 10) + Date.now().toString(36),
      tipo: tipo, ticket: estado.ticket, nombre: estado.worker && estado.worker.nombre,
      // La hora del PULSO, no la del envío. Si esto se queda en la cola seis horas, es la
      // única forma de que quede registrado a la hora en que ocurrió de verdad. Corregida con
      // el desfase del reloj de la tablet respecto al servidor, si se conoce.
      ms: horaPulso(),
    };
    aplazarVuelta(OK_MS + 500);
    if (estado.pinTablet) {
      // Sin internet: directo a la cola, sin ticket. El servidor lo acepta marcado y la
      // jornada sale en revisión para el encargado.
      trabajo.ticket = null; trabajo.pinTablet = true; trabajo.workerId = estado.worker && estado.worker.id;
      return encolar(trabajo).then(function () { confirmar(tipo, { pendiente: true, hora: horaCorta(trabajo.ms) }); });
    }
    api("/evento", {
      method: "POST",
      body: JSON.stringify({ ticket: trabajo.ticket, tipo: tipo, cliente_id: trabajo.id, cliente_ms: trabajo.ms }),
    }).then(function (r) {
      if (r.datos.ok) return confirmar(tipo, r.datos);
      // 429 (mucha gente a la vez) o un fallo del servidor: el fichaje NO se pierde. Se guarda
      // en la tablet con la hora del pulso y sube solo, igual que sin conexión.
      if (r.http === 429 || r.http >= 500) { encolar(trabajo); return confirmar(tipo, { pendiente: true, hora: horaCorta(trabajo.ms) }); }
      // 409 = la máquina de estados dice que eso no cabe (p. ej. entrar estando dentro).
      // No es un fallo de red: NO se encola, se explica.
      $("ficEstado").textContent = r.datos.error || r.datos.mensaje || "No se pudo registrar.";
      if (r.datos.acciones) pintarAcciones({ estado: r.datos.estado, acciones: r.datos.acciones, nombre: trabajo.nombre });
    }).catch(function () {
      // Aquí sí: se cayó la red. Se guarda y se reintenta solo.
      encolar(trabajo);
      confirmar(tipo, { pendiente: true, hora: horaCorta(trabajo.ms) });
    });
  }

  function confirmar(tipo, d) {
    var tic = $("ficTic");
    var aviso = !!(d.incidencia || d.pendiente);
    tic.className = "fic-tic" + (aviso ? " fic-tic--aviso" : "");
    tic.textContent = aviso ? "!" : "✓";
    $("ficOkTitulo").textContent = {
      entrada: "Entrada registrada", salida: "Hasta luego",
      pausa_inicio: "Pausa registrada", pausa_fin: "Vuelta registrada",
    }[tipo] || "Registrado";
    $("ficOkHora").textContent = d.hora || "";
    $("ficOkMsg").textContent = d.pendiente
      ? "Sin conexión: tu fichaje está guardado en la tablet y se enviará solo. La hora buena es esta."
      : (d.mensaje || (tipo === "salida" && d.jornada ? "Hoy has hecho " + enHoras(d.jornada.minEfectivo) + "." : ""));
    mostrar("ficPasoOk");
    aplazarVuelta(OK_MS);
  }

  // ── Fichar sin internet: el PIN lo comprueba la tablet ──────────────────────
  //
  // Cuando alguien teclea su PIN CON internet y es correcto, la tablet guarda una huella de
  // ese PIN (PBKDF2 con sal aleatoria: el número no se guarda nunca). Si otro día no hay
  // línea, compara el PIN con esa huella y, si coincide, deja fichar. Ese fichaje va a la
  // cola sin ticket y el servidor lo guarda marcado: la jornada sale en revisión.
  //
  // Las huellas solo son de la gente de ESTE local (es la lista que da el servidor) y se
  // tiran solas en cuanto el servidor dice que el PIN ha cambiado (`pinVer`) o que la
  // persona ya no está. Quien nunca ha fichado con internet en esta tablet no tiene huella.
  var PREFIJO_HUELLA = "__pin__", CLAVE_RELOJ = "__reloj__", ITERACIONES = 60000;
  var fallosLocales = {};   // por persona: { n, hasta } — el freno de intentos, también sin línea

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
  function guardarHuella(persona, pin) {
    if (!persona || !persona.pinVer || !sutil()) return;
    var sal = new Uint8Array(16); self.crypto.getRandomValues(sal);
    var salHex = aHex(sal);
    derivar(pin, salHex, ITERACIONES).then(function (h) {
      return conTienda("readwrite", function (s) {
        s.put({ id: PREFIJO_HUELLA + persona.id, ms: 0, huella: { ver: persona.pinVer, sal: salHex, it: ITERACIONES, h: h } });
      });
    }).catch(function () { /* sin huella: sin internet esa persona tendrá que avisar, como antes */ });
  }
  function leerInternos() {
    return conTienda("readonly", function (s) { return s.getAll(); }).then(function (l) { return l || []; }).catch(function () { return []; });
  }
  function limpiarHuellas(equipo) {
    leerInternos().then(function (l) {
      var sobran = l.filter(function (x) {
        if (String(x.id).indexOf(PREFIJO_HUELLA) !== 0) return false;
        var wid = Number(String(x.id).slice(PREFIJO_HUELLA.length));
        var p = (equipo || []).find(function (q) { return Number(q.id) === wid; });
        return !p || !p.tienePin || !p.pinVer || !x.huella || p.pinVer !== x.huella.ver;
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
    if (r && Number.isFinite(r.desfase) && desfaseGuardado == null) { desfaseGuardado = r.desfase; pintarReloj(); }
  });
  // La hora buena para un fichaje: la del servidor si se conoce; si no, la de la tablet
  // corregida con el último desfase visto; y si tampoco, la de la tablet tal cual.
  function horaPulso() {
    var t = ahoraServidor();
    if (t != null) return Math.round(t);
    return Date.now() + (desfaseGuardado || 0);
  }

  function pinSinConexion(pin) {
    var w = estado.worker;
    var noSePuede = "Sin conexión, y esta tablet todavía no tiene tu PIN guardado (se guarda la primera vez que fichas con internet). Apunta tu hora y dísela a tu encargado.";
    if (!w || !sutil()) { $("ficPinError").textContent = noSePuede; return; }
    var f = fallosLocales[w.id];
    if (f && f.hasta > Date.now()) {
      $("ficPinError").textContent = "Demasiados intentos. Espera unos minutos o avisa a tu encargado.";
      return;
    }
    leerInternos().then(function (l) {
      var x = l.find(function (y) { return y.id === PREFIJO_HUELLA + w.id; });
      if (!x || !x.huella) { $("ficPinError").textContent = noSePuede; return; }
      return derivar(pin, x.huella.sal, x.huella.it || ITERACIONES).then(function (h) {
        if (!estado.worker || estado.worker.id !== w.id) return;   // se ha ido de la pantalla
        if (h !== x.huella.h) {
          var g = fallosLocales[w.id] = fallosLocales[w.id] || { n: 0, hasta: 0 };
          g.n++;
          if (g.n >= 5) { g.n = 0; g.hasta = Date.now() + 5 * 60000; }
          $("ficPinError").textContent = "PIN incorrecto.";
          var caja = $("ficPuntos"); caja.classList.remove("mal"); void caja.offsetWidth; caja.classList.add("mal");
          return;
        }
        delete fallosLocales[w.id];
        estado.pinTablet = true; estado.ticket = null; estado.sinLinea = true;
        if (estado.intencion === "cupon") {
          // Un canje necesita al servidor (ver «Validar un cupón»): sin línea no se valida.
          $("ficPinError").textContent = "Ahora mismo no hay conexión: no se puede validar el cupón.";
          return;
        }
        return accionesSinConexion(w);
      });
    }).catch(function () { $("ficPinError").textContent = noSePuede; });
  }

  // Sin línea no se sabe si está dentro o fuera: se deduce de lo que esta misma tablet tenga
  // en la cola de hoy, y si no hay nada se ofrecen las cuatro acciones.
  function accionesSinConexion(w) {
    return leerCola().then(function (cola) {
      var mios = cola.filter(function (t) { return Number(t.workerId) === Number(w.id) && t.ms > Date.now() - 16 * 3600000; });
      var ult = mios.length ? mios[mios.length - 1].tipo : null;
      var est = ult === "entrada" || ult === "pausa_fin" ? "dentro" : ult === "pausa_inicio" ? "pausa" : ult === "salida" ? "fuera" : null;
      var acciones = est === "dentro" ? [{ tipo: "pausa_inicio", etiqueta: "Pausa" }, { tipo: "salida", etiqueta: "Salir", principal: true }]
        : est === "pausa" ? [{ tipo: "pausa_fin", etiqueta: "Volver", principal: true }, { tipo: "salida", etiqueta: "Salir" }]
        : est === "fuera" ? [{ tipo: "entrada", etiqueta: "Entrar", principal: true }]
        : [{ tipo: "entrada", etiqueta: "Entrar", principal: true }, { tipo: "salida", etiqueta: "Salir", principal: true },
           { tipo: "pausa_inicio", etiqueta: "Pausa" }, { tipo: "pausa_fin", etiqueta: "Volver de la pausa" }];
      pintarAcciones({ nombre: w.nombre, estado: est || "", acciones: acciones, hoy: [] });
      $("ficEstado").textContent = "Sin conexión: tu fichaje se guarda en la tablet y se envía solo." +
        (est ? "" : " Elige lo que vas a hacer.");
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
  setInterval(subirCola, 30000);
  window.addEventListener("online", subirCola);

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
    $("ficTic").textContent = "✓";
    $("ficTic").className = "fic-tic";
    $("ficOkTitulo").textContent = d.promocion || "Validado";
    $("ficOkHora").textContent = d.titular || "";
    $("ficOkMsg").textContent = "Aplícaselo en el TPV.";
    mostrar("ficPasoOk");
    aplazarVuelta(OK_MS);
  }

  // ── Arranque ─────────────────────────────────────────────────────────────
  montarTeclado();
  refrescarCola();
  // El service worker solo sirve para que la pantalla siga abriéndose sin línea. No cachea
  // ninguna respuesta de la API: un listado de ayer diría que está dentro quien ya se fue.
  if ("serviceWorker" in navigator) {
    navigator.serviceWorker.register("/fichar-sw.js").catch(function () { /* http, modo privado… */ });
  }
  $("ficVolver").addEventListener("click", volverAlInicio);
  $("ficSalir").addEventListener("click", volverAlInicio);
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
  var abrir = $("ficAbrirCupon");
  abrir.hidden = false;
  abrir.addEventListener("click", function () {
    var vaAValidar = estado.intencion !== "cupon";
    estado.intencion = vaAValidar ? "cupon" : "fichar";
    abrir.classList.toggle("on", vaAValidar);
    abrir.textContent = vaAValidar ? "Dejarlo: solo quiero fichar" : "Validar cupón de cliente";
    document.querySelector("#ficPasoQuien .fic-titulo").textContent =
      vaAValidar ? "¿Quién lo valida?" : "¿Quién eres?";
    aplazarVuelta();
  });
  // Teclado físico, por si la tablet lleva uno acoplado.
  document.addEventListener("keydown", function (e) {
    if ($("ficPasoPin").classList.contains("hidden")) return;
    if (/^\d$/.test(e.key)) pulsar(e.key);
    else if (e.key === "Backspace") pulsar("borrar");
    else if (e.key === "Enter") pulsar("ok");
  });
  // Al despertar la tablet, la hora del servidor puede estar vieja: se recarga la lista.
  document.addEventListener("visibilitychange", function () { if (!document.hidden) volverAlInicio(); });

  if (!TOKEN) pintarVacio("Falta el enlace del dispositivo. Pídeselo a tu encargado.");
  else cargarEquipo();
})();
