/* Foto al fichar la llegada y la salida. Solo se usa si el servidor dice que en este local está
 * encendida (viene apagada). Nunca estorba al fichaje: si no hay cámara, no hay permiso o no hay
 * línea, se ficha igual. La foto espera en su PROPIA base de datos, no en la cola de fichajes:
 * si la tablet se queda sin sitio, lo que se pierde es una foto y no un fichaje. */
(function () {
  "use strict";
  var BASE = "fichar-fotos", TIENDA = "fotos", ESPERA = 4000, GUARDA = 3 * 86400000;
  // `falla`: no hay cámara o no hay permiso, no se espera a nadie. `desde`: cuándo empezó a dar
  // imagen (los primeros instantes salen negros). `toma`: la foto de quien está delante ahora.
  var stream = null, video = null, abriendo = 0, tomas = {}, subiendo = false, falla = true, desde = 0, toma = null;

  function caja() { return document.getElementById("ficCamara"); }
  function cerrar() {
    abriendo++;
    if (stream) stream.getTracks().forEach(function (t) { try { t.stop(); } catch (e) { /* ya estaba */ } });
    stream = null; falla = true; desde = 0; toma = null;
    if (video) video.srcObject = null;
    if (caja()) { caja().classList.add("hidden"); decir(false); }
  }
  /** Mientras la cámara arranca se pide que no se vaya: el «ya está» no sale hasta tener la foto. */
  function decir(esperando) {
    var c = caja(); if (!c) return;
    c.classList.toggle("fic-camara--espera", esperando);
    // También sin imagen todavía: lo que importa es que se vea que hay que esperar.
    c.classList.toggle("hidden", !esperando && !stream);
    c.querySelector("span").textContent = esperando ? "Un segundo, mira a la cámara" : "Se hará una foto al fichar";
  }
  function abrir() {
    toma = null;
    if (stream || !navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) return;
    var vez = ++abriendo;
    falla = false;
    video = document.getElementById("ficCamaraVideo");
    navigator.mediaDevices.getUserMedia({ video: { facingMode: "user", width: { ideal: 640 }, height: { ideal: 480 } }, audio: false }).then(function (s) {
      // Se fue de la pantalla mientras la cámara se encendía: no se queda abierta.
      if (vez !== abriendo) { s.getTracks().forEach(function (t) { t.stop(); }); return; }
      stream = s; video.srcObject = s;
      caja().classList.remove("hidden");
      return video.play().then(function () { if (vez === abriendo) desde = performance.now(); });
    }).catch(function () { if (vez === abriendo) falla = true; /* sin permiso o sin cámara: se ficha igual */ });
  }
  function lista() { return !!(stream && desde && performance.now() - desde > 250 && video.videoWidth && video.readyState >= 2); }
  function disparar() {
    if (!lista()) return null;
    var an = 480, al = Math.round(an * video.videoHeight / video.videoWidth), c = document.createElement("canvas");
    if (al > 640) { an = Math.round(an * 640 / al); al = 640; }
    c.width = an; c.height = al;
    c.getContext("2d").drawImage(video, 0, 0, an, al);
    for (var q = 0.72; q > 0.2; q -= 0.17) {
      var b = c.toDataURL("image/jpeg", q).split(",")[1];
      if (b && b.length < 90000) return b;
    }
    return null;
  }
  /**
   * LA FOTO SE HACE AL TOCAR, no después de hablar con el servidor: al marcar la última cifra del
   * PIN y, en la salida, otra vez al tocar «He acabado». Si la cámara aún arranca, se espera.
   */
  function capturar() {
    if (toma && !lista()) return;            // ya hay una en marcha: no se pierde
    var hasta = Date.now() + ESPERA, vez = abriendo;
    toma = new Promise(function (listo) {
      (function probar() {
        var f = disparar();
        if (f || falla || vez !== abriendo || Date.now() > hasta) { decir(false); return listo(f); }
        decir(true);
        setTimeout(probar, 50);
      })();
    });
  }
  /** La foto pasa a ser la de este fichaje. Quien llama espera a la promesa antes de dar el «ya está». */
  function usar(id) {
    if (!toma) capturar();
    var mia = tomas[id] = toma;
    return mia.then(function () { if (toma === mia) cerrar(); });
  }

  function tienda(modo, fn) {
    return new Promise(function (listo) {
      if (!self.indexedDB) return listo(null);
      var r; try { r = indexedDB.open(BASE, 1); } catch (e) { return listo(null); }
      r.onupgradeneeded = function () { r.result.createObjectStore(TIENDA, { keyPath: "id" }); };
      r.onerror = function () { listo(null); };
      r.onsuccess = function () {
        var tx = r.result.transaction(TIENDA, modo), p = fn(tx.objectStore(TIENDA));
        tx.oncomplete = function () { r.result.close(); listo(p && p.result); };
        tx.onerror = tx.onabort = function () { r.result.close(); listo(null); };
      };
    });
  }
  /** El fichaje ha entrado (o está en la cola): la foto se guarda y se intenta subir. */
  function guardar(id, api) {
    var t = tomas[id]; if (!t) return;
    t.then(function (foto) {
      if (!foto || !tomas[id]) return;
      delete tomas[id];
      return tienda("readwrite", function (s) { return s.put({ id: id, foto: foto, ms: Date.now() }); }).then(function () { subir(api); });
    });
  }
  function olvidar(id) { delete tomas[id]; return tienda("readwrite", function (s) { return s.delete(id); }); }
  function subir(api) {
    if (subiendo) return Promise.resolve();
    subiendo = true;
    return tienda("readonly", function (s) { return s.getAll(); }).then(function (l) {
      return (l || []).reduce(function (antes, f) {
        return antes.then(function (seguir) {
          if (!seguir) return false;
          if (f.ms < Date.now() - GUARDA) return olvidar(f.id).then(function () { return true; });
          return api("/foto", { method: "POST", body: JSON.stringify({ cliente_id: f.id, foto: f.foto }) }).then(function (r) {
            // 404: su fichaje sigue en la cola, se espera. 429/5xx: más tarde. Lo demás, fuera.
            if (r.http === 404) return true;
            if (r.http === 429 || r.http >= 500) return false;
            return olvidar(f.id).then(function () { return true; });
          }).catch(function () { return false; });
        });
      }, Promise.resolve(true));
    }).then(function () { subiendo = false; }, function () { subiendo = false; });
  }
  self.FicFoto = { abrir: abrir, cerrar: cerrar, capturar: capturar, usar: usar, guardar: guardar, olvidar: olvidar, subir: subir };
})();
