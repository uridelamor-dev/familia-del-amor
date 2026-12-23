import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

// Un desplegable que viene abierto decide por quien mira: le ocupa la pantalla con algo que no
// ha pedido ver y esconde lo que hay debajo. Se abren cuando se pulsan, y no antes.
const panel = readFileSync(new URL("../public/panel/app.js", import.meta.url), "utf8");

describe("los desplegables empiezan cerrados", () => {
  test("solo se abren alertas críticas o se conserva la elección del usuario", () => {
    // Ojo con las formas condicionales: `${x ? "open" : ""}` es exactamente lo mismo, y era
    // lo que tenían la mitad de ellos.
    const abiertos = [...panel.matchAll(/<details[^>]*\bopen\b[^>]*>/g)].map((m) => m[0]);
    // Las excepciones, una a una y con su porqué. Un desplegable NUEVO que venga abierto no
    // está en esta lista y hace fallar el test: hay que decidir si de verdad lo merece.
    const PERMITIDOS = [
      // Conservar lo que el usuario YA había abierto al repintar.
      (d) => /\$\{estaba \? "open" : ""\}/.test(d),
      (d) => d.includes("${abiertos.has(local.local)?'open':''}"),
      (d) => d.includes("data-priority-review open"),
      // Avisos: se abren porque hay algo que mirar, y solo entonces.
      (d) => d.includes("${googleAtencion ? \"open\" : \"\"}"),
      (d) => d.includes('class="fac-review-reasons" open'),          // por qué hay que revisar un documento
      (d) => d.includes("<details open><summary>Faltan extractos"),   // y solo si faltan
      (d) => d.includes("${p.incoherente || p.estado !== \"activo\" ? \" open\" : \"\"}"),
      (d) => d.includes("${preseleccion.size || avisos.length ? \"open\" : \"\"}"),
      // Lo que se acaba de pedir: el informe que se pulsa calcular y la bandeja de avisos.
      (d) => d === "<details open>",                                  // «IVA desglosado» del informe recién pedido
      (d) => d.includes('class="avisos-grupo" open'),                // dentro de la bandeja que se acaba de abrir
      // Lo que ya tiene datos o es el sitio donde se trabaja.
      (d) => d.includes("${cargosGuardados.length?'open':''}"),
      (d) => d.includes('id="ficLineas" open'),                      // las líneas de la factura que se está editando
      // Estado vacío: si no hay nada que ver, se enseña directamente el formulario o la lista.
      (d) => d.includes('${hayNotas ? "" : "open"}'),
      (d) => d.includes("${d.parejas.length?'':'open'}"),
      // El primer paso de un asistente.
      (d) => d.includes('class="promo-step" open'),
    ];
    const salvo = abiertos.filter((d) => !PERMITIDOS.some((ok) => ok(d)));
    assert.deepEqual(salvo, [], "hay desplegables que se abren solos");
  });

  test("y nadie los abre después por JavaScript", () => {
    assert.doesNotMatch(panel, /setAttribute\("open"/);
    // Solo hay UN sitio que abra un desplegable desde el código, y solo para devolver a su
    // sitio lo que ya estaba abierto. Si aparece otro, este test lo caza.
    // El resto de aperturas por código responden a algo que el usuario ACABA de pulsar: el botón
    // de opciones de Contabilidad, «Siguiente» en un asistente, el resultado de una simulación,
    // un campo obligatorio vacío al guardar o «ver las que esperan». Se cuentan para que una
    // nueva no se cuele sin que alguien la mire.
    const aperturas = [...panel.matchAll(/\.open = true/g)].length;
    assert.equal(aperturas, 12, "alguien abre desplegables por su cuenta: revisa si responde a un toque");
    assert.match(panel, /if \(x\.clave && abiertos\.has\(x\.clave\)\) x\.d\.open = true;/);
  });

  test("lo que sí se conserva es lo que TÚ abriste, al repintar", () => {
    // No es abrirse solo: es no cerrarse en las narices de quien lo está mirando cuando el
    // bloque se vuelve a pintar tras una acción —guardar la categoría de un proveedor, por
    // ejemplo—, que además es justo cuando se va a seguir con el siguiente.
    assert.match(panel, /function pintarConservandoPliegues\(caja, html\)/);
    assert.match(panel, /const estaba = caja\.querySelector\("details"\)\?\.open/);
  });

  test("los desplegables se reconocen por su TÍTULO, no por el texto entero", () => {
    // El texto del resumen lleva el contador —«12 sin etiquetar»— y ese contador cambia justo
    // al guardar, que es cuando hay que reconocerlos.
    assert.match(panel, /d\.querySelector\("summary h3"\)\?\.textContent/);
  });

  test("y los bloques que se repintan lo usan", () => {
    for (const sitio of ["facCategoriasHtml\\(\\)", "dicProductosHtml\\(\\)"]) {
      assert.match(panel, new RegExp(`pintarConservandoPliegues\\([^,]+, ${sitio}\\)`), sitio);
    }
    assert.match(panel, /pintarConservandoPliegues\(cont, `\$\{barra\}/);
  });
});

describe("una respuesta a medias no puede tumbar una pantalla", () => {
  test("Productos aguanta que falten campos y dice por qué", () => {
    // Sin esto, un `j.lineas.length` con `lineas` sin llegar dejaba «Cargando…» para siempre:
    // ni el dato ni el motivo. Pasa si se piden varios establecimientos y fallan todos.
    const fn = panel.slice(panel.indexOf("async function refrescarCompras"), panel.indexOf("async function refrescarCompras") + 1600);
    assert.match(fn, /!Array\.isArray\(j\.grupos\)/);
    assert.match(fn, /errorCard\("No se han podido cargar los productos/);
  });
});

describe("las llamadas a la API usan la función que toca", () => {
  test("`apiRaw` es solo GET: nadie le pasa método ni cuerpo", () => {
    // Se le pasó `{ method: "POST", body }` y los ignoró: la petición salió como GET, cayó en
    // la ruta `/api/campanas/:id` y lo que se vio en pantalla fue «invalid input syntax for
    // type integer: "redactar"». Para mandar algo está `apiSend(metodo, ruta, cuerpo)`.
    // Se mira el SEGUNDO argumento de apiRaw al primer nivel: `apiRaw(seguimientoUrl("/x", {…}))`
    // pasa un objeto a seguimientoUrl, no a apiRaw, y eso está bien.
    const malas = [];
    for (const m of panel.matchAll(/apiRaw\(/g)) {
      let nivel = 0, i = m.index + 7, comilla = null;
      for (; i < panel.length; i++) {
        const c = panel[i];
        if (comilla) { if (c === "\\") i++; else if (c === comilla) comilla = null; continue; }
        if (c === '"' || c === "'" || c === "`") { comilla = c; continue; }
        if ("([{".includes(c)) nivel++;
        else if (")]}".includes(c)) { if (nivel === 0) break; nivel--; }
        else if (c === "," && nivel === 0) { malas.push(panel.slice(m.index, i + 20)); break; }
      }
    }
    assert.deepEqual(malas, [], "apiRaw no acepta opciones; usa apiSend");
  });
});

describe("los bloques que ocupaban sin aportar", () => {
  test("el parte de Sara es un botón, no una tarjeta de 94 px", () => {
    assert.match(panel, /data-act="dash-parte"/);
    // El `hero` que queda es el de la ficha del trabajador, otra pantalla: lo que se comprueba
    // es que el dashboard ya no monta el suyo.
    const i = panel.indexOf("function renderDashboard");
    assert.doesNotMatch(panel.slice(i, i + 4000), /class="card hero"/);
  });

  test("el Dashboard no abre nada solo, y cada local se despliega en su tarjeta", () => {
    // Desde octubre de 2026 «Necesita tu atención» ya no está en el Dashboard: las críticas van a
    // la campana. Desde diciembre el estado de cada local va dentro de su tarjeta de «Locales ahora».
    const i = panel.indexOf("function renderDashboard(d) {");
    const fn = panel.slice(i, panel.indexOf("async function loadDashboard() {", i));
    assert.doesNotMatch(fn, /<details[^>]*\bopen\b/);
    assert.match(panel, /<details class="dl" data-ahora-local=/);
    assert.doesNotMatch(fn, /Estado por establecimiento/);
  });

  test("RR. HH. ya no pinta una tarjeta por local", () => {
    // Antigüedad media y check-ins: lo primero no se mira nunca y lo segundo ya sale en el
    // Dashboard, donde además avisa cuando va corto.
    assert.doesNotMatch(panel, /antig\. media/);
    // Lo que sí era trabajo pendiente se queda.
    assert.match(panel, /function renderRRResumen\(\) \{\s*\n\s*return renderRRSinTelefono\(\);/);
  });

  test("los bloques de Configuración de Compras están plegados", () => {
    // «Empresa y CIF por local» pasó a la configuración de cada establecimiento (⚙︎ en la barra)
    // y el «Modelo 303» se llama ahora «IVA soportado del trimestre».
    for (const t of ["Reglas de email → local", "Grupos de WhatsApp para facturas", "IVA soportado del trimestre"]) {
      assert.match(panel, new RegExp(`<details class="card fold p0"><summary[^>]*><h3>${t.replace(/[()]/g, "\\$&")}`), t);
    }
  });

  test("y en Ágora cada local es un desplegable", () => {
    // Ya no es un `<details>` por local: cada uno guardaba su propio abierto/cerrado y se
    // acababa con seis desplegados. Ahora manda `AGV.local`, que además es lo que hace que las
    // tres pestañas enseñen el mismo local.
    assert.match(panel, /<div data-agrow="\$\{i\}">/);
    assert.match(panel, /function agvFila\(local, pastilla, dentro\)/);
    assert.match(panel, /const abierto = AGV\.local === local;/);
    assert.match(panel, /aria-expanded="\$\{abierto\}"/);
  });
});

describe("la barra de arriba no te mueve de pantalla", () => {
  test("cambiar de establecimiento te deja donde estabas", () => {
    // Antes, en las ocho vistas que no miran el local, te sacaba al Dashboard: elegías Lloret
    // y aparecías en otro sitio sin haberlo pedido.
    assert.doesNotMatch(panel, /go\(MODULOS_POR_LOCAL\.has\(CURRENT\) \? CURRENT : "dashboard"\)/);
    const i = panel.indexOf('act === "estab-pick"');
    assert.match(panel.slice(i, i + 260), /go\(CURRENT, \{ desdeUrl: true \}\)/);
  });
});

describe("Conciliaciones usa el periodo de la barra", () => {
  test("ya no tiene su propio calendario ni un rango puesto de casa", () => {
    // Dos calendarios en la misma pantalla —uno arriba y otro dentro— era la manera de que uno
    // de los dos mintiera. Y el rango de «los dos últimos meses» no lo había pedido nadie.
    assert.doesNotMatch(panel, /dpField\("concFrom"/);
    assert.doesNotMatch(panel, /d\.setMonth\(d\.getMonth\(\) - 2\)/);
    assert.match(panel, /const per = periodoVista\("facturas"\);/);
  });
});

describe("las listas de personas respetan el establecimiento", () => {
  test("Usuarios y Equipo usan la MISMA función", () => {
    // Es la misma pregunta —«¿esta persona es de este local?»— y tenerla dos veces garantiza
    // que un día una de las dos se quede atrás.
    assert.match(panel, /function personasDelAmbito\(list\)/);
    assert.match(panel, /const usuariosDelAmbito = personasDelAmbito;/);
    assert.match(panel, /RRSEG\.workers = personasDelAmbito\(workers \|\| \[\]\);/);
  });

  test("se mira su local principal Y los extra", () => {
    // Un encargado de Blanes que también lleva Lloret tiene que salir en los dos.
    assert.match(panel, /const suyos = \[u\.local, \.\.\.\(Array\.isArray\(u\.locales\) \? u\.locales : \[\]\)\]\.filter\(Boolean\);/);
  });

  test("Equipo mantiene una cabecera compacta sin el subtítulo eliminado", () => {
    assert.doesNotMatch(panel, /El equipo, uno a uno · seguimiento de/);
  });
});
