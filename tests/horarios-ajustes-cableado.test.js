// Ajustes de horarios: solo usa los endpoints que ya existían, y los contratos NO se guardan
// solos (cambiar uno cierra el anterior y abre otro con fecha: se guarda a propósito).
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const js = readFileSync(new URL("../public/panel/horarios-ajustes.js", import.meta.url), "utf8");
const html = readFileSync(new URL("../public/panel/index.html", import.meta.url), "utf8");

test("el panel carga Ajustes", () => assert.match(html, /\/panel\/horarios-ajustes\.js/));

test("solo endpoints de horarios ya existentes", () => {
  const usados = new Set([...js.matchAll(/["'`](\/api\/[a-z0-9/_-]+)/gi)].map((m) => m[1]));
  const permitidos = new Set(["/api/horarios/plantilla", "/api/horarios/capacidades", "/api/horarios/capacidades/",
    "/api/horarios/facturacion", "/api/horarios/necesidades", "/api/horarios/areas", "/api/horarios/tramos", "/api/horarios/contrato",
    // Dic 2026: bloque 5, festivos locales (los añade Dirección; solo se enseñan en el cuadrante).
    "/api/horarios/festivos", "/api/horarios/festivos/"]);
  for (const u of usados) assert.ok(permitidos.has(u), `endpoint inesperado: ${u}`);
});

test("los contratos se guardan solo con el botón y con fecha", () => {
  assert.doesNotMatch(js, /guardarLuego\([^)]*contrato/);
  assert.match(js, /k === "contrato-guardar"\) \{ guardarContratos\(\)/);
  assert.match(js, /desde: A\.desde/);
});

test("los turnos se mandan todos (también los de descanso) para no desactivarlos", () => {
  assert.match(js, /tramos: A\.datos\.tramos\.map/);
});
