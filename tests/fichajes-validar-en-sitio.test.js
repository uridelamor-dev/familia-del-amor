import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

// Validar en Revisión cambia la línea en su sitio: ni se vacía la pantalla ni se salta de día.
const panel = readFileSync(new URL("../public/panel/app.js", import.meta.url), "utf8");
const turnos = readFileSync(new URL("../public/panel/fichajes-turnos.js", import.meta.url), "utf8");
const cuerpo = (nombre) => { const app = turnos.includes(`function ${nombre}(`) ? turnos : panel; const i = app.indexOf(`function ${nombre}(`); assert.ok(i > 0, nombre); return app.slice(i, app.indexOf("\n}\n", i) + 2); };

function montar({ filas, tab = "revision" }) {
  const j = { data: filas, resumen: {} }, vistas = [];
  const FIC = { tab, revJ: j, revSel: null };
  const cont = { querySelector: (s) => (s === ".rev-grupo.on" ? { getAttribute: () => "2026-12-21" } : null) };
  const f = new Function("FIC", "USER", "document", "ficPintarRevisionDatos", "ficPintarRevision",
    `${cuerpo("ficContar")}${cuerpo("ficRevFijarSitio")}${cuerpo("ficRevMarcarValidada")};return ficRevMarcarValidada;`)(
    FIC, { username: "uriel" }, { getElementById: () => cont }, () => vistas.push("sitio"), (o) => vistas.push(o));
  return { f, j, FIC, vistas };
}
const fila = (o = {}) => ({ worker_id: 5, dia: "2026-12-21", estado: "requiere_revision", minCuenta: 480, ...o });

test("la línea pasa a validada con la cifra que ha guardado el servidor", () => {
  const m = montar({ filas: [fila(), fila({ worker_id: 6 })] });
  m.f(5, "2026-12-21", { minutos: 450 }, 450);
  assert.deepEqual([m.j.data[0].estado, m.j.data[0].validado, m.j.data[0].validadoPor], ["validada", 450, "uriel"]);
  assert.equal(m.j.data[1].estado, "requiere_revision");
  assert.deepEqual([m.j.resumen.validadas, m.j.resumen.requieren_revision], [1, 1]);
  assert.deepEqual(m.vistas, ["sitio"]);
  assert.equal(m.FIC.revSel, "2026-12-21", "se queda en el mismo día");
});

test("si el servidor guardó otra cifra, no se inventa nada: se vuelve a pedir", () => {
  const m = montar({ filas: [fila()] });
  m.f(5, "2026-12-21", { minutos: 500 }, 480);
  assert.equal(m.j.data[0].estado, "requiere_revision");
  assert.deepEqual(m.vistas, [{ callada: true }]);
});

test("si ya se está en otra pestaña o en otra semana, no pinta encima", () => {
  const a = montar({ filas: [fila()], tab: "bolsa" }); a.f(5, "2026-12-21", { minutos: 480 }, 480);
  const b = montar({ filas: [fila({ dia: "2026-12-14" })] }); b.f(5, "2026-12-21", { minutos: 480 }, 480);
  assert.deepEqual([a.vistas, b.vistas], [[], []]);
});

test("segundo turno: suma, cruza la medianoche y no deja validar a medias ni pisado", () => {
  const seg = new Function(`${cuerpo("ficRevSegundo")};return ficRevSegundo;`)();
  assert.equal(seg({ ini: 1200, fin: 1440 }, 960).min, 240);
  assert.equal(seg({ ini: 1200, fin: 0 }, 960).min, 240);
  assert.equal(seg({ ini: 1200, fin: 60 }, 960).fin, 1500);
  for (const [d, f1] of [[{}, 960], [{ ini: 1200 }, 960], [{ ini: 900, fin: 1200 }, 960], [{ ini: 1200, fin: 1300 }, null]])
    assert.equal(seg(d, f1).min, null);
});
test("las horas se pueden escribir rápido", () => {
  const leer = new Function(`${cuerpo("ficRevLeerHora")};return ficRevLeerHora;`)();
  assert.deepEqual(["17", "1730", "17:30", "17.30", ""].map(leer), [1020, 1050, 1050, 1050, null]);
  assert.ok(["25", "17:75", "abc"].every((x) => Number.isNaN(leer(x))));
});
