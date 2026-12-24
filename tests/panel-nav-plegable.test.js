import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

// El menú se pliega por departamentos. Dos reglas que, si se rompen, dejan a alguien sin poder
// llegar a sus módulos, que es el peor fallo posible en una barra de navegación.
const panel = readFileSync(new URL("../public/panel/app.js", import.meta.url), "utf8");
// El CSS del panel vive en `public/css/base.css` (tokens) y `public/css/panel.css`
// (componentes). Estuvo incrustado en `panel/index.html` hasta que se extrajo: el
// fichero es el mismo CSS, movido. Se leen los dos porque una regla puede estar en
// cualquiera de ellos.
const cssPanel = (f) => readFileSync(new URL("../public/css/" + f, import.meta.url), "utf8");
const CSS_PANEL = cssPanel("base.css") + "\n" + cssPanel("panel.css");
const css = CSS_PANEL;

describe("el menú plegable no puede esconder nada de forma irrecuperable", () => {
  const fn = (() => {
    const i = panel.indexOf("function navGrupoAbierto(");
    assert.notEqual(i, -1, "falta navGrupoAbierto");
    return panel.slice(i, panel.indexOf("\n}", i));
  })();

  // Desde dic 2026 el menú es un acordeón: un único departamento abierto (NAV_ABIERTO), que al
  // cambiar de pantalla pasa a ser el de la pantalla actual. Ya no se guarda en localStorage.
  test("el grupo de la pantalla actual se abre siempre", () => {
    // Un menú que no enseña dónde estás no es un menú.
    const i = panel.indexOf("function shell(active, bodyHtml)");
    const sh = panel.slice(i, i + 1500);
    assert.match(sh, /if \(NAV_VISTA !== navActive\) \{[\s\S]{0,120}NAV_ABIERTO = NAV\.find\(\(grp\) => grp\.items\.some\(\(\[id\]\) => id === navActive\)\)\?\.g/);
  });

  test("en modo icono se abren todos: ahí no hay rótulo que pulsar", () => {
    assert.match(fn, /return barraPlegada\(\) \|\| NAV_ABIERTO === nombre/);
    // Y el CSS lo respalda, por si el estado se quedara en `off`.
    assert.match(css, /\.app\.collapsed \.ngrp \.nitems\{display:block\}/);
  });

  test("un solo departamento abierto: abrir uno cierra el otro, y pulsar el abierto lo cierra", () => {
    const i = panel.indexOf("function navToggleGrupo(");
    const bloque = panel.slice(i, panel.indexOf("\n}\n", i));
    assert.match(bloque, /NAV_ABIERTO = NAV_ABIERTO === nombre \? null : nombre/);
  });

  test("no depende de nada guardado en el navegador que pueda dejarlo en blanco", () => {
    assert.doesNotMatch(fn, /localStorage/);
    assert.equal(panel.indexOf("function navEstado()"), -1);
  });

  test("plegar un grupo no repinta la vista: se perderían sus listeners", () => {
    const i = panel.indexOf("function navToggleGrupo(");
    const bloque = panel.slice(i, panel.indexOf("\n}\n", i));
    assert.ok(!/innerHTML = shell\(|\bgo\(/.test(bloque), "solo se toca el grupo, no la pantalla");
  });

  test("cambiar a modo icono tampoco repinta", () => {
    const i = panel.indexOf('if (act === "mtoggle")');
    assert.notEqual(i, -1);
    assert.ok(!/innerHTML = shell\(/.test(panel.slice(i, i + 400)));
  });

  test("todo grupo del menú es plegable: ninguno se queda sin su botón", () => {
    const i = panel.indexOf("const nav = NAV.map((grp)");
    assert.notEqual(i, -1);
    const bloque = panel.slice(i, panel.indexOf("\n  }).join(\"\");", i));
    assert.match(bloque, /data-act="nav-grupo"/);
    assert.match(bloque, /class="ngrp/);
  });
});
