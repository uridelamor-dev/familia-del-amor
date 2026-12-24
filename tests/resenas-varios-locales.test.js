// Laura (marketing) es de la Oficina y lleva las reseñas de varios locales (24-12-2026: «Sin permiso sobre esta reseña»).
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resenaDeSusLocales } from "../src/modules/reviews/reviews.service.js";
import { localesDe } from "../src/modules/usuarios/locales.js";
const src = readFileSync(new URL("../server.js", import.meta.url), "utf8");
const laura = { rol: "marketing", local: "Oficina", locales: ["Oficina", "La Tapeta - Girona"] };
test("vale la reseña de cualquiera de sus locales, y ninguna de otro", () => {
  assert.equal(resenaDeSusLocales(localesDe(laura), "La Tapeta - Girona"), true);
  assert.equal(resenaDeSusLocales(localesDe(laura), "La Tapeta de Girona"), true);
  assert.equal(resenaDeSusLocales(localesDe(laura), "Tribeca - Palafolls"), false);
  assert.equal(resenaDeSusLocales([], "Tribeca - Palafolls"), true);
});
test("las cinco rutas que escriben en una reseña miran todos sus locales, no el principal", () => {
  const z = src.slice(src.indexOf('app.post("/api/reviews/draft"'), src.indexOf("// ── Middleware de autenticación"));
  assert.equal((z.match(/!puedeResena\(req, /g) || []).length, 5);
  assert.doesNotMatch(z, /localScope\(req\)/);
});
